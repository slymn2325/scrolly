import { ensureSchema, getPool, hasDatabaseUrl } from '@/lib/db';

const DEFAULT_GLOBAL_DAILY_CAP = 200;
const DEFAULT_USER_DAILY_CAP = 25;
const MAX_CONFIGURABLE_CAP = 100_000;
const MAX_MEMORY_ENTRIES = 10_000;

export type AiBudgetDenialReason =
  | 'global_daily_budget_exhausted'
  | 'user_daily_budget_exhausted';

export interface AiDailyBudgetCheckResult {
  allowed: boolean;
  reason?: AiBudgetDenialReason;
  retryAfterSec: number;
  day: string;
  globalUsed: number;
  globalCap: number;
  userUsed?: number;
  userCap?: number;
}

declare global {
  var __scrollyAiDailyBudgetStore: Map<string, number> | undefined;
}

function getMemoryBudgetStore(): Map<string, number> {
  if (!globalThis.__scrollyAiDailyBudgetStore) {
    globalThis.__scrollyAiDailyBudgetStore = new Map<string, number>();
  }
  return globalThis.__scrollyAiDailyBudgetStore;
}

function parseNonNegativeIntEnv(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw === null) return fallback;
  const trimmed = String(raw).trim();
  if (!trimmed) return fallback;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return Math.min(MAX_CONFIGURABLE_CAP, Math.floor(parsed));
}

export function getAiDailyGlobalCap(): number {
  const raw =
    process.env.AI_DAILY_GLOBAL_BUDGET ??
    process.env.MAX_DAILY_AI_GENERATIONS;
  return parseNonNegativeIntEnv(raw, DEFAULT_GLOBAL_DAILY_CAP);
}

export function getAiDailyUserCap(): number {
  return parseNonNegativeIntEnv(process.env.AI_DAILY_USER_BUDGET, DEFAULT_USER_DAILY_CAP);
}

export function getUtcDayString(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function getSecondsUntilNextUtcDay(nowMs = Date.now()): number {
  const now = new Date(nowMs);
  const nextMidnightMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0,
    0,
    0,
    0
  );
  return Math.max(1, Math.ceil((nextMidnightMs - nowMs) / 1000));
}

function globalDayBucketKey(day: string): string {
  return `global_day:${day}`;
}

function userDayBucketKey(userId: string, day: string): string {
  return `user_day:${userId}:${day}`;
}

function pruneMemoryBudgetStore(store: Map<string, number>, currentDay: string): void {
  if (store.size < 256) return;
  const suffix = `:${currentDay}`;
  for (const key of store.keys()) {
    if (!key.endsWith(suffix)) {
      store.delete(key);
    }
  }
  while (store.size >= MAX_MEMORY_ENTRIES) {
    const oldest = store.keys().next().value;
    if (!oldest) break;
    store.delete(oldest);
  }
}

function consumeInMemory(params: {
  day: string;
  retryAfterSec: number;
  globalKey: string;
  userKey: string | null;
  globalCap: number;
  userCap: number;
  cost: number;
}): AiDailyBudgetCheckResult {
  const store = getMemoryBudgetStore();
  pruneMemoryBudgetStore(store, params.day);

  const globalUsed = Math.max(0, store.get(params.globalKey) ?? 0);
  const userUsed = params.userKey ? Math.max(0, store.get(params.userKey) ?? 0) : undefined;

  if (globalUsed + params.cost > params.globalCap) {
    return {
      allowed: false,
      reason: 'global_daily_budget_exhausted',
      retryAfterSec: params.retryAfterSec,
      day: params.day,
      globalUsed,
      globalCap: params.globalCap,
      ...(params.userKey ? { userUsed, userCap: params.userCap } : {}),
    };
  }

  if (params.userKey && userUsed !== undefined && userUsed + params.cost > params.userCap) {
    return {
      allowed: false,
      reason: 'user_daily_budget_exhausted',
      retryAfterSec: params.retryAfterSec,
      day: params.day,
      globalUsed,
      globalCap: params.globalCap,
      userUsed,
      userCap: params.userCap,
    };
  }

  const nextGlobal = globalUsed + params.cost;
  store.set(params.globalKey, nextGlobal);
  let nextUser = userUsed;
  if (params.userKey && userUsed !== undefined) {
    nextUser = userUsed + params.cost;
    store.set(params.userKey, nextUser);
  }

  return {
    allowed: true,
    retryAfterSec: 0,
    day: params.day,
    globalUsed: nextGlobal,
    globalCap: params.globalCap,
    ...(params.userKey ? { userUsed: nextUser, userCap: params.userCap } : {}),
  };
}

/**
 * Atomically checks and consumes from the shared global daily AI budget and
 * (when a session userId is supplied) the per-user daily AI budget.
 * Uses PostgreSQL (`ai_daily_usage`) when `DATABASE_URL` is configured so
 * limits persist across restarts and multiple instances.
 */
export async function consumeAiDailyBudget(params?: {
  userId?: string | null;
  cost?: number;
  nowMs?: number;
}): Promise<AiDailyBudgetCheckResult> {
  const nowMs = params?.nowMs ?? Date.now();
  const cost = Math.max(1, Math.floor(params?.cost ?? 1));
  const cleanUserId = typeof params?.userId === 'string' ? params.userId.trim().slice(0, 128) : '';
  const day = getUtcDayString(nowMs);
  const retryAfterSec = getSecondsUntilNextUtcDay(nowMs);
  const globalCap = getAiDailyGlobalCap();
  const userCap = getAiDailyUserCap();
  const globalKey = globalDayBucketKey(day);
  const userKey = cleanUserId ? userDayBucketKey(cleanUserId, day) : null;

  if (!hasDatabaseUrl()) {
    return consumeInMemory({
      day,
      retryAfterSec,
      globalKey,
      userKey,
      globalCap,
      userCap,
      cost,
    });
  }

  try {
    await ensureSchema();
    const pool = getPool();
    const client = await pool.connect();
    const keys = userKey ? [globalKey, userKey].sort() : [globalKey];

    try {
      await client.query('BEGIN');

      for (const key of keys) {
        await client.query(
          `INSERT INTO ai_daily_usage (bucket_key, count, updated_at)
           VALUES ($1, 0, NOW())
           ON CONFLICT (bucket_key) DO NOTHING`,
          [key]
        );
      }

      const res = await client.query<{ bucket_key: string; count: number }>(
        `SELECT bucket_key, count
         FROM ai_daily_usage
         WHERE bucket_key = ANY($1::text[])
         ORDER BY bucket_key
         FOR UPDATE`,
        [keys]
      );

      let globalUsed = 0;
      let userUsed = 0;
      for (const row of res.rows) {
        const count = Math.max(0, Number(row.count) || 0);
        if (row.bucket_key === globalKey) globalUsed = count;
        if (userKey && row.bucket_key === userKey) userUsed = count;
      }

      if (globalUsed + cost > globalCap) {
        await client.query('ROLLBACK');
        return {
          allowed: false,
          reason: 'global_daily_budget_exhausted',
          retryAfterSec,
          day,
          globalUsed,
          globalCap,
          ...(userKey ? { userUsed, userCap } : {}),
        };
      }

      if (userKey && userUsed + cost > userCap) {
        await client.query('ROLLBACK');
        return {
          allowed: false,
          reason: 'user_daily_budget_exhausted',
          retryAfterSec,
          day,
          globalUsed,
          globalCap,
          userUsed,
          userCap,
        };
      }

      await client.query(
        `UPDATE ai_daily_usage
         SET count = count + $2,
             updated_at = NOW()
         WHERE bucket_key = ANY($1::text[])`,
        [keys, cost]
      );

      await client.query('COMMIT');

      return {
        allowed: true,
        retryAfterSec: 0,
        day,
        globalUsed: globalUsed + cost,
        globalCap,
        ...(userKey ? { userUsed: userUsed + cost, userCap } : {}),
      };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    console.warn('[lib/aiBudget] Postgres budget check failed, falling back to in-memory:', err);
    return consumeInMemory({
      day,
      retryAfterSec,
      globalKey,
      userKey,
      globalCap,
      userCap,
      cost,
    });
  }
}

export function resetAiDailyBudgetMemoryForTests(): void {
  globalThis.__scrollyAiDailyBudgetStore = new Map<string, number>();
}
