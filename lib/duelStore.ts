import {
  CATEGORY_SELECTOR_OPTIONS,
  normalizeCategoryFilterId,
  type CategoryFilter,
} from '@/i18n/translations';
import { ensureSchema, getPool, hasDatabaseUrl } from '@/lib/db';
import { sanitizeDisplayText } from '@/lib/originPolicy';

const ALLOWED_REACTION_GIF_HOSTS = new Set([
  'media.giphy.com',
  'media0.giphy.com',
  'media1.giphy.com',
  'media2.giphy.com',
  'media3.giphy.com',
  'media4.giphy.com',
  'i.giphy.com',
]);

export const DUEL_VALID_CATEGORIES: ReadonlySet<CategoryFilter> = new Set<CategoryFilter>(
  CATEGORY_SELECTOR_OPTIONS.map((item) => item.id)
);

export function normalizeDuelCategory(raw: unknown): CategoryFilter {
  const clean = typeof raw === 'string' ? raw.trim().toLowerCase() : 'all';
  if (clean === 'english') return 'vocabulary';
  const normalized = normalizeCategoryFilterId(clean);
  return DUEL_VALID_CATEGORIES.has(normalized as CategoryFilter)
    ? (normalized as CategoryFilter)
    : 'all';
}

export type ScrollaRoomMode = '1v1' | 'arena' | 'duel';

export function normalizeRoomMode(raw: unknown): '1v1' | 'arena' {
  const clean = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return clean === 'arena' ? 'arena' : '1v1';
}

export function sanitizeArenaMaxPlayers(mode: ScrollaRoomMode, rawMax?: unknown): number {
  if (normalizeRoomMode(mode) !== 'arena') return 2;
  const parsed = Number(rawMax);
  if (!Number.isFinite(parsed)) return 40;
  return Math.max(3, Math.min(40, Math.floor(parsed)));
}

export function sanitizeRoundSeconds(rawSeconds?: unknown): number {
  const parsed = Number(rawSeconds);
  if (!Number.isFinite(parsed)) return 20;
  return Math.max(5, Math.min(120, Math.round(parsed)));
}

export interface ScrollaReactionGif {
  url: string;
  title?: string;
  sentAt: string;
}

export interface ScrollaPlayer {
  id: string;
  name: string;
  emoji: string;
  ready: boolean;
  score: number | null;
  finishedAt: string | null;
  joinedAt: string;
  elapsedSec?: number | null;
  answers?: boolean[] | null;
  reactionGif?: ScrollaReactionGif | null;
  lastAnsweredRound?: number | null;
  actorKey?: string;
}

export type ScrollaRoomStatus = 'lobby' | 'countdown' | 'started';

export interface ScrollaRoom {
  code: string;
  mode: ScrollaRoomMode;
  category: CategoryFilter;
  questionCount: number;
  cardIds: string[];
  hostId: string;
  players: ScrollaPlayer[];
  kickedIds: string[];
  kickedActorKeys?: string[];
  status: ScrollaRoomStatus;
  startsAt: string | null;
  maxPlayers?: number;
  roundSeconds?: number;
  currentRound?: number;
  createdAt: string;
  updatedAt: string;
}

const ROOM_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

const DUMMY_ACTOR_IDS = new Set([
  'default',
  'local-default-player',
  'server',
  'unknown',
  'anonymous',
  'null',
  'undefined',
]);

export function isDummyActorId(raw: unknown): boolean {
  if (typeof raw !== 'string') return true;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.length < 3) return true;
  return DUMMY_ACTOR_IDS.has(trimmed);
}

export function generateRoomCode(length = 6): string {
  let out = '';
  const cryptoApi = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoApi && typeof cryptoApi.getRandomValues === 'function') {
    const bytes = new Uint8Array(length);
    cryptoApi.getRandomValues(bytes);
    for (let i = 0; i < length; i += 1) {
      out += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
    }
    return out;
  }
  for (let i = 0; i < length; i += 1) {
    out += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return out;
}

export function normalizeRoomCode(raw: string): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

export function isShortRoomCode(raw: string): boolean {
  const trimmed = String(raw || '').trim().toUpperCase();
  return /^[A-Z0-9]{6}$/.test(trimmed);
}

// In-memory store used automatically when DATABASE_URL is absent (local/dev/CI)
const globalForDuels = globalThis as typeof globalThis & {
  __scrollyMemoryDuels?: Map<string, ScrollaRoom>;
};

export function getMemoryDuelMap(): Map<string, ScrollaRoom> {
  if (!globalForDuels.__scrollyMemoryDuels) {
    globalForDuels.__scrollyMemoryDuels = new Map<string, ScrollaRoom>();
  }
  // Prune rooms older than 6 hours
  const cutoff = Date.now() - 1000 * 60 * 60 * 6;
  for (const [k, room] of globalForDuels.__scrollyMemoryDuels) {
    if (Date.parse(room.updatedAt) < cutoff) {
      globalForDuels.__scrollyMemoryDuels.delete(k);
    }
  }
  return globalForDuels.__scrollyMemoryDuels;
}

export function sanitizePlayerName(name?: string | null): string {
  return sanitizeDisplayText(name, 24, 'Kâşif');
}

export function sanitizePlayerEmoji(emoji?: string | null): string {
  const clean = sanitizeDisplayText(emoji, 12);
  return clean || '⚡';
}

export function sanitizeElapsedSec(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.min(3600, Math.round(num));
}

export function sanitizeAnswersArray(raw: unknown): boolean[] | null {
  if (!Array.isArray(raw)) return null;
  return raw.slice(0, 20).map((entry) => Boolean(entry));
}

export function sanitizeReactionGifUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return null;
  if (/[\s"'<>]/.test(trimmed)) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password || parsed.port !== '') return null;
    if (!ALLOWED_REACTION_GIF_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function toPublicScrollaRoom(room: ScrollaRoom): ScrollaRoom {
  const { kickedActorKeys: _ignoredKeys, players, ...rest } = room;
  const normalizedMode = normalizeRoomMode(room.mode);
  return {
    ...rest,
    mode: normalizedMode,
    maxPlayers: sanitizeArenaMaxPlayers(normalizedMode, room.maxPlayers),
    roundSeconds: sanitizeRoundSeconds(room.roundSeconds),
    currentRound: Math.max(0, Math.floor(Number(room.currentRound) || 0)),
    players: players.map(({ actorKey: _ignoredActor, ...playerRest }) => playerRest),
  };
}

/**
 * Resolves live status from `startsAt` against current server clock so
 * countdown automatically transitions to `'started'` once 5s expires.
 */
export function resolveEffectiveRoom(room: ScrollaRoom, nowMs = Date.now()): ScrollaRoom {
  const normalizedMode = normalizeRoomMode(room.mode);
  const maxPlayers = sanitizeArenaMaxPlayers(normalizedMode, room.maxPlayers);
  const roundSeconds = sanitizeRoundSeconds(room.roundSeconds);
  const baseCurrentRound = Math.max(0, Math.floor(Number(room.currentRound) || 0));

  if (room.status === 'countdown' && room.startsAt) {
    const targetMs = Date.parse(room.startsAt);
    if (Number.isFinite(targetMs) && nowMs >= targetMs) {
      return {
        ...room,
        mode: normalizedMode,
        maxPlayers,
        roundSeconds,
        currentRound: Math.max(1, baseCurrentRound),
        status: 'started',
      };
    }
  }
  return {
    ...room,
    mode: normalizedMode,
    maxPlayers,
    roundSeconds,
    currentRound: baseCurrentRound,
  };
}

export function getArenaRoundRemainingSec(room: ScrollaRoom, nowMs = Date.now()): number {
  const roundSeconds = sanitizeRoundSeconds(room.roundSeconds);
  if (room.status !== 'started' || !room.startsAt) return roundSeconds;
  const startMs = Date.parse(room.startsAt);
  if (!Number.isFinite(startMs)) return roundSeconds;
  const elapsedSec = Math.max(0, (nowMs - startMs) / 1000);
  return Math.max(0, Math.ceil(roundSeconds - elapsedSec));
}

export function getArenaStandings(room: ScrollaRoom): ScrollaPlayer[] {
  return [...room.players].sort((a, b) => {
    const scoreA = typeof a.score === 'number' ? a.score : -1;
    const scoreB = typeof b.score === 'number' ? b.score : -1;
    if (scoreB !== scoreA) return scoreB - scoreA;
    const elapsedA = typeof a.elapsedSec === 'number' ? a.elapsedSec : 999999;
    const elapsedB = typeof b.elapsedSec === 'number' ? b.elapsedSec : 999999;
    if (elapsedA !== elapsedB) return elapsedA - elapsedB;
    return Date.parse(a.joinedAt || '') - Date.parse(b.joinedAt || '');
  });
}

interface DbDuelRoomRow {
  code: string;
  mode: string;
  category: string;
  question_count: number;
  card_ids: unknown;
  host_id: string;
  players: unknown;
  kicked_ids: unknown;
  kicked_actor_keys?: unknown;
  status: string;
  starts_at: Date | string | null;
  round_seconds?: number | null;
  current_round?: number | null;
  max_players?: number | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function mapDbRoomRow(row: DbDuelRoomRow): ScrollaRoom {
  const normalizedMode = normalizeRoomMode(row.mode);
  return {
    code: normalizeRoomCode(row.code),
    mode: normalizedMode,
    category: normalizeDuelCategory(row.category),
    questionCount: Number(row.question_count || 5),
    cardIds: Array.isArray(row.card_ids) ? (row.card_ids as string[]) : [],
    hostId: String(row.host_id),
    players: Array.isArray(row.players) ? (row.players as ScrollaPlayer[]) : [],
    kickedIds: Array.isArray(row.kicked_ids) ? (row.kicked_ids as string[]) : [],
    kickedActorKeys: Array.isArray(row.kicked_actor_keys)
      ? (row.kicked_actor_keys as string[])
      : [],
    status: (row.status || 'lobby') as ScrollaRoomStatus,
    startsAt:
      row.starts_at instanceof Date
        ? row.starts_at.toISOString()
        : row.starts_at
          ? String(row.starts_at)
          : null,
    maxPlayers: sanitizeArenaMaxPlayers(normalizedMode, row.max_players),
    roundSeconds: sanitizeRoundSeconds(row.round_seconds),
    currentRound: Math.max(0, Math.floor(Number(row.current_round) || 0)),
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    updatedAt:
      row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
  };
}

export async function createScrollaRoomServer(params: {
  hostId: string;
  hostActorKey?: string;
  hostName: string;
  hostEmoji?: string;
  mode?: unknown;
  maxPlayers?: unknown;
  roundSeconds?: unknown;
  category: CategoryFilter;
  questionCount: number;
  cardIds: string[];
}): Promise<{ room: ScrollaRoom; serverNow: string }> {
  const hostId = params.hostId.trim().slice(0, 128);
  const hostName = sanitizePlayerName(params.hostName);
  const hostEmoji = sanitizePlayerEmoji(params.hostEmoji);
  const mode = normalizeRoomMode(params.mode);
  const maxPlayers = sanitizeArenaMaxPlayers(mode, params.maxPlayers);
  const roundSeconds = sanitizeRoundSeconds(params.roundSeconds);

  if (!hasDatabaseUrl()) {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const map = getMemoryDuelMap();
    const cutoff = nowMs - 6 * 60 * 60 * 1000;
    for (const [existingCode, existingRoom] of map.entries()) {
      const updatedMs = Date.parse(existingRoom.updatedAt || existingRoom.createdAt);
      if (Number.isFinite(updatedMs) && updatedMs < cutoff) {
        map.delete(existingCode);
      }
    }

    let code = generateRoomCode(6);
    while (map.has(code)) {
      code = generateRoomCode(6);
    }
    const hostPlayer: ScrollaPlayer = {
      id: hostId,
      name: hostName,
      emoji: hostEmoji,
      ready: false,
      score: null,
      finishedAt: null,
      joinedAt: nowIso,
      lastAnsweredRound: null,
      ...(params.hostActorKey ? { actorKey: params.hostActorKey } : {}),
    };
    const room: ScrollaRoom = {
      code,
      mode,
      category: params.category,
      questionCount: params.questionCount,
      cardIds: params.cardIds,
      hostId: hostPlayer.id,
      players: [hostPlayer],
      kickedIds: [],
      kickedActorKeys: [],
      status: 'lobby',
      startsAt: null,
      maxPlayers,
      roundSeconds,
      currentRound: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    map.set(code, room);
    return { room, serverNow: nowIso };
  }

  await ensureSchema();
  const pool = getPool();

  await pool.query(`DELETE FROM duel_rooms WHERE updated_at < NOW() - INTERVAL '6 hours'`);

  const nowPlaceholder = new Date().toISOString();
  const hostPlayer: ScrollaPlayer = {
    id: hostId,
    name: hostName,
    emoji: hostEmoji,
    ready: false,
    score: null,
    finishedAt: null,
    joinedAt: nowPlaceholder,
    lastAnsweredRound: null,
    ...(params.hostActorKey ? { actorKey: params.hostActorKey } : {}),
  };

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const code = generateRoomCode(6);
    const res = await pool.query<DbDuelRoomRow & { db_now: Date }>(
      `INSERT INTO duel_rooms (
        code, mode, category, question_count, card_ids, host_id, players,
        kicked_ids, kicked_actor_keys, status, starts_at,
        round_seconds, current_round, max_players, created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5::jsonb, $6, $7::jsonb,
        '[]'::jsonb, '[]'::jsonb, 'lobby', NULL,
        $8, 0, $9, NOW(), NOW()
      )
      ON CONFLICT (code) DO NOTHING
      RETURNING *, NOW() AS db_now`,
      [
        code,
        mode,
        params.category,
        params.questionCount,
        JSON.stringify(params.cardIds),
        hostPlayer.id,
        JSON.stringify([hostPlayer]),
        roundSeconds,
        maxPlayers,
      ]
    );
    const row = res.rows[0];
    if (row) {
      const dbNowDate = row.db_now instanceof Date ? row.db_now : new Date();
      return {
        room: mapDbRoomRow(row),
        serverNow: dbNowDate.toISOString(),
      };
    }
  }

  throw new Error('Could not allocate unique Scrolla room code.');
}

export async function getScrollaRoomServer(
  rawCode: string
): Promise<{ room: ScrollaRoom; serverNow: string } | null> {
  if (!isShortRoomCode(rawCode)) return null;
  const code = normalizeRoomCode(rawCode);

  if (!hasDatabaseUrl()) {
    const nowMs = Date.now();
    const room = getMemoryDuelMap().get(code);
    if (!room) return null;
    return {
      room: resolveEffectiveRoom(room, nowMs),
      serverNow: new Date(nowMs).toISOString(),
    };
  }

  await ensureSchema();
  const pool = getPool();
  const res = await pool.query<DbDuelRoomRow & { db_now: Date }>(
    `SELECT *, NOW() AS db_now FROM duel_rooms WHERE code = $1`,
    [code]
  );
  const row = res.rows[0];
  if (!row) return null;
  const dbNowDate = row.db_now instanceof Date ? row.db_now : new Date();
  return {
    room: resolveEffectiveRoom(mapDbRoomRow(row), dbNowDate.getTime()),
    serverNow: dbNowDate.toISOString(),
  };
}

export async function mutateScrollaRoomServer(
  rawCode: string,
  mutator: (
    room: ScrollaRoom,
    nowIso: string
  ) => { next: ScrollaRoom; errorStatus?: number; errorCode?: string }
): Promise<{ ok: boolean; room?: ScrollaRoom; serverNow: string; status: number; error?: string }> {
  const fallbackNow = new Date().toISOString();
  if (!isShortRoomCode(rawCode)) {
    return { ok: false, status: 400, error: 'invalid_code', serverNow: fallbackNow };
  }
  const code = normalizeRoomCode(rawCode);

  if (!hasDatabaseUrl()) {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const map = getMemoryDuelMap();
    const existing = map.get(code);
    if (!existing) {
      return { ok: false, status: 404, error: 'room_not_found', serverNow: nowIso };
    }
    const effective = resolveEffectiveRoom(existing, nowMs);
    const outcome = mutator(structuredClone(effective), nowIso);
    if (outcome.errorCode) {
      return {
        ok: false,
        status: outcome.errorStatus || 400,
        error: outcome.errorCode,
        room: effective,
        serverNow: nowIso,
      };
    }
    const updated = { ...outcome.next, updatedAt: nowIso };
    if (updated.players.length === 0) {
      map.delete(code);
    } else {
      map.set(code, updated);
    }
    return { ok: true, status: 200, room: updated, serverNow: nowIso };
  }

  await ensureSchema();
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const selectRes = await client.query<DbDuelRoomRow & { db_now: Date }>(
      `SELECT *, NOW() AS db_now FROM duel_rooms WHERE code = $1 FOR UPDATE`,
      [code]
    );
    const row = selectRes.rows[0];
    if (!row) {
      await client.query('ROLLBACK');
      return {
        ok: false,
        status: 404,
        error: 'room_not_found',
        serverNow: new Date().toISOString(),
      };
    }

    const nowDate = row.db_now instanceof Date ? row.db_now : new Date();
    const nowIso = nowDate.toISOString();
    const effective = resolveEffectiveRoom(mapDbRoomRow(row), nowDate.getTime());
    const outcome = mutator(structuredClone(effective), nowIso);

    if (outcome.errorCode) {
      await client.query('ROLLBACK');
      return {
        ok: false,
        status: outcome.errorStatus || 400,
        error: outcome.errorCode,
        room: effective,
        serverNow: nowIso,
      };
    }

    const next = { ...outcome.next, updatedAt: nowIso };
    if (next.players.length === 0) {
      await client.query(`DELETE FROM duel_rooms WHERE code = $1`, [code]);
    } else {
      await client.query(
        `UPDATE duel_rooms
         SET host_id = $2,
             players = $3::jsonb,
             kicked_ids = $4::jsonb,
             kicked_actor_keys = $5::jsonb,
             status = $6,
             starts_at = $7,
             current_round = $8,
             round_seconds = $9,
             max_players = $10,
             updated_at = NOW()
         WHERE code = $1`,
        [
          code,
          next.hostId,
          JSON.stringify(next.players),
          JSON.stringify(next.kickedIds),
          JSON.stringify(next.kickedActorKeys ?? []),
          next.status,
          next.startsAt,
          Math.max(0, Math.floor(Number(next.currentRound) || 0)),
          sanitizeRoundSeconds(next.roundSeconds),
          sanitizeArenaMaxPlayers(next.mode, next.maxPlayers),
        ]
      );
    }
    await client.query('COMMIT');
    return { ok: true, status: 200, room: next, serverNow: nowIso };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
