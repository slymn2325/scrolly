/**
 * Shared real-time event bus for Scrolla duel & arena rooms.
 * - With DATABASE_URL: uses a single shared PostgreSQL `LISTEN duel_room_updates`
 *   client to receive `NOTIFY` payloads and fans out snapshots to local SSE subscribers.
 * - Without DATABASE_URL: uses an in-process Node EventEmitter so local/dev/CI
 *   works identically with zero external services.
 *
 * Designed to stay well within the 384 MB Node heap limit.
 */
import { EventEmitter } from 'node:events';
import { Client } from 'pg';
import { resolveSslConfig } from '@/lib/db/pool';
import { normalizeRoomCode, type ScrollaRoom } from '@/lib/duelStore';
import { getGamesRepository } from '@/lib/repositories/factory';

export const DUEL_PG_NOTIFY_CHANNEL = 'duel_room_updates';
const MAX_SSE_SUBSCRIBERS = 2_000;

export interface DuelRoomEvent {
  code: string;
  deleted?: boolean;
  room?: ScrollaRoom;
  serverNow: string;
}

type DuelEventListener = (event: DuelRoomEvent) => void;
type DuelRoomFetcher = (code: string) => Promise<{ room: ScrollaRoom; serverNow: string } | null>;

interface DuelEventBusState {
  emitter: EventEmitter;
  subscribers: Map<string, Set<DuelEventListener>>;
  totalSubscribers: number;
  pgClient: Client | null;
  pgConnecting: boolean;
  pgReconnectTimer: ReturnType<typeof setTimeout> | null;
  pgReconnectAttempts: number;
  roomFetcher: DuelRoomFetcher | null;
  inflightFetch: Map<string, Promise<void>>;
}

declare global {
  var __scrollyDuelEventBus: DuelEventBusState | undefined;
}

function getBus(): DuelEventBusState {
  if (!globalThis.__scrollyDuelEventBus) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(0);
    globalThis.__scrollyDuelEventBus = {
      emitter,
      subscribers: new Map(),
      totalSubscribers: 0,
      pgClient: null,
      pgConnecting: false,
      pgReconnectTimer: null,
      pgReconnectAttempts: 0,
      roomFetcher: null,
      inflightFetch: new Map(),
    };
  }
  return globalThis.__scrollyDuelEventBus;
}

export function registerDuelRoomFetcher(fetcher: DuelRoomFetcher): void {
  getBus().roomFetcher = fetcher;
}

function dispatchToRoomSubscribers(code: string, event: DuelRoomEvent): void {
  const bus = getBus();
  const listeners = bus.subscribers.get(code);
  if (!listeners || listeners.size === 0) return;
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // Never let one broken stream break other subscribers
    }
  }
}

async function handlePgNotification(rawPayload: string | undefined): Promise<void> {
  if (!rawPayload) return;
  let code = '';
  let deleted = false;
  try {
    const parsed = JSON.parse(rawPayload) as { code?: unknown; deleted?: unknown };
    code = normalizeRoomCode(typeof parsed.code === 'string' ? parsed.code : '');
    deleted = Boolean(parsed.deleted);
  } catch {
    code = normalizeRoomCode(rawPayload);
  }
  if (!code) return;

  const bus = getBus();
  const listeners = bus.subscribers.get(code);
  if (!listeners || listeners.size === 0) return;

  if (deleted) {
    dispatchToRoomSubscribers(code, {
      code,
      deleted: true,
      serverNow: new Date().toISOString(),
    });
    return;
  }

  // Coalesce concurrent notifications for the same room into one DB fetch
  if (bus.inflightFetch.has(code)) return;

  const fetcher = bus.roomFetcher;
  if (!fetcher) return;

  const task = (async () => {
    try {
      const found = await fetcher(code);
      if (!found) {
        dispatchToRoomSubscribers(code, {
          code,
          deleted: true,
          serverNow: new Date().toISOString(),
        });
        return;
      }
      dispatchToRoomSubscribers(code, {
        code,
        room: found.room,
        serverNow: found.serverNow,
      });
    } catch (err) {
      console.error('[lib/duelEvents] Failed to fetch room after NOTIFY:', code, err);
    } finally {
      bus.inflightFetch.delete(code);
    }
  })();

  bus.inflightFetch.set(code, task);
  await task;
}

function schedulePgReconnect(): void {
  const bus = getBus();
  if (bus.pgReconnectTimer || bus.totalSubscribers === 0 || getGamesRepository().mode !== 'postgres') return;
  const delayMs = Math.min(15_000, 500 * Math.pow(2, Math.min(5, bus.pgReconnectAttempts)));
  bus.pgReconnectAttempts += 1;
  bus.pgReconnectTimer = setTimeout(() => {
    bus.pgReconnectTimer = null;
    void ensurePgListenerConnected();
  }, delayMs);
}

async function ensurePgListenerConnected(): Promise<void> {
  if (getGamesRepository().mode !== 'postgres') return;
  const bus = getBus();
  if (bus.pgClient || bus.pgConnecting) return;

  bus.pgConnecting = true;
  const connectionString = process.env.DATABASE_URL!.trim();
  const client = new Client({
    connectionString,
    ssl: resolveSslConfig(connectionString),
    application_name: 'scrolly-duel-sse-listener',
  });

  const onDrop = (err?: unknown) => {
    if (err) {
      console.error('[lib/duelEvents] PostgreSQL LISTEN client error:', err);
    }
    if (bus.pgClient === client) {
      bus.pgClient = null;
    }
    client.end().catch(() => {});
    schedulePgReconnect();
  };

  client.on('error', onDrop);
  client.on('end', () => onDrop());
  client.on('notification', (msg) => {
    if (msg.channel === DUEL_PG_NOTIFY_CHANNEL) {
      void handlePgNotification(msg.payload);
    }
  });

  try {
    await client.connect();
    await client.query(`LISTEN ${DUEL_PG_NOTIFY_CHANNEL}`);
    bus.pgClient = client;
    bus.pgReconnectAttempts = 0;
  } catch (err) {
    console.error('[lib/duelEvents] Failed to connect PostgreSQL LISTEN client:', err);
    client.end().catch(() => {});
    schedulePgReconnect();
  } finally {
    bus.pgConnecting = false;
  }
}

/**
 * Publishes an update directly in-process (used in in-memory fallback mode when
 * DATABASE_URL is absent, and for immediate local fan-out).
 */
export function publishLocalDuelEvent(event: DuelRoomEvent): void {
  const code = normalizeRoomCode(event.code);
  if (!code) return;
  const normalizedEvent: DuelRoomEvent = { ...event, code };
  const bus = getBus();
  bus.emitter.emit(`room:${code}`, normalizedEvent);
  dispatchToRoomSubscribers(code, normalizedEvent);
}

/**
 * Subscribes a listener to updates for a specific room code.
 * Returns an unsubscribe function, or `null` if the server hit its SSE capacity cap.
 */
export function subscribeDuelRoom(
  rawCode: string,
  listener: DuelEventListener
): (() => void) | null {
  const code = normalizeRoomCode(rawCode);
  if (!code) return null;

  const bus = getBus();
  if (bus.totalSubscribers >= MAX_SSE_SUBSCRIBERS) {
    return null;
  }

  let roomSet = bus.subscribers.get(code);
  if (!roomSet) {
    roomSet = new Set();
    bus.subscribers.set(code, roomSet);
  }
  roomSet.add(listener);
  bus.totalSubscribers += 1;

  if (getGamesRepository().mode === 'postgres') {
    void ensurePgListenerConnected();
  }

  let active = true;
  return () => {
    if (!active) return;
    active = false;
    const set = bus.subscribers.get(code);
    if (set) {
      set.delete(listener);
      if (set.size === 0) {
        bus.subscribers.delete(code);
      }
    }
    bus.totalSubscribers = Math.max(0, bus.totalSubscribers - 1);
  };
}

export function getDuelEventBusStats(): {
  totalSubscribers: number;
  activeRooms: number;
  pgListenerConnected: boolean;
} {
  const bus = getBus();
  return {
    totalSubscribers: bus.totalSubscribers,
    activeRooms: bus.subscribers.size,
    pgListenerConnected: Boolean(bus.pgClient),
  };
}
