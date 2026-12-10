/**
 * Server-only Scrolla duel & arena room persistence helpers backed by PostgreSQL
 * (with in-memory fallback when DATABASE_URL is absent).
 * Keep browser-safe types and pure helpers in `@/lib/duelStore`.
 */
import type { PoolClient } from 'pg';
import type { CategoryFilter } from '@/i18n/translations';
import { ensureSchema, getPool, hasDatabaseUrl } from '@/lib/db';
import {
  DUEL_PG_NOTIFY_CHANNEL,
  publishLocalDuelEvent,
  registerDuelRoomFetcher,
} from '@/lib/duelEvents';
import {
  generateRoomCode,
  getArenaStandings,
  isShortRoomCode,
  normalizeDuelCategory,
  normalizeRoomCode,
  normalizeRoomMode,
  resolveEffectiveRoom,
  sanitizeArenaMaxPlayers,
  sanitizePlayerEmoji,
  sanitizePlayerName,
  sanitizeRoundSeconds,
  type DuelAnswerKeyMap,
  type DuelMatchHistoryParticipant,
  type DuelMatchHistoryRecord,
  type ScrollaPlayer,
  type ScrollaRoom,
  type ScrollaRoomStatus,
} from '@/lib/duelStore';

// In-memory store used automatically when DATABASE_URL is absent (local/dev/CI)
const globalForDuels = globalThis as typeof globalThis & {
  __scrollyMemoryDuels?: Map<string, ScrollaRoom>;
  __scrollyMemoryDuelHistory?: Map<
    string,
    DuelMatchHistoryRecord & { participantActorKeys: string[] }
  >;
};

function getMemoryHistoryMap(): Map<
  string,
  DuelMatchHistoryRecord & { participantActorKeys: string[] }
> {
  if (!globalForDuels.__scrollyMemoryDuelHistory) {
    globalForDuels.__scrollyMemoryDuelHistory = new Map();
  }
  return globalForDuels.__scrollyMemoryDuelHistory;
}

export function isRoomArchivable(room: ScrollaRoom): boolean {
  if (room.players.length === 0) return false;
  if (room.status === 'lobby') return false;
  const anyScoredOrFinished = room.players.some(
    (p) => p.finishedAt !== null || typeof p.score === 'number'
  );
  const arenaCompleted =
    normalizeRoomMode(room.mode) === 'arena' && (room.currentRound ?? 0) > room.questionCount;
  return anyScoredOrFinished || arenaCompleted;
}

function shouldArchiveImmediately(room: ScrollaRoom): boolean {
  if (!isRoomArchivable(room)) return false;
  const mode = normalizeRoomMode(room.mode);
  if (mode === 'arena') {
    return (
      (room.currentRound ?? 0) > room.questionCount ||
      room.players.every((p) => p.finishedAt !== null)
    );
  }
  return room.players.some((p) => p.finishedAt !== null);
}

function buildMatchHistoryRecord(
  room: ScrollaRoom,
  finishedAtIso: string
): {
  record: DuelMatchHistoryRecord;
  participantIds: string[];
  participantActorKeys: string[];
} {
  const standings = getArenaStandings(room);
  const participants: DuelMatchHistoryParticipant[] = standings.map((p) => ({
    id: p.id,
    name: p.name,
    emoji: p.emoji,
    score: typeof p.score === 'number' ? p.score : 0,
    elapsedSec: typeof p.elapsedSec === 'number' ? p.elapsedSec : null,
    answers: Array.isArray(p.answers) ? p.answers : null,
    finishedAt: p.finishedAt ?? null,
  }));
  const winner = participants[0] ?? null;
  const participantIds = Array.from(new Set(room.players.map((p) => p.id).filter(Boolean)));
  const participantActorKeys = Array.from(
    new Set(
      room.players
        .map((p) => p.actorKey)
        .filter((k): k is string => typeof k === 'string' && k.length > 0)
    )
  );
  const record: DuelMatchHistoryRecord = {
    roomCode: room.code,
    mode: normalizeRoomMode(room.mode),
    category: normalizeDuelCategory(room.category),
    questionCount: room.questionCount,
    hostId: room.hostId,
    winnerId: winner?.id ?? null,
    winnerName: winner?.name ?? null,
    participants,
    startedAt: room.startsAt ?? null,
    finishedAt: finishedAtIso,
    createdAt: room.createdAt || finishedAtIso,
  };
  return { record, participantIds, participantActorKeys };
}

function mergeParticipants(
  existing: DuelMatchHistoryParticipant[],
  incoming: DuelMatchHistoryParticipant[]
): DuelMatchHistoryParticipant[] {
  const byId = new Map<string, DuelMatchHistoryParticipant>();
  for (const p of existing) {
    if (p?.id) byId.set(p.id, p);
  }
  for (const p of incoming) {
    if (!p?.id) continue;
    const prev = byId.get(p.id);
    if (!prev) {
      byId.set(p.id, p);
    } else {
      const incomingBetter =
        (p.finishedAt !== null && prev.finishedAt === null) ||
        p.score > prev.score ||
        (p.score === prev.score && p.finishedAt !== null);
      byId.set(p.id, incomingBetter ? p : prev);
    }
  }
  return Array.from(byId.values()).sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aElapsed = typeof a.elapsedSec === 'number' ? a.elapsedSec : Number.POSITIVE_INFINITY;
    const bElapsed = typeof b.elapsedSec === 'number' ? b.elapsedSec : Number.POSITIVE_INFINITY;
    if (aElapsed !== bElapsed) return aElapsed - bElapsed;
    return a.name.localeCompare(b.name);
  });
}

function archiveRoomInMemory(room: ScrollaRoom, finishedAtIso: string): void {
  if (!isRoomArchivable(room)) return;
  const { record, participantActorKeys } = buildMatchHistoryRecord(room, finishedAtIso);
  const historyMap = getMemoryHistoryMap();
  const prev = historyMap.get(room.code);
  if (prev) {
    const mergedParticipants = mergeParticipants(prev.participants, record.participants);
    const mergedActorKeys = Array.from(
      new Set([...prev.participantActorKeys, ...participantActorKeys])
    );
    const winner = mergedParticipants[0] ?? null;
    historyMap.set(room.code, {
      ...record,
      participants: mergedParticipants,
      winnerId: winner?.id ?? null,
      winnerName: winner?.name ?? null,
      participantActorKeys: mergedActorKeys,
    });
  } else {
    historyMap.set(room.code, { ...record, participantActorKeys });
  }
  // Cap in-memory history size to protect 384 MB heap limit
  while (historyMap.size > 500) {
    const oldestKey = historyMap.keys().next().value;
    if (!oldestKey) break;
    historyMap.delete(oldestKey);
  }
}

async function archiveRoomInPostgres(
  room: ScrollaRoom,
  finishedAtIso: string,
  queryable: { query: PoolClient['query'] }
): Promise<void> {
  if (!isRoomArchivable(room)) return;
  const { record, participantIds, participantActorKeys } = buildMatchHistoryRecord(
    room,
    finishedAtIso
  );

  // Merge with any existing archived snapshot so players leaving one-by-one never erase prior participants
  const existingRes = await queryable.query<{
    participants: unknown;
    participant_ids: string[] | null;
    participant_actor_keys: string[] | null;
  }>(
    `SELECT participants, participant_ids, participant_actor_keys
     FROM duel_match_history
     WHERE room_code = $1`,
    [record.roomCode]
  );
  const existingRow = existingRes.rows[0];
  let finalParticipants = record.participants;
  let finalParticipantIds = participantIds;
  let finalParticipantActorKeys = participantActorKeys;
  if (existingRow) {
    const prevParticipants = Array.isArray(existingRow.participants)
      ? (existingRow.participants as DuelMatchHistoryParticipant[])
      : [];
    finalParticipants = mergeParticipants(prevParticipants, record.participants);
    finalParticipantIds = Array.from(
      new Set([...(existingRow.participant_ids ?? []), ...participantIds])
    );
    finalParticipantActorKeys = Array.from(
      new Set([...(existingRow.participant_actor_keys ?? []), ...participantActorKeys])
    );
  }
  const winner = finalParticipants[0] ?? null;

  await queryable.query(
    `INSERT INTO duel_match_history (
       room_code, mode, category, question_count, host_id,
       winner_id, winner_name, participants, participant_ids, participant_actor_keys,
       started_at, finished_at, created_at
     ) VALUES (
       $1, $2, $3, $4, $5,
       $6, $7, $8::jsonb, $9::text[], $10::text[],
       $11::timestamptz, $12::timestamptz, $13::timestamptz
     )
     ON CONFLICT (room_code) DO UPDATE SET
       winner_id = EXCLUDED.winner_id,
       winner_name = EXCLUDED.winner_name,
       participants = EXCLUDED.participants,
       participant_ids = EXCLUDED.participant_ids,
       participant_actor_keys = EXCLUDED.participant_actor_keys,
       finished_at = EXCLUDED.finished_at`,
    [
      record.roomCode,
      record.mode,
      record.category,
      record.questionCount,
      record.hostId,
      winner?.id ?? null,
      winner?.name ?? null,
      JSON.stringify(finalParticipants),
      finalParticipantIds,
      finalParticipantActorKeys,
      record.startedAt,
      record.finishedAt,
      record.createdAt,
    ]
  );
}

export function getMemoryDuelMap(): Map<string, ScrollaRoom> {
  if (!globalForDuels.__scrollyMemoryDuels) {
    globalForDuels.__scrollyMemoryDuels = new Map<string, ScrollaRoom>();
  }
  // Archive finished rooms before pruning rooms older than 6 hours
  const nowIso = new Date().toISOString();
  const cutoff = Date.now() - 1000 * 60 * 60 * 6;
  for (const [k, room] of globalForDuels.__scrollyMemoryDuels) {
    if (Date.parse(room.updatedAt) < cutoff) {
      archiveRoomInMemory(room, nowIso);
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
  answer_key?: unknown;
  is_public?: boolean | null;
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

function parseAnswerKey(raw: unknown): DuelAnswerKeyMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return raw as DuelAnswerKeyMap;
}

function mapDbRoomRow(row: DbDuelRoomRow): ScrollaRoom {
  const normalizedMode = normalizeRoomMode(row.mode);
  return {
    code: normalizeRoomCode(row.code),
    mode: normalizedMode,
    category: normalizeDuelCategory(row.category),
    questionCount: Number(row.question_count || 5),
    cardIds: Array.isArray(row.card_ids) ? (row.card_ids as string[]) : [],
    answerKey: parseAnswerKey(row.answer_key),
    isPublic: Boolean(row.is_public),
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
  answerKey?: DuelAnswerKeyMap;
  isPublic?: boolean;
}): Promise<{ room: ScrollaRoom; serverNow: string }> {
  const hostId = params.hostId.trim().slice(0, 128);
  const hostName = sanitizePlayerName(params.hostName);
  const hostEmoji = sanitizePlayerEmoji(params.hostEmoji);
  const mode = normalizeRoomMode(params.mode);
  const maxPlayers = sanitizeArenaMaxPlayers(mode, params.maxPlayers);
  const roundSeconds = sanitizeRoundSeconds(params.roundSeconds);
  const answerKey = params.answerKey ?? {};
  const isPublic = Boolean(params.isPublic);

  if (!hasDatabaseUrl()) {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const map = getMemoryDuelMap();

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
      answerKey,
      isPublic,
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

  // Archive any finished stale rooms before deleting rooms older than 6 hours
  const staleRes = await pool.query<DbDuelRoomRow>(
    `SELECT * FROM duel_rooms WHERE updated_at < NOW() - INTERVAL '6 hours'`
  );
  const archiveIso = new Date().toISOString();
  for (const staleRow of staleRes.rows) {
    const staleRoom = mapDbRoomRow(staleRow);
    if (isRoomArchivable(staleRoom)) {
      await archiveRoomInPostgres(staleRoom, staleRoom.updatedAt || archiveIso, pool);
    }
  }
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
        code, mode, category, question_count, card_ids, answer_key, is_public,
        host_id, players, kicked_ids, kicked_actor_keys, status, starts_at,
        round_seconds, current_round, max_players, created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5::jsonb, $6::jsonb, $7,
        $8, $9::jsonb, '[]'::jsonb, '[]'::jsonb, 'lobby', NULL,
        $10, 0, $11, NOW(), NOW()
      )
      ON CONFLICT (code) DO NOTHING
      RETURNING *, NOW() AS db_now`,
      [
        code,
        mode,
        params.category,
        params.questionCount,
        JSON.stringify(params.cardIds),
        JSON.stringify(answerKey),
        isPublic,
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

// Register fetcher for PostgreSQL LISTEN/NOTIFY fan-out
registerDuelRoomFetcher(getScrollaRoomServer);

export async function listPublicScrollaRoomsServer(options?: {
  mode?: '1v1' | 'arena';
  category?: string;
  limit?: number;
}): Promise<{ rooms: ScrollaRoom[]; serverNow: string }> {
  const limit = Math.max(1, Math.min(30, Math.floor(options?.limit ?? 20)));
  const filterMode = options?.mode ? normalizeRoomMode(options.mode) : null;
  const filterCategory =
    options?.category && options.category !== 'all'
      ? normalizeDuelCategory(options.category)
      : null;

  if (!hasDatabaseUrl()) {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const cutoffMs = nowMs - 30 * 60 * 1000;
    const rooms: ScrollaRoom[] = [];
    for (const rawRoom of getMemoryDuelMap().values()) {
      if (!rawRoom.isPublic) continue;
      const effective = resolveEffectiveRoom(rawRoom, nowMs);
      if (effective.status !== 'lobby') continue;
      const updatedMs = Date.parse(effective.updatedAt || effective.createdAt);
      if (Number.isFinite(updatedMs) && updatedMs < cutoffMs) continue;
      const maxPlayers = sanitizeArenaMaxPlayers(effective.mode, effective.maxPlayers);
      if (effective.players.length === 0 || effective.players.length >= maxPlayers) continue;
      if (filterMode && normalizeRoomMode(effective.mode) !== filterMode) continue;
      if (filterCategory && effective.category !== filterCategory) continue;
      rooms.push(effective);
    }
    rooms.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    return { rooms: rooms.slice(0, limit), serverNow: nowIso };
  }

  await ensureSchema();
  const pool = getPool();
  const res = await pool.query<DbDuelRoomRow & { db_now: Date }>(
    `SELECT *, NOW() AS db_now
     FROM duel_rooms
     WHERE is_public = TRUE
       AND status = 'lobby'
       AND updated_at >= NOW() - INTERVAL '30 minutes'
     ORDER BY updated_at DESC
     LIMIT 60`
  );
  const dbNowDate = res.rows[0]?.db_now instanceof Date ? res.rows[0].db_now : new Date();
  const nowMs = dbNowDate.getTime();
  const rooms: ScrollaRoom[] = [];
  for (const row of res.rows) {
    const effective = resolveEffectiveRoom(mapDbRoomRow(row), nowMs);
    if (effective.status !== 'lobby') continue;
    const maxPlayers = sanitizeArenaMaxPlayers(effective.mode, effective.maxPlayers);
    if (effective.players.length === 0 || effective.players.length >= maxPlayers) continue;
    if (filterMode && normalizeRoomMode(effective.mode) !== filterMode) continue;
    if (filterCategory && effective.category !== filterCategory) continue;
    rooms.push(effective);
    if (rooms.length >= limit) break;
  }
  return { rooms, serverNow: dbNowDate.toISOString() };
}

export async function listDuelMatchHistoryServer(options?: {
  playerId?: string | null;
  actorKeys?: string[];
  limit?: number;
}): Promise<DuelMatchHistoryRecord[]> {
  const limit = Math.max(1, Math.min(50, Math.floor(options?.limit ?? 20)));
  const cleanPlayerId = options?.playerId?.trim() || null;
  const cleanActorKeys = (options?.actorKeys ?? []).filter(
    (k): k is string => typeof k === 'string' && k.trim().length > 0
  );

  if (!hasDatabaseUrl()) {
    const all = Array.from(getMemoryHistoryMap().values());
    const filtered =
      cleanPlayerId || cleanActorKeys.length > 0
        ? all.filter(
            (entry) =>
              (cleanPlayerId && entry.participants.some((p) => p.id === cleanPlayerId)) ||
              (cleanActorKeys.length > 0 &&
                entry.participantActorKeys.some((k) => cleanActorKeys.includes(k)))
          )
        : all;
    filtered.sort((a, b) => Date.parse(b.finishedAt) - Date.parse(a.finishedAt));
    return filtered.slice(0, limit).map(({ participantActorKeys: _ignored, ...rec }) => rec);
  }

  await ensureSchema();
  const pool = getPool();

  let res;
  if (cleanPlayerId && cleanActorKeys.length > 0) {
    res = await pool.query<{
      room_code: string;
      mode: string;
      category: string;
      question_count: number;
      host_id: string;
      winner_id: string | null;
      winner_name: string | null;
      participants: unknown;
      started_at: Date | string | null;
      finished_at: Date | string;
      created_at: Date | string;
    }>(
      `SELECT room_code, mode, category, question_count, host_id,
              winner_id, winner_name, participants, started_at, finished_at, created_at
       FROM duel_match_history
       WHERE $1 = ANY(participant_ids)
          OR participant_actor_keys && $2::text[]
       ORDER BY finished_at DESC
       LIMIT $3`,
      [cleanPlayerId, cleanActorKeys, limit]
    );
  } else if (cleanPlayerId) {
    res = await pool.query<{
      room_code: string;
      mode: string;
      category: string;
      question_count: number;
      host_id: string;
      winner_id: string | null;
      winner_name: string | null;
      participants: unknown;
      started_at: Date | string | null;
      finished_at: Date | string;
      created_at: Date | string;
    }>(
      `SELECT room_code, mode, category, question_count, host_id,
              winner_id, winner_name, participants, started_at, finished_at, created_at
       FROM duel_match_history
       WHERE $1 = ANY(participant_ids)
       ORDER BY finished_at DESC
       LIMIT $2`,
      [cleanPlayerId, limit]
    );
  } else if (cleanActorKeys.length > 0) {
    res = await pool.query<{
      room_code: string;
      mode: string;
      category: string;
      question_count: number;
      host_id: string;
      winner_id: string | null;
      winner_name: string | null;
      participants: unknown;
      started_at: Date | string | null;
      finished_at: Date | string;
      created_at: Date | string;
    }>(
      `SELECT room_code, mode, category, question_count, host_id,
              winner_id, winner_name, participants, started_at, finished_at, created_at
       FROM duel_match_history
       WHERE participant_actor_keys && $1::text[]
       ORDER BY finished_at DESC
       LIMIT $2`,
      [cleanActorKeys, limit]
    );
  } else {
    res = await pool.query<{
      room_code: string;
      mode: string;
      category: string;
      question_count: number;
      host_id: string;
      winner_id: string | null;
      winner_name: string | null;
      participants: unknown;
      started_at: Date | string | null;
      finished_at: Date | string;
      created_at: Date | string;
    }>(
      `SELECT room_code, mode, category, question_count, host_id,
              winner_id, winner_name, participants, started_at, finished_at, created_at
       FROM duel_match_history
       ORDER BY finished_at DESC
       LIMIT $1`,
      [limit]
    );
  }

  return res.rows.map((row) => ({
    roomCode: row.room_code,
    mode: normalizeRoomMode(row.mode),
    category: normalizeDuelCategory(row.category),
    questionCount: Number(row.question_count || 5),
    hostId: row.host_id,
    winnerId: row.winner_id,
    winnerName: row.winner_name,
    participants: Array.isArray(row.participants)
      ? (row.participants as DuelMatchHistoryParticipant[])
      : [],
    startedAt:
      row.started_at instanceof Date
        ? row.started_at.toISOString()
        : row.started_at
          ? String(row.started_at)
          : null,
    finishedAt:
      row.finished_at instanceof Date ? row.finished_at.toISOString() : String(row.finished_at),
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  }));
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
      // Archive pre-leave snapshot before deleting active room
      if (isRoomArchivable(effective)) {
        archiveRoomInMemory(effective, nowIso);
      }
      map.delete(code);
      publishLocalDuelEvent({ code, deleted: true, serverNow: nowIso });
    } else {
      if (updated.players.length < effective.players.length && isRoomArchivable(effective)) {
        archiveRoomInMemory(effective, nowIso);
      }
      map.set(code, updated);
      if (shouldArchiveImmediately(updated)) {
        archiveRoomInMemory(updated, nowIso);
      }
      publishLocalDuelEvent({ code, room: updated, serverNow: nowIso });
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
    const isDeleted = next.players.length === 0;
    if (isDeleted) {
      if (isRoomArchivable(effective)) {
        await archiveRoomInPostgres(effective, nowIso, client);
      }
      await client.query(`DELETE FROM duel_rooms WHERE code = $1`, [code]);
    } else {
      if (next.players.length < effective.players.length && isRoomArchivable(effective)) {
        await archiveRoomInPostgres(effective, nowIso, client);
      }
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
      if (shouldArchiveImmediately(next)) {
        await archiveRoomInPostgres(next, nowIso, client);
      }
    }

    // Notify all dynos listening on duel_room_updates upon transaction commit
    await client.query(`SELECT pg_notify($1, $2)`, [
      DUEL_PG_NOTIFY_CHANNEL,
      JSON.stringify({ code, updatedAt: nowIso, deleted: isDeleted }),
    ]);

    await client.query('COMMIT');
    return { ok: true, status: 200, room: next, serverNow: nowIso };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
