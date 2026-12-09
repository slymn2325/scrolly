import { getPool } from '@/lib/db/pool';
import { ensureSchema } from '@/lib/db/schema';
import { DUEL_PG_NOTIFY_CHANNEL } from '@/lib/duelEvents';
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
  type DuelAnswerKeyMap,
  type DuelMatchHistoryParticipant,
  type ScrollaPlayer,
  type ScrollaRoom,
  type ScrollaRoomStatus,
} from '@/lib/duelStore';
import {
  buildMatchHistoryRecord,
  isRoomArchivable,
  mergeParticipants,
  shouldArchiveImmediately,
} from '@/lib/repositories/gamesHelpers';
import { computeSm2NextState, normalizeSrsItemType } from '@/lib/srs';
import type { ChallengeAttemptRecord } from '@/types/challenge';
import type {
  CreateScrollaRoomInput,
  DailyGuessAttemptRow,
  GamesRepository,
  PgQueryable,
  SrsQueueItem,
  StoredChallengeRecord,
  UpsertSrsReviewInput,
} from '@/lib/repositories/types';

const TRIPLE_DATE_PREFIX = 'triple:';

interface DbSrsRow {
  id: number;
  device_id: string;
  item_type: string;
  item_id: string;
  ease_factor: string | number;
  interval_days: number;
  repetitions: number;
  next_review_at: Date | string;
  last_reviewed_at: Date | string | null;
  created_at: Date | string;
}

interface DbDuelRoomRow {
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

interface DbChallengeRow {
  code: string;
  creator_nickname: string;
  creator_score: number;
  creator_correct: number;
  total_questions: number;
  question_ids: unknown;
  questions_snapshot: unknown;
  category: string;
  lang: string;
  created_at: Date | string;
}

function mapDbSrsRow(row: DbSrsRow): SrsQueueItem {
  return {
    id: Number(row.id) || 0,
    deviceId: row.device_id,
    itemType: row.item_type,
    itemId: row.item_id,
    easeFactor: Number(row.ease_factor) || 2.5,
    intervalDays: Number(row.interval_days) || 1,
    repetitions: Number(row.repetitions) || 0,
    nextReviewAt:
      row.next_review_at instanceof Date
        ? row.next_review_at.toISOString()
        : String(row.next_review_at),
    lastReviewedAt: row.last_reviewed_at
      ? row.last_reviewed_at instanceof Date
        ? row.last_reviewed_at.toISOString()
        : String(row.last_reviewed_at)
      : null,
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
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

function mapDbChallengeRow(row: DbChallengeRow): StoredChallengeRecord {
  const questionIds = Array.isArray(row.question_ids)
    ? row.question_ids.map((id) => String(id))
    : [];
  const questionsSnapshot = Array.isArray(row.questions_snapshot) ? row.questions_snapshot : [];
  return {
    code: row.code,
    creatorNickname: row.creator_nickname,
    creatorScore: Number(row.creator_score) || 0,
    creatorCorrect: Number(row.creator_correct) || 0,
    totalQuestions: Number(row.total_questions) || questionIds.length,
    questionIds,
    questionsSnapshot,
    category: row.category || 'all',
    lang: row.lang === 'en' ? 'en' : 'tr',
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

async function archiveRoomInPostgres(
  room: ScrollaRoom,
  finishedAtIso: string,
  queryable: PgQueryable
): Promise<void> {
  if (!isRoomArchivable(room)) return;
  const { record, participantIds, participantActorKeys } = buildMatchHistoryRecord(
    room,
    finishedAtIso
  );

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

export function createGamesPostgresRepository(injectedDb?: PgQueryable): GamesRepository {
  const getDb = async (): Promise<PgQueryable> => {
    if (injectedDb) return injectedDb;
    await ensureSchema();
    return getPool();
  };

  const repo: GamesRepository = {
    mode: 'postgres',

    async listDailyGuessAttemptsForDate(date: string) {
      const db = await getDb();
      const res = await db.query<{
        guess_date: string;
        fact_id: string;
        device_id: string;
        accuracy_pct: number;
      }>(
        `SELECT guess_date, fact_id, device_id, accuracy_pct
         FROM daily_guess_attempts
         WHERE guess_date = $1`,
        [date]
      );
      return {
        attempts: res.rows.map((r) => ({
          guessDate: r.guess_date || date,
          factId: r.fact_id || '',
          deviceId: r.device_id,
          accuracyPct: Math.max(0, Math.min(100, Number(r.accuracy_pct) || 0)),
        })),
        source: 'postgres' as const,
      };
    },

    async recordDailyGuessAttempt(input: DailyGuessAttemptRow) {
      const db = await getDb();
      await db.query(
        `INSERT INTO daily_guess_attempts (guess_date, fact_id, device_id, accuracy_pct)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (guess_date, device_id) DO NOTHING`,
        [input.guessDate, input.factId, input.deviceId, input.accuracyPct]
      );
      return { source: 'postgres' as const };
    },

    async getDailyTriple(date: string, deviceId: string | null) {
      const db = await getDb();
      const tripleKey = `${TRIPLE_DATE_PREFIX}${date}`;
      const statsRes = await db.query<{ total: number; avg_acc: string | null }>(
        `SELECT COUNT(*)::INT AS total, ROUND(AVG(accuracy_pct))::TEXT AS avg_acc
         FROM daily_guess_attempts
         WHERE guess_date = $1`,
        [tripleKey]
      );
      const totalParticipants = Number(statsRes.rows[0]?.total ?? 0);
      const avgIntuition =
        statsRes.rows[0]?.avg_acc !== null && statsRes.rows[0]?.avg_acc !== undefined
          ? Number(statsRes.rows[0].avg_acc)
          : null;

      if (!deviceId) {
        return {
          rawEntry: null,
          completedDates: [],
          totalParticipants,
          avgIntuition,
          source: 'postgres' as const,
        };
      }

      const userRows = await db.query<{
        guess_date: string;
        fact_id: string;
        accuracy_pct: number;
        created_at: Date | string;
      }>(
        `SELECT guess_date, fact_id, accuracy_pct, created_at
         FROM daily_guess_attempts
         WHERE device_id = $1 AND guess_date LIKE $2
         ORDER BY guess_date DESC
         LIMIT 90`,
        [deviceId, `${TRIPLE_DATE_PREFIX}%`]
      );

      const completedDates = userRows.rows
        .map((r) => String(r.guess_date || '').slice(TRIPLE_DATE_PREFIX.length))
        .filter(Boolean);
      const todayRow = userRows.rows.find((r) => r.guess_date === tripleKey);
      return {
        rawEntry: todayRow
          ? {
              factId: todayRow.fact_id,
              accuracyPct: Math.max(0, Math.min(100, Number(todayRow.accuracy_pct) || 0)),
              createdAt:
                todayRow.created_at instanceof Date
                  ? todayRow.created_at.toISOString()
                  : String(todayRow.created_at || new Date().toISOString()),
            }
          : null,
        completedDates,
        totalParticipants,
        avgIntuition,
        source: 'postgres' as const,
      };
    },

    async submitDailyTriple(input) {
      const db = await getDb();
      const tripleKey = `${TRIPLE_DATE_PREFIX}${input.date}`;
      await db.query(
        `INSERT INTO daily_guess_attempts (guess_date, fact_id, device_id, accuracy_pct)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (guess_date, device_id) DO NOTHING`,
        [tripleKey, input.summaryFactId, input.deviceId, input.intuitionScore]
      );
      return { saved: true, source: 'postgres' as const };
    },

    async getDueSrsItems(
      deviceId: string,
      opts?: { itemType?: string; includeFuture?: boolean; limit?: number }
    ): Promise<{ items: SrsQueueItem[]; source: 'postgres' }> {
      const cleanDevice = deviceId.trim().slice(0, 128);
      if (!cleanDevice) return { items: [], source: 'postgres' };
      const db = await getDb();
      const itemType = opts?.itemType ? normalizeSrsItemType(opts.itemType) : '';
      const includeFuture = Boolean(opts?.includeFuture);
      const limit = Math.min(200, Math.max(1, Math.floor(opts?.limit ?? 40)));

      const where = ['device_id = $1'];
      const params: unknown[] = [cleanDevice];
      if (itemType) {
        params.push(itemType);
        where.push(`item_type = $${params.length}`);
      }
      if (!includeFuture) {
        where.push(`next_review_at <= NOW()`);
      }
      params.push(limit);

      const res = await db.query<DbSrsRow>(
        `SELECT id, device_id, item_type, item_id, ease_factor, interval_days,
                repetitions, next_review_at, last_reviewed_at, created_at
         FROM user_srs_queue
         WHERE ${where.join(' AND ')}
         ORDER BY next_review_at ASC
         LIMIT $${params.length}`,
        params
      );
      return { items: res.rows.map(mapDbSrsRow), source: 'postgres' };
    },

    async upsertSrsReview(
      input: UpsertSrsReviewInput
    ): Promise<{ item: SrsQueueItem | null; source: 'postgres' }> {
      const deviceId = input.deviceId.trim().slice(0, 128);
      const itemType = normalizeSrsItemType(input.itemType);
      const itemId = input.itemId.trim().slice(0, 160);
      if (!deviceId || !itemId) return { item: null, source: 'postgres' };

      const db = await getDb();
      const existingRes = await db.query<DbSrsRow>(
        `SELECT id, device_id, item_type, item_id, ease_factor, interval_days,
                repetitions, next_review_at, last_reviewed_at, created_at
         FROM user_srs_queue
         WHERE device_id = $1 AND item_type = $2 AND item_id = $3
         LIMIT 1`,
        [deviceId, itemType, itemId]
      );
      const existing = existingRes.rows[0] ? mapDbSrsRow(existingRes.rows[0]) : null;
      const sm2 =
        input.sm2State ??
        computeSm2NextState(
          existing
            ? {
                itemType: normalizeSrsItemType(existing.itemType),
                itemId: existing.itemId,
                easeFactor: existing.easeFactor,
                intervalDays: existing.intervalDays,
                repetitions: existing.repetitions,
                nextReviewAt: existing.nextReviewAt,
                lastReviewedAt: existing.lastReviewedAt,
                createdAt: existing.createdAt,
              }
            : { itemType, itemId },
          input.quality
        );

      const res = await db.query<DbSrsRow>(
        `INSERT INTO user_srs_queue (
           device_id, item_type, item_id, ease_factor, interval_days,
           repetitions, next_review_at, last_reviewed_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, NOW())
         ON CONFLICT (device_id, item_type, item_id) DO UPDATE SET
           ease_factor = EXCLUDED.ease_factor,
           interval_days = EXCLUDED.interval_days,
           repetitions = EXCLUDED.repetitions,
           next_review_at = EXCLUDED.next_review_at,
           last_reviewed_at = NOW()
         RETURNING id, device_id, item_type, item_id, ease_factor, interval_days,
                   repetitions, next_review_at, last_reviewed_at, created_at`,
        [deviceId, itemType, itemId, sm2.easeFactor, sm2.intervalDays, sm2.repetitions, sm2.nextReviewAt]
      );
      return {
        item: res.rows[0] ? mapDbSrsRow(res.rows[0]) : null,
        source: 'postgres',
      };
    },

    async createScrollaRoom(params: CreateScrollaRoomInput) {
      const db = await getDb();
      const hostId = params.hostId.trim().slice(0, 128);
      const hostName = sanitizePlayerName(params.hostName);
      const hostEmoji = sanitizePlayerEmoji(params.hostEmoji);
      const mode = normalizeRoomMode(params.mode);
      const maxPlayers = sanitizeArenaMaxPlayers(mode, params.maxPlayers);
      const roundSeconds = sanitizeRoundSeconds(params.roundSeconds);
      const answerKey = params.answerKey ?? {};
      const isPublic = Boolean(params.isPublic);

      const staleRes = await db.query<DbDuelRoomRow>(
        `SELECT * FROM duel_rooms WHERE updated_at < NOW() - INTERVAL '6 hours'`
      );
      const archiveIso = new Date().toISOString();
      for (const staleRow of staleRes.rows) {
        const staleRoom = mapDbRoomRow(staleRow);
        if (isRoomArchivable(staleRoom)) {
          await archiveRoomInPostgres(staleRoom, staleRoom.updatedAt || archiveIso, db);
        }
      }
      await db.query(`DELETE FROM duel_rooms WHERE updated_at < NOW() - INTERVAL '6 hours'`);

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
        const res = await db.query<DbDuelRoomRow & { db_now?: Date }>(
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
            source: 'postgres' as const,
          };
        }
      }
      throw new Error('Could not allocate unique Scrolla room code.');
    },

    async getScrollaRoom(rawCode: string) {
      if (!isShortRoomCode(rawCode)) return null;
      const code = normalizeRoomCode(rawCode);
      const db = await getDb();
      const res = await db.query<DbDuelRoomRow & { db_now?: Date }>(
        `SELECT *, NOW() AS db_now FROM duel_rooms WHERE code = $1`,
        [code]
      );
      const row = res.rows[0];
      if (!row) return null;
      const dbNowDate = row.db_now instanceof Date ? row.db_now : new Date();
      return {
        room: resolveEffectiveRoom(mapDbRoomRow(row), dbNowDate.getTime()),
        serverNow: dbNowDate.toISOString(),
        source: 'postgres' as const,
      };
    },

    async mutateScrollaRoom(rawCode, mutator) {
      const fallbackNow = new Date().toISOString();
      if (!isShortRoomCode(rawCode)) {
        return {
          ok: false,
          status: 400,
          error: 'invalid_code',
          serverNow: fallbackNow,
          source: 'postgres' as const,
        };
      }
      const code = normalizeRoomCode(rawCode);
      const db = await getDb();
      const selectRes = await db.query<DbDuelRoomRow & { db_now?: Date }>(
        `SELECT *, NOW() AS db_now FROM duel_rooms WHERE code = $1`,
        [code]
      );
      const row = selectRes.rows[0];
      if (!row) {
        return {
          ok: false,
          status: 404,
          error: 'room_not_found',
          serverNow: new Date().toISOString(),
          source: 'postgres' as const,
        };
      }
      const nowDate = row.db_now instanceof Date ? row.db_now : new Date();
      const nowIso = nowDate.toISOString();
      const effective = resolveEffectiveRoom(mapDbRoomRow(row), nowDate.getTime());
      const outcome = mutator(structuredClone(effective), nowIso);
      if (outcome.errorCode) {
        return {
          ok: false,
          status: outcome.errorStatus || 400,
          error: outcome.errorCode,
          room: effective,
          serverNow: nowIso,
          source: 'postgres' as const,
        };
      }
      const updated = { ...outcome.next, updatedAt: nowIso };
      const isDeleted = updated.players.length === 0;
      if (isDeleted) {
        if (isRoomArchivable(effective)) {
          await archiveRoomInPostgres(effective, nowIso, db);
        }
        await db.query(`DELETE FROM duel_rooms WHERE code = $1`, [code]);
      } else {
        if (updated.players.length < effective.players.length && isRoomArchivable(effective)) {
          await archiveRoomInPostgres(effective, nowIso, db);
        }
        await db.query(
          `UPDATE duel_rooms
           SET host_id = $2,
               players = $3::jsonb,
               kicked_ids = $4::jsonb,
               kicked_actor_keys = $5::jsonb,
               status = $6,
               starts_at = $7::timestamptz,
               current_round = $8,
               round_seconds = $9,
               max_players = $10,
               updated_at = NOW()
           WHERE code = $1`,
          [
            code,
            updated.hostId,
            JSON.stringify(updated.players),
            JSON.stringify(updated.kickedIds),
            JSON.stringify(updated.kickedActorKeys ?? []),
            updated.status,
            updated.startsAt,
            Math.max(0, Math.floor(Number(updated.currentRound) || 0)),
            sanitizeRoundSeconds(updated.roundSeconds),
            sanitizeArenaMaxPlayers(updated.mode, updated.maxPlayers),
          ]
        );
        if (shouldArchiveImmediately(updated)) {
          await archiveRoomInPostgres(updated, nowIso, db);
        }
      }
      await db
        .query(`SELECT pg_notify($1, $2)`, [
          DUEL_PG_NOTIFY_CHANNEL,
          JSON.stringify({ code, updatedAt: nowIso, deleted: isDeleted }),
        ])
        .catch(() => {});
      return {
        ok: true,
        status: 200,
        room: updated,
        serverNow: nowIso,
        source: 'postgres' as const,
      };
    },

    async listPublicScrollaRooms(opts) {
      const limit = Math.max(1, Math.min(30, Math.floor(opts?.limit ?? 20)));
      const filterMode = opts?.mode ? normalizeRoomMode(opts.mode) : null;
      const filterCategory =
        opts?.category && opts.category !== 'all'
          ? normalizeDuelCategory(opts.category)
          : null;
      const db = await getDb();
      const res = await db.query<DbDuelRoomRow & { db_now?: Date }>(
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
      return { rooms, serverNow: dbNowDate.toISOString(), source: 'postgres' as const };
    },

    async listDuelMatchHistory(opts) {
      const limit = Math.max(1, Math.min(50, Math.floor(opts?.limit ?? 20)));
      const cleanPlayerId = opts?.playerId?.trim() || null;
      const cleanActorKeys = (opts?.actorKeys ?? []).filter(
        (k): k is string => typeof k === 'string' && k.trim().length > 0
      );
      const db = await getDb();

      type HistoryRow = {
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
      };

      let res: { rows: HistoryRow[] };
      if (cleanPlayerId && cleanActorKeys.length > 0) {
        res = await db.query<HistoryRow>(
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
        res = await db.query<HistoryRow>(
          `SELECT room_code, mode, category, question_count, host_id,
                  winner_id, winner_name, participants, started_at, finished_at, created_at
           FROM duel_match_history
           WHERE $1 = ANY(participant_ids)
           ORDER BY finished_at DESC
           LIMIT $2`,
          [cleanPlayerId, limit]
        );
      } else if (cleanActorKeys.length > 0) {
        res = await db.query<HistoryRow>(
          `SELECT room_code, mode, category, question_count, host_id,
                  winner_id, winner_name, participants, started_at, finished_at, created_at
           FROM duel_match_history
           WHERE participant_actor_keys && $1::text[]
           ORDER BY finished_at DESC
           LIMIT $2`,
          [cleanActorKeys, limit]
        );
      } else {
        res = await db.query<HistoryRow>(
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
    },

    async createChallenge(record: StoredChallengeRecord) {
      const db = await getDb();
      const res = await db.query<DbChallengeRow>(
        `INSERT INTO challenges (
           code, creator_nickname, creator_score, creator_correct,
           total_questions, question_ids, questions_snapshot, category, lang
         ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9)
         ON CONFLICT (code) DO NOTHING
         RETURNING code, creator_nickname, creator_score, creator_correct,
                   total_questions, question_ids, questions_snapshot, category, lang, created_at`,
        [
          record.code,
          record.creatorNickname,
          record.creatorScore,
          record.creatorCorrect,
          record.totalQuestions,
          JSON.stringify(record.questionIds),
          JSON.stringify(record.questionsSnapshot),
          record.category,
          record.lang,
        ]
      );
      return {
        record: res.rows[0] ? mapDbChallengeRow(res.rows[0]) : record,
        source: 'postgres' as const,
      };
    },

    async getChallengeByCode(code: string) {
      const db = await getDb();
      const res = await db.query<DbChallengeRow>(
        `SELECT code, creator_nickname, creator_score, creator_correct,
                total_questions, question_ids, questions_snapshot, category, lang, created_at
         FROM challenges
         WHERE code = $1
         LIMIT 1`,
        [code.trim().toUpperCase()]
      );
      return {
        record: res.rows[0] ? mapDbChallengeRow(res.rows[0]) : null,
        source: 'postgres' as const,
      };
    },

    async getChallengeAttempts(code: string, limit = 50): Promise<ChallengeAttemptRecord[]> {
      const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
      const db = await getDb();
      const res = await db.query<{
        id: string | number;
        challenge_code: string;
        challenger_nickname: string;
        score: number;
        correct_count: number;
        total_questions: number;
        elapsed_sec: number;
        answers: unknown;
        created_at: Date | string;
      }>(
        `SELECT id, challenge_code, challenger_nickname, score, correct_count,
                total_questions, elapsed_sec, answers, created_at
         FROM challenge_attempts
         WHERE challenge_code = $1
         ORDER BY score DESC, elapsed_sec ASC, created_at ASC
         LIMIT $2`,
        [code.trim().toUpperCase(), safeLimit]
      );
      return res.rows.map((row) => ({
        id: Number(row.id) || 0,
        challengeCode: row.challenge_code,
        challengerNickname: row.challenger_nickname,
        score: Math.max(0, Number(row.score) || 0),
        correctCount: Math.max(0, Number(row.correct_count) || 0),
        totalQuestions: Math.max(1, Number(row.total_questions) || 5),
        elapsedSec: Math.max(0, Number(row.elapsed_sec) || 0),
        answers: Array.isArray(row.answers) ? row.answers.map((v) => Boolean(v)) : [],
        createdAt:
          row.created_at instanceof Date
            ? row.created_at.toISOString()
            : String(row.created_at || ''),
      }));
    },

    async recordChallengeAttempt(input) {
      const code = input.challengeCode.trim().toUpperCase();
      const db = await getDb();
      const res = await db.query<{
        id: string | number;
        created_at: Date | string;
      }>(
        `INSERT INTO challenge_attempts (
           challenge_code, challenger_nickname, actor_key,
           score, correct_count, total_questions, elapsed_sec,
           selected_option_indices, answers
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb)
         RETURNING id, created_at`,
        [
          code,
          input.challengerNickname,
          input.actorKey,
          input.score,
          input.correctCount,
          input.totalQuestions,
          input.elapsedSec,
          JSON.stringify(input.selectedOptionIndices),
          JSON.stringify(input.answers),
        ]
      );
      const row = res.rows[0];
      const attempt: ChallengeAttemptRecord = {
        id: Number(row?.id) || 0,
        challengeCode: code,
        challengerNickname: input.challengerNickname,
        score: input.score,
        correctCount: input.correctCount,
        totalQuestions: input.totalQuestions,
        elapsedSec: input.elapsedSec,
        answers: input.answers,
        createdAt:
          row?.created_at instanceof Date
            ? row.created_at.toISOString()
            : String(row?.created_at || input.createdAt),
      };
      const attempts = await repo.getChallengeAttempts(code, 50);
      return { attempt, attempts };
    },

    async hasDeviceState(deviceId: string): Promise<boolean> {
      const db = await getDb();
      const res = await db.query<{ has_state: boolean }>(
        `SELECT (
           EXISTS (SELECT 1 FROM user_srs_queue WHERE device_id = $1)
           OR EXISTS (SELECT 1 FROM daily_guess_attempts WHERE device_id = $1)
         ) AS has_state`,
        [deviceId]
      );
      return Boolean(res.rows[0]?.has_state);
    },
  };

  return repo;
}
