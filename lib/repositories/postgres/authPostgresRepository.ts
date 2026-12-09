import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { canonicalizeEmail, normalizeEmail } from '@/lib/auth/crypto';
import {
  mergeUserProgress,
  normalizeBadgeList,
  type GuestExtraSignals,
} from '@/lib/auth/mergeProgress';
import { getPool } from '@/lib/db/pool';
import { ensureSchema } from '@/lib/db/schema';
import { sanitizeDisplayText } from '@/lib/originPolicy';
import {
  isValidDeviceId,
  sanitizeCategoryAccuracy,
  sanitizeCategoryWeights,
  sanitizeDateStr,
  sanitizeNonNegInt,
  sanitizeStringArray,
  sanitizeVocabNotebook,
} from '@/lib/progress/sanitizers';
import type { PersistedProfileDto } from '@/lib/progress/types';
import type {
  AtomicGuestMergeInput,
  AuthRepository,
  OtpChallengeInput,
  OtpRateLimitStatus,
  OtpRecord,
  PendingMergeMeta,
  PendingMergeSessionRecord,
  PgQueryable,
} from '@/lib/repositories/types';
import type { AccountPlan, AuthUserDto, GuestMergeMode } from '@/types/auth';

interface DbJoinedUserRow {
  id: string;
  email: string;
  canonical_email?: string | null;
  plan?: string | null;
  guest_merged_at?: Date | string | null;
  created_at: Date | string | null;
  updated_at: Date | string | null;
  display_name?: string | null;
  xp?: number | null;
  weekly_xp?: number | null;
  daily_best_score?: number | null;
  last_daily_quiz_date?: string | null;
  streak?: number | null;
  last_visit_date?: string | null;
  seen_ids?: unknown;
  favorite_ids?: unknown;
  liked_ids?: unknown;
  vocab_notebook?: unknown;
  category_weights?: unknown;
  category_accuracy?: unknown;
  badges?: unknown;
  linked_device_ids?: unknown;
  progress_updated_at?: Date | string | null;
}

interface DbPendingSessionRow extends DbJoinedUserRow {
  session_id: string;
  expires_at: Date | string;
  pending_merge_guest_id: string | null;
  pending_merge_meta: unknown;
}

interface DbGuestProgressRow {
  id?: string;
  device_id: string | null;
  user_id: string | null;
  display_name?: string | null;
  handle?: string | null;
  xp?: number | null;
  weekly_xp?: number | null;
  daily_best_score?: number | null;
  last_daily_quiz_date?: string | null;
  streak?: number | null;
  last_visit_date?: string | null;
  seen_ids?: unknown;
  favorite_ids?: unknown;
  liked_ids?: unknown;
  vocab_notebook?: unknown;
  category_weights?: unknown;
  category_accuracy?: unknown;
  badges?: unknown;
  updated_at?: Date | string | null;
}

const USER_WITH_PROGRESS_SELECT = `
  SELECT
    u.id,
    u.email,
    u.canonical_email,
    u.plan,
    u.guest_merged_at,
    u.created_at,
    u.updated_at,
    up.display_name,
    up.xp,
    up.weekly_xp,
    up.daily_best_score,
    up.last_daily_quiz_date,
    up.streak,
    up.last_visit_date,
    up.seen_ids,
    up.favorite_ids,
    up.liked_ids,
    up.vocab_notebook,
    up.category_weights,
    up.category_accuracy,
    up.badges,
    up.linked_device_ids,
    up.updated_at AS progress_updated_at
  FROM users u
  LEFT JOIN user_progress up ON up.user_id = u.id
`;

function normalizePlan(raw: unknown): AccountPlan {
  return raw === 'pro' ? 'pro' : 'starter';
}

function parsePendingMergeMeta(raw: unknown): PendingMergeMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const existing = obj.existingAccountSummary as Record<string, unknown> | undefined;
  const guest = obj.guestSummary as Record<string, unknown> | undefined;
  if (!existing || !guest || typeof existing !== 'object' || typeof guest !== 'object') {
    return null;
  }
  return {
    existingAccountSummary: {
      nickname: typeof existing.nickname === 'string' ? existing.nickname : 'Merak Kâşifi',
      xp: sanitizeNonNegInt(existing.xp, 0),
      streak: sanitizeNonNegInt(existing.streak, 0, 36500),
      savedCount: sanitizeNonNegInt(existing.savedCount, 0),
    },
    guestSummary: {
      nickname: typeof guest.nickname === 'string' ? guest.nickname : 'Merak Kâşifi',
      xp: sanitizeNonNegInt(guest.xp, 0),
      streak: sanitizeNonNegInt(guest.streak, 0, 36500),
      savedCount: sanitizeNonNegInt(guest.savedCount, 0),
    },
  };
}

function mapJoinedUserRowToDto(row: DbJoinedUserRow): AuthUserDto {
  const nowIso = new Date().toISOString();
  const guestMergedAt =
    row.guest_merged_at instanceof Date
      ? row.guest_merged_at.toISOString()
      : row.guest_merged_at
        ? String(row.guest_merged_at)
        : null;
  const updatedRaw = row.progress_updated_at ?? row.updated_at;
  return {
    id: row.id,
    email: normalizeEmail(row.email),
    plan: normalizePlan(row.plan),
    nickname: typeof row.display_name === 'string' ? sanitizeDisplayText(row.display_name, 28) : '',
    xp: sanitizeNonNegInt(row.xp, 0),
    weeklyXp: sanitizeNonNegInt(row.weekly_xp, 0),
    dailyBestScore: sanitizeNonNegInt(row.daily_best_score, 0),
    lastDailyQuizDate: sanitizeDateStr(row.last_daily_quiz_date),
    streak: sanitizeNonNegInt(row.streak, 0, 36500),
    lastVisitDate: sanitizeDateStr(row.last_visit_date),
    seenIds: sanitizeStringArray(row.seen_ids, 2500),
    favoriteIds: sanitizeStringArray(row.favorite_ids, 500),
    likedIds: sanitizeStringArray(row.liked_ids, 500),
    vocabNotebook: sanitizeVocabNotebook(row.vocab_notebook, 250),
    categoryWeights: sanitizeCategoryWeights(row.category_weights),
    categoryAccuracy: sanitizeCategoryAccuracy(row.category_accuracy),
    badges: normalizeBadgeList(row.badges),
    linkedDeviceIds: sanitizeStringArray(row.linked_device_ids, 50),
    guestMergedAt,
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at || nowIso),
    updatedAt:
      updatedRaw instanceof Date ? updatedRaw.toISOString() : String(updatedRaw || nowIso),
  };
}

function mapGuestProgressRow(row: DbGuestProgressRow, fallbackDeviceId: string): PersistedProfileDto {
  return {
    deviceId: row.device_id || fallbackDeviceId,
    userId: row.user_id ?? null,
    username: typeof row.display_name === 'string' ? sanitizeDisplayText(row.display_name, 28) : '',
    handle: typeof row.handle === 'string' ? row.handle : '',
    xp: sanitizeNonNegInt(row.xp, 0),
    weeklyXp: sanitizeNonNegInt(row.weekly_xp, 0),
    dailyBestScore: sanitizeNonNegInt(row.daily_best_score, 0),
    lastDailyQuizDate: sanitizeDateStr(row.last_daily_quiz_date),
    streak: sanitizeNonNegInt(row.streak, 0, 36500),
    lastVisitDate: sanitizeDateStr(row.last_visit_date),
    seenIds: sanitizeStringArray(row.seen_ids, 2500),
    favoriteIds: sanitizeStringArray(row.favorite_ids, 500),
    likedIds: sanitizeStringArray(row.liked_ids, 500),
    vocabNotebook: sanitizeVocabNotebook(row.vocab_notebook, 250),
    categoryWeights: sanitizeCategoryWeights(row.category_weights),
    categoryAccuracy: sanitizeCategoryAccuracy(row.category_accuracy),
    badges: normalizeBadgeList(row.badges),
    updatedAt:
      row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : String(row.updated_at || new Date().toISOString()),
  };
}

export function createAuthPostgresRepository(injectedDb?: PgQueryable): AuthRepository {
  const getDb = async (): Promise<PgQueryable> => {
    if (injectedDb) return injectedDb;
    await ensureSchema();
    return getPool();
  };

  const repo: AuthRepository = {
    mode: 'postgres',

    async findUserById(userId: string): Promise<AuthUserDto | null> {
      const db = await getDb();
      const res = await db.query<DbJoinedUserRow>(
        `${USER_WITH_PROGRESS_SELECT} WHERE u.id = $1 LIMIT 1`,
        [userId]
      );
      const row = res.rows[0];
      return row ? mapJoinedUserRowToDto(row) : null;
    },

    async findUserByCanonicalEmail(canonicalEmail: string): Promise<AuthUserDto | null> {
      const db = await getDb();
      const cleanCanonical = canonicalizeEmail(canonicalEmail);
      const res = await db.query<DbJoinedUserRow>(
        `${USER_WITH_PROGRESS_SELECT}
         WHERE u.canonical_email = $1 OR LOWER(u.email) = $1
         ORDER BY u.created_at ASC
         LIMIT 1`,
        [cleanCanonical]
      );
      const row = res.rows[0];
      return row ? mapJoinedUserRowToDto(row) : null;
    },

    async createOrGetUserByEmail(
      email: string,
      canonicalEmail: string
    ): Promise<{ user: AuthUserDto; isNewAccount: boolean }> {
      const db = await getDb();
      const cleanEmail = normalizeEmail(email);
      const cleanCanonical = canonicalizeEmail(canonicalEmail);

      const existing = await repo.findUserByCanonicalEmail(cleanCanonical);
      if (existing) {
        return { user: existing, isNewAccount: false };
      }

      const id = randomUUID();
      await db.query(
        `INSERT INTO users (id, email, canonical_email)
         VALUES ($1, $2, $3)
         ON CONFLICT DO NOTHING`,
        [id, cleanEmail, cleanCanonical]
      );

      const found = await repo.findUserByCanonicalEmail(cleanCanonical);
      if (found) {
        await db.query(
          `INSERT INTO user_progress (id, user_id)
           VALUES ($1, $2)
           ON CONFLICT (user_id) DO NOTHING`,
          [`user:${found.id}`, found.id]
        );
        return { user: found, isNewAccount: found.id === id };
      }

      throw new Error('Failed to create or load user record.');
    },

    async getUserPlanById(userId: string): Promise<AccountPlan> {
      const cleanId = String(userId || '').trim();
      if (!cleanId) return 'starter';
      const db = await getDb();
      const res = await db.query<{ plan: string | null }>(
        `SELECT plan FROM users WHERE id = $1 LIMIT 1`,
        [cleanId]
      );
      return normalizePlan(res.rows[0]?.plan);
    },

    async markGuestMerged(userId: string, mergedAtIso: string): Promise<void> {
      const db = await getDb();
      await db.query(
        `UPDATE users
         SET guest_merged_at = COALESCE(guest_merged_at, $2::timestamptz),
             updated_at = NOW()
         WHERE id = $1`,
        [userId, mergedAtIso]
      );
    },

    async isDeviceLinkedToAnotherUser(deviceId: string, excludeUserId: string): Promise<boolean> {
      if (!isValidDeviceId(deviceId)) return false;
      const clean = deviceId.trim().slice(0, 128);
      const db = await getDb();
      const res = await db.query<{ user_id: string }>(
        `SELECT user_id FROM user_devices WHERE device_id = $1 LIMIT 1`,
        [clean]
      );
      const owner = res.rows[0]?.user_id;
      return Boolean(owner && owner !== excludeUserId);
    },

    async linkDeviceToUser(deviceId: string, userId: string): Promise<boolean> {
      if (!isValidDeviceId(deviceId)) return false;
      const clean = deviceId.trim().slice(0, 128);
      const db = await getDb();
      const existing = await db.query<{ user_id: string }>(
        `SELECT user_id FROM user_devices WHERE device_id = $1 LIMIT 1`,
        [clean]
      );
      if (existing.rows[0]?.user_id && existing.rows[0].user_id !== userId) {
        return false;
      }
      await db.query(
        `INSERT INTO user_devices (device_id, user_id)
         VALUES ($1, $2)
         ON CONFLICT (device_id) DO NOTHING`,
        [clean, userId]
      );
      return true;
    },

    async getLinkedUserIdForDevice(deviceId: string): Promise<string | null> {
      if (!isValidDeviceId(deviceId)) return null;
      const clean = deviceId.trim().slice(0, 128);
      const db = await getDb();
      const res = await db.query<{ user_id: string }>(
        `SELECT user_id FROM user_devices WHERE device_id = $1 LIMIT 1`,
        [clean]
      );
      return res.rows[0]?.user_id ?? null;
    },

    async getOtpRateLimitStatus(canonicalEmail: string, ipHash: string): Promise<OtpRateLimitStatus> {
      const db = await getDb();
      const cleanCanonical = canonicalizeEmail(canonicalEmail);
      const emailRes = await db.query<{ created_at: Date | string }>(
        `SELECT created_at
         FROM auth_otps
         WHERE (canonical_email = $1 OR email = $1)
           AND created_at > NOW() - INTERVAL '1 hour'
         ORDER BY created_at DESC`,
        [cleanCanonical]
      );
      const ipRes = await db.query<{ cnt: string | number }>(
        `SELECT COUNT(*)::INT AS cnt
         FROM auth_otps
         WHERE ip_hash = $1
           AND created_at > NOW() - INTERVAL '1 hour'`,
        [ipHash]
      );
      const latest = emailRes.rows[0]?.created_at;
      const lastCreatedAtMs = latest ? new Date(latest).getTime() : null;
      return {
        lastCreatedAtMs: lastCreatedAtMs && Number.isFinite(lastCreatedAtMs) ? lastCreatedAtMs : null,
        emailCountLastHour: emailRes.rows.length,
        ipCountLastHour: Number(ipRes.rows[0]?.cnt ?? 0),
      };
    },

    async createOtpChallenge(input: OtpChallengeInput): Promise<void> {
      const db = await getDb();
      await db.query(
        `INSERT INTO auth_otps (id, email, canonical_email, code_hash, expires_at, ip_hash)
         VALUES ($1, $2, $3, $4, $5::timestamptz, $6)`,
        [
          input.id,
          normalizeEmail(input.email),
          canonicalizeEmail(input.canonicalEmail),
          input.codeHash,
          input.expiresAt.toISOString(),
          input.ipHash,
        ]
      );
    },

    async getLatestActiveOtp(email: string, canonicalEmail: string): Promise<OtpRecord | null> {
      const db = await getDb();
      const res = await db.query<{
        id: string;
        email: string;
        canonical_email: string | null;
        code_hash: string;
        expires_at: Date | string;
        attempts: number;
        consumed_at: Date | string | null;
        ip_hash: string;
        created_at: Date | string;
      }>(
        `SELECT id, email, canonical_email, code_hash, expires_at, attempts, consumed_at, ip_hash, created_at
         FROM auth_otps
         WHERE (email = $1 OR canonical_email = $2)
           AND consumed_at IS NULL
         ORDER BY created_at DESC
         LIMIT 1`,
        [normalizeEmail(email), canonicalizeEmail(canonicalEmail)]
      );
      const row = res.rows[0];
      if (!row) return null;
      return {
        id: row.id,
        email: row.email,
        canonicalEmail: row.canonical_email || canonicalizeEmail(row.email),
        codeHash: row.code_hash,
        expiresAtMs: new Date(row.expires_at).getTime(),
        attempts: Number(row.attempts ?? 0),
        consumedAtMs: row.consumed_at ? new Date(row.consumed_at).getTime() : null,
        ipHash: row.ip_hash,
        createdAtMs: new Date(row.created_at).getTime(),
      };
    },

    async incrementOtpAttempts(otpId: string): Promise<number> {
      const db = await getDb();
      const res = await db.query<{ attempts: number }>(
        `UPDATE auth_otps SET attempts = attempts + 1 WHERE id = $1 RETURNING attempts`,
        [otpId]
      );
      return Number(res.rows[0]?.attempts ?? 0);
    },

    async consumeOtp(otpId: string): Promise<void> {
      const db = await getDb();
      await db.query(
        `UPDATE auth_otps SET consumed_at = NOW() WHERE id = $1 AND consumed_at IS NULL`,
        [otpId]
      );
    },

    async createSession(input: {
      id: string;
      userId: string;
      tokenHash: string;
      expiresAt: Date;
    }): Promise<void> {
      const db = await getDb();
      await db.query(
        `INSERT INTO user_sessions (id, user_id, token_hash, expires_at)
         VALUES ($1, $2, $3, $4::timestamptz)`,
        [input.id, input.userId, input.tokenHash, input.expiresAt.toISOString()]
      );
    },

    async createPendingMergeSession(input: {
      id: string;
      userId: string;
      tokenHash: string;
      expiresAt: Date;
      guestId: string;
      meta: PendingMergeMeta;
    }): Promise<void> {
      const db = await getDb();
      await db.query(
        `INSERT INTO user_sessions (id, user_id, token_hash, expires_at, pending_merge_guest_id, pending_merge_meta)
         VALUES ($1, $2, $3, $4::timestamptz, $5, $6::jsonb)`,
        [
          input.id,
          input.userId,
          input.tokenHash,
          input.expiresAt.toISOString(),
          input.guestId,
          JSON.stringify(input.meta),
        ]
      );
    },

    async findUserBySessionTokenHash(tokenHash: string): Promise<AuthUserDto | null> {
      const db = await getDb();
      const res = await db.query<DbJoinedUserRow>(
        `SELECT
           u.id, u.email, u.canonical_email, u.plan, u.guest_merged_at, u.created_at, u.updated_at,
           up.display_name, up.xp, up.weekly_xp, up.daily_best_score, up.last_daily_quiz_date,
           up.streak, up.last_visit_date, up.seen_ids, up.favorite_ids, up.liked_ids,
           up.vocab_notebook, up.category_weights, up.category_accuracy, up.badges,
           up.linked_device_ids, up.updated_at AS progress_updated_at
         FROM user_sessions s
         INNER JOIN users u ON u.id = s.user_id
         LEFT JOIN user_progress up ON up.user_id = u.id
         WHERE s.token_hash = $1
           AND s.expires_at > NOW()
           AND s.pending_merge_guest_id IS NULL
         LIMIT 1`,
        [tokenHash]
      );
      const row = res.rows[0];
      return row ? mapJoinedUserRowToDto(row) : null;
    },

    async findPendingMergeSessionByTokenHash(
      tokenHash: string
    ): Promise<PendingMergeSessionRecord | null> {
      const db = await getDb();
      const res = await db.query<DbPendingSessionRow>(
        `SELECT
           s.id AS session_id, s.expires_at, s.pending_merge_guest_id, s.pending_merge_meta,
           u.id, u.email, u.canonical_email, u.plan, u.guest_merged_at, u.created_at, u.updated_at,
           up.display_name, up.xp, up.weekly_xp, up.daily_best_score, up.last_daily_quiz_date,
           up.streak, up.last_visit_date, up.seen_ids, up.favorite_ids, up.liked_ids,
           up.vocab_notebook, up.category_weights, up.category_accuracy, up.badges,
           up.linked_device_ids, up.updated_at AS progress_updated_at
         FROM user_sessions s
         INNER JOIN users u ON u.id = s.user_id
         LEFT JOIN user_progress up ON up.user_id = u.id
         WHERE s.token_hash = $1
           AND s.pending_merge_guest_id IS NOT NULL
         LIMIT 1`,
        [tokenHash]
      );
      const row = res.rows[0];
      if (!row) return null;
      const expiresMs = new Date(row.expires_at).getTime();
      if (expiresMs <= Date.now()) {
        await db.query(`DELETE FROM user_sessions WHERE id = $1`, [row.session_id]).catch(() => {});
        return null;
      }
      const meta = parsePendingMergeMeta(row.pending_merge_meta);
      if (!row.pending_merge_guest_id || !meta) return null;
      return {
        sessionId: row.session_id,
        user: mapJoinedUserRowToDto(row),
        guestId: row.pending_merge_guest_id,
        meta,
      };
    },

    async promotePendingMergeSession(input: {
      pendingTokenHash: string;
      newSessionId: string;
      userId: string;
      newTokenHash: string;
      expiresAt: Date;
    }): Promise<void> {
      if (injectedDb) {
        await injectedDb.query(`DELETE FROM user_sessions WHERE token_hash = $1`, [
          input.pendingTokenHash,
        ]);
        await injectedDb.query(
          `INSERT INTO user_sessions (id, user_id, token_hash, expires_at)
           VALUES ($1, $2, $3, $4::timestamptz)`,
          [input.newSessionId, input.userId, input.newTokenHash, input.expiresAt.toISOString()]
        );
        return;
      }

      await ensureSchema();
      const pool = getPool();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(`DELETE FROM user_sessions WHERE token_hash = $1`, [
          input.pendingTokenHash,
        ]);
        await client.query(
          `INSERT INTO user_sessions (id, user_id, token_hash, expires_at)
           VALUES ($1, $2, $3, $4::timestamptz)`,
          [input.newSessionId, input.userId, input.newTokenHash, input.expiresAt.toISOString()]
        );
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },

    async touchSession(tokenHash: string): Promise<void> {
      const db = await getDb();
      await db
        .query(`UPDATE user_sessions SET last_seen_at = NOW() WHERE token_hash = $1`, [tokenHash])
        .catch(() => {});
    },

    async deleteSessionByTokenHash(tokenHash: string): Promise<void> {
      const db = await getDb();
      await db.query(`DELETE FROM user_sessions WHERE token_hash = $1`, [tokenHash]);
    },

    async deleteSessionsByTokenHashes(tokenHashes: string[]): Promise<void> {
      if (tokenHashes.length === 0) return;
      const db = await getDb();
      await db.query(`DELETE FROM user_sessions WHERE token_hash = ANY($1::text[])`, [tokenHashes]);
    },

    async getGuestExtraSignals(deviceId: string): Promise<GuestExtraSignals> {
      if (!isValidDeviceId(deviceId)) {
        return { likedSlugs: [], dailyBestScore: 0, dailyQuizDate: '' };
      }
      const clean = deviceId.trim().slice(0, 128);
      try {
        const db = await getDb();
        const [likesRes, quizRes] = await Promise.all([
          db.query<{ fact_slug: string }>(
            `SELECT DISTINCT fact_slug
             FROM fact_events
             WHERE device_id = $1 AND event_type = 'like'
             LIMIT 500`,
            [clean]
          ),
          db.query<{ score: number; quiz_date: string | null }>(
            `SELECT score, quiz_date
             FROM quiz_submissions
             WHERE device_id = $1 AND mode = 'daily'
             ORDER BY quiz_date DESC NULLS LAST, score DESC
             LIMIT 1`,
            [clean]
          ),
        ]);
        const likedSlugs = likesRes.rows
          .map((r) => (typeof r.fact_slug === 'string' ? r.fact_slug.trim() : ''))
          .filter(Boolean);
        const topQuiz = quizRes.rows[0];
        return {
          likedSlugs,
          dailyBestScore: sanitizeNonNegInt(topQuiz?.score, 0),
          dailyQuizDate: sanitizeDateStr(topQuiz?.quiz_date),
        };
      } catch {
        return { likedSlugs: [], dailyBestScore: 0, dailyQuizDate: '' };
      }
    },

    async executeAtomicGuestMerge(input: AtomicGuestMergeInput): Promise<AuthUserDto | null> {
      const mode: GuestMergeMode = input.mode === 'keep_existing' ? 'keep_existing' : 'merge';
      const cleanGuestId = isValidDeviceId(input.guestId)
        ? input.guestId.trim().slice(0, 128)
        : undefined;
      const boundMismatch = Boolean(
        input.boundDeviceId && cleanGuestId && input.boundDeviceId !== cleanGuestId
      );

      let client: PoolClient | null = null;
      let db: PgQueryable;
      let ownsTx = false;

      if (injectedDb) {
        db = injectedDb;
      } else {
        await ensureSchema();
        const pool = getPool();
        client = await pool.connect();
        db = client;
        ownsTx = true;
      }

      try {
        if (ownsTx) {
          await db.query('BEGIN');
        }

        const userRes = await db.query<DbJoinedUserRow>(
          `${USER_WITH_PROGRESS_SELECT} WHERE u.id = $1 LIMIT 1`,
          [input.userId]
        );
        const userRow = userRes.rows[0];
        if (!userRow) {
          if (ownsTx) await db.query('COMMIT');
          return null;
        }
        const user = mapJoinedUserRowToDto(userRow);

        if (boundMismatch || !cleanGuestId) {
          if (ownsTx) await db.query('COMMIT');
          return user;
        }

        const existingMergeRes = await db.query<{ mode: string }>(
          `SELECT mode FROM guest_merges WHERE user_id = $1 AND guest_device_id = $2 LIMIT 1`,
          [user.id, cleanGuestId]
        );
        if ((existingMergeRes.rows?.length ?? 0) > 0) {
          if (ownsTx) await db.query('COMMIT');
          return user;
        }

        const guestRes = await db.query<DbGuestProgressRow>(
          `SELECT id, device_id, user_id, display_name, handle, xp, weekly_xp,
                  daily_best_score, last_daily_quiz_date, streak, last_visit_date,
                  seen_ids, favorite_ids, liked_ids, vocab_notebook,
                  category_weights, category_accuracy, badges, updated_at
           FROM user_progress
           WHERE device_id = $1 AND user_id IS NULL
           LIMIT 1`,
          [cleanGuestId]
        );
        const guestProfile = guestRes.rows[0]
          ? mapGuestProgressRow(guestRes.rows[0], cleanGuestId)
          : null;

        const ownerRes = await db.query<{ user_id: string }>(
          `SELECT user_id FROM user_devices WHERE device_id = $1 LIMIT 1`,
          [cleanGuestId]
        );
        const existingOwner = ownerRes.rows[0]?.user_id ?? null;
        if (existingOwner && existingOwner !== user.id) {
          if (ownsTx) await db.query('COMMIT');
          return user;
        }

        if (mode === 'keep_existing') {
          await db.query(
            `INSERT INTO user_devices (device_id, user_id)
             VALUES ($1, $2)
             ON CONFLICT (device_id) DO NOTHING`,
            [cleanGuestId, user.id]
          );

          if (input.__beforeSaveHook) {
            await input.__beforeSaveHook();
          }

          const nextDevices = sanitizeStringArray([...user.linkedDeviceIds, cleanGuestId], 50);
          const updatedUser: AuthUserDto = {
            ...user,
            linkedDeviceIds: nextDevices,
            updatedAt: new Date().toISOString(),
          };

          await db.query(
            `INSERT INTO user_progress (
               id, user_id, device_id, display_name, xp, weekly_xp, daily_best_score,
               last_daily_quiz_date, streak, last_visit_date, seen_ids, favorite_ids,
               liked_ids, vocab_notebook, category_weights, category_accuracy, badges,
               linked_device_ids, updated_at
             )
             VALUES (
               $1, $2, $3, $4, $5, $6, $7,
               $8, $9, $10, $11::jsonb, $12::jsonb,
               $13::jsonb, $14::jsonb, $15::jsonb, $16::jsonb, $17::jsonb,
               $18::jsonb, NOW()
             )
             ON CONFLICT (user_id) DO UPDATE SET
               linked_device_ids = EXCLUDED.linked_device_ids,
               updated_at = NOW()`,
            [
              `user:${updatedUser.id}`,
              updatedUser.id,
              cleanGuestId,
              updatedUser.nickname,
              updatedUser.xp,
              updatedUser.weeklyXp,
              updatedUser.dailyBestScore,
              updatedUser.lastDailyQuizDate,
              updatedUser.streak,
              updatedUser.lastVisitDate,
              JSON.stringify(updatedUser.seenIds),
              JSON.stringify(updatedUser.favoriteIds),
              JSON.stringify(updatedUser.likedIds),
              JSON.stringify(updatedUser.vocabNotebook),
              JSON.stringify(updatedUser.categoryWeights),
              JSON.stringify(updatedUser.categoryAccuracy),
              JSON.stringify(updatedUser.badges),
              JSON.stringify(updatedUser.linkedDeviceIds),
            ]
          );

          await db.query(
            `DELETE FROM user_progress WHERE device_id = $1 AND user_id IS NULL`,
            [cleanGuestId]
          );

          await db.query(
            `INSERT INTO guest_merges (user_id, guest_device_id, mode)
             VALUES ($1, $2, 'keep_existing')
             ON CONFLICT (user_id, guest_device_id) DO NOTHING`,
            [user.id, cleanGuestId]
          );

          if (ownsTx) await db.query('COMMIT');
          return updatedUser;
        }

        if (user.linkedDeviceIds.includes(cleanGuestId) || guestProfile?.userId) {
          if (ownsTx) await db.query('COMMIT');
          return user;
        }

        await db.query(
          `INSERT INTO user_devices (device_id, user_id)
           VALUES ($1, $2)
           ON CONFLICT (device_id) DO NOTHING`,
          [cleanGuestId, user.id]
        );

        if (input.__beforeSaveHook) {
          await input.__beforeSaveHook();
        }

        let guestExtra: GuestExtraSignals = {
          likedSlugs: [],
          dailyBestScore: 0,
          dailyQuizDate: '',
        };
        try {
          const [likesRes, quizRes] = await Promise.all([
            db.query<{ fact_slug: string }>(
              `SELECT DISTINCT fact_slug FROM fact_events WHERE device_id = $1 AND event_type = 'like' LIMIT 500`,
              [cleanGuestId]
            ),
            db.query<{ score: number; quiz_date: string | null }>(
              `SELECT score, quiz_date FROM quiz_submissions WHERE device_id = $1 AND mode = 'daily' ORDER BY quiz_date DESC NULLS LAST, score DESC LIMIT 1`,
              [cleanGuestId]
            ),
          ]);
          guestExtra = {
            likedSlugs: likesRes.rows
              .map((r) => (typeof r.fact_slug === 'string' ? r.fact_slug.trim() : ''))
              .filter(Boolean),
            dailyBestScore: sanitizeNonNegInt(quizRes.rows[0]?.score, 0),
            dailyQuizDate: sanitizeDateStr(quizRes.rows[0]?.quiz_date),
          };
        } catch {
          // ignore extra signal errors inside tx
        }

        const merged = mergeUserProgress(
          user,
          guestProfile,
          guestExtra,
          cleanGuestId,
          input.localSnapshot,
          { addUnlinkedDeviceXp: true }
        );
        const mergedAt = new Date().toISOString();
        merged.guestMergedAt = mergedAt;

        await db.query(
          `INSERT INTO user_progress (
             id, user_id, device_id, display_name, xp, weekly_xp, daily_best_score,
             last_daily_quiz_date, streak, last_visit_date, seen_ids, favorite_ids,
             liked_ids, vocab_notebook, category_weights, category_accuracy, badges,
             linked_device_ids, updated_at
           )
           VALUES (
             $1, $2, $3, $4, $5, $6, $7,
             $8, $9, $10, $11::jsonb, $12::jsonb,
             $13::jsonb, $14::jsonb, $15::jsonb, $16::jsonb, $17::jsonb,
             $18::jsonb, NOW()
           )
           ON CONFLICT (user_id) DO UPDATE SET
             display_name = EXCLUDED.display_name,
             xp = EXCLUDED.xp,
             weekly_xp = EXCLUDED.weekly_xp,
             daily_best_score = EXCLUDED.daily_best_score,
             last_daily_quiz_date = EXCLUDED.last_daily_quiz_date,
             streak = EXCLUDED.streak,
             last_visit_date = EXCLUDED.last_visit_date,
             seen_ids = EXCLUDED.seen_ids,
             favorite_ids = EXCLUDED.favorite_ids,
             liked_ids = EXCLUDED.liked_ids,
             vocab_notebook = EXCLUDED.vocab_notebook,
             category_weights = EXCLUDED.category_weights,
             category_accuracy = EXCLUDED.category_accuracy,
             badges = EXCLUDED.badges,
             linked_device_ids = EXCLUDED.linked_device_ids,
             updated_at = NOW()`,
          [
            `user:${merged.id}`,
            merged.id,
            cleanGuestId,
            merged.nickname,
            merged.xp,
            merged.weeklyXp,
            merged.dailyBestScore,
            merged.lastDailyQuizDate,
            merged.streak,
            merged.lastVisitDate,
            JSON.stringify(merged.seenIds),
            JSON.stringify(merged.favoriteIds),
            JSON.stringify(merged.likedIds),
            JSON.stringify(merged.vocabNotebook),
            JSON.stringify(merged.categoryWeights),
            JSON.stringify(merged.categoryAccuracy),
            JSON.stringify(merged.badges),
            JSON.stringify(merged.linkedDeviceIds),
          ]
        );

        await db.query(
          `UPDATE users
           SET guest_merged_at = COALESCE(guest_merged_at, $2::timestamptz),
               updated_at = NOW()
           WHERE id = $1`,
          [merged.id, mergedAt]
        );

        await db.query(
          `DELETE FROM user_progress WHERE device_id = $1 AND user_id IS NULL`,
          [cleanGuestId]
        );

        await db.query(
          `INSERT INTO guest_merges (user_id, guest_device_id, mode)
           VALUES ($1, $2, 'merge')
           ON CONFLICT (user_id, guest_device_id) DO NOTHING`,
          [merged.id, cleanGuestId]
        );

        if (ownsTx) await db.query('COMMIT');
        return merged;
      } catch (err) {
        if (ownsTx) {
          await db.query('ROLLBACK').catch(() => {});
        }
        throw err;
      } finally {
        client?.release();
      }
    },
  };

  return repo;
}
