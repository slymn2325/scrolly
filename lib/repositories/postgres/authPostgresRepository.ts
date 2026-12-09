import { randomUUID } from 'node:crypto';
import { canonicalizeEmail, normalizeEmail } from '@/lib/auth/crypto';
import { normalizeBadgeList, type GuestExtraSignals } from '@/lib/auth/mergeProgress';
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
import type {
  AuthRepository,
  OtpChallengeInput,
  OtpRateLimitStatus,
  OtpRecord,
  PgQueryable,
} from '@/lib/repositories/types';
import type { AuthUserDto } from '@/types/auth';

interface DbJoinedUserRow {
  id: string;
  email: string;
  canonical_email?: string | null;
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

const USER_WITH_PROGRESS_SELECT = `
  SELECT
    u.id,
    u.email,
    u.canonical_email,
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
        // Ensure canonical progress row exists for this user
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

    async findUserBySessionTokenHash(tokenHash: string): Promise<AuthUserDto | null> {
      const db = await getDb();
      const res = await db.query<DbJoinedUserRow>(
        `SELECT
           u.id, u.email, u.canonical_email, u.guest_merged_at, u.created_at, u.updated_at,
           up.display_name, up.xp, up.weekly_xp, up.daily_best_score, up.last_daily_quiz_date,
           up.streak, up.last_visit_date, up.seen_ids, up.favorite_ids, up.liked_ids,
           up.vocab_notebook, up.category_weights, up.category_accuracy, up.badges,
           up.linked_device_ids, up.updated_at AS progress_updated_at
         FROM user_sessions s
         INNER JOIN users u ON u.id = s.user_id
         LEFT JOIN user_progress up ON up.user_id = u.id
         WHERE s.token_hash = $1
           AND s.expires_at > NOW()
         LIMIT 1`,
        [tokenHash]
      );
      const row = res.rows[0];
      return row ? mapJoinedUserRowToDto(row) : null;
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
  };

  return repo;
}
