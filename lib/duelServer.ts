/**
 * Server-only Scrolla duel & arena room persistence helpers backed by PostgreSQL
 * (with in-memory fallback when DATABASE_URL is absent).
 * Keep browser-safe types and pure helpers in `@/lib/duelStore`.
 */
import type { CategoryFilter } from '@/i18n/translations';
import { ensureSchema, getPool, hasDatabaseUrl } from '@/lib/dbCore';
import {
  generateRoomCode,
  isShortRoomCode,
  normalizeDuelCategory,
  normalizeRoomCode,
  normalizeRoomMode,
  resolveEffectiveRoom,
  sanitizeArenaMaxPlayers,
  sanitizePlayerEmoji,
  sanitizePlayerName,
  sanitizeRoundSeconds,
  type ScrollaPlayer,
  type ScrollaRoom,
  type ScrollaRoomStatus,
} from '@/lib/duelStore';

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

export interface DbDuelRoomRow {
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
