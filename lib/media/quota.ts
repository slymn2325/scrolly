import { ensureSchema, getPool, hasDatabaseUrl } from '@/lib/dbCore';
import { sleep } from '@/lib/media/filters';
import type { MediaProviderId } from '@/lib/mediaProvider';

export type MediaProviderName = Extract<MediaProviderId, 'giphy' | 'pexels' | 'pixabay' | 'nasa'>;

export interface ProviderStateEntry {
  windowStartIso: string;
  requestsInWindow: number;
  cooldownUntilIso: string | null;
  lastRequestAtMs: number;
  lastStatus: number | null;
  lastError: string | null;
  consecutiveAuthErrors?: number;
}

export type ProviderStateMap = Partial<Record<MediaProviderName, ProviderStateEntry>>;

export interface HourlyGifQuotaStatus {
  limit: number;
  windowMs: number;
  used: number;
  remaining: number;
  exhausted: boolean;
  resetsAt: string | null;
}

export const PROVIDER_ORDER: readonly MediaProviderName[] = ['giphy', 'pexels', 'pixabay', 'nasa'];

/**
 * Shared safety ceiling strictly under 100 req/hr GIF API tier limits
 * (tracked persistently in Postgres `scheduler_state` with 10-req/hr safety headroom).
 */
export const GIF_HOURLY_QUOTA_LIMIT = 90;
export const GIF_QUOTA_WINDOW_MS = 60 * 60 * 1000;

export const PROVIDER_HOURLY_LIMITS: Record<MediaProviderName, number> = {
  giphy: GIF_HOURLY_QUOTA_LIMIT,
  pexels: 150,
  pixabay: 90,
  nasa: 200,
};

const HOUR_MS = GIF_QUOTA_WINDOW_MS;
const RATE_LIMIT_COOLDOWN_MS = 20 * 60 * 1000;
const AUTH_ERROR_COOLDOWN_MS = 45 * 60 * 1000;
const AUTH_CIRCUIT_BREAKER_THRESHOLD = 3;

declare global {
  var __scrollyMediaProviderState: ProviderStateMap | undefined;
}

function getMemoryProviderState(): ProviderStateMap {
  if (!globalThis.__scrollyMediaProviderState) {
    globalThis.__scrollyMediaProviderState = {};
  }
  return globalThis.__scrollyMediaProviderState;
}

export function resetMediaQuotaStateForTests(): void {
  globalThis.__scrollyMediaProviderState = {};
}

function createFreshProviderEntry(nowMs = Date.now()): ProviderStateEntry {
  return {
    windowStartIso: new Date(nowMs).toISOString(),
    requestsInWindow: 0,
    cooldownUntilIso: null,
    lastRequestAtMs: 0,
    lastStatus: null,
    lastError: null,
    consecutiveAuthErrors: 0,
  };
}

export function normalizeProviderEntry(raw: unknown, nowMs = Date.now()): ProviderStateEntry {
  if (!raw || typeof raw !== 'object') return createFreshProviderEntry(nowMs);
  const obj = raw as Partial<ProviderStateEntry>;
  const windowStartMs = obj.windowStartIso ? Date.parse(obj.windowStartIso) : NaN;
  const windowExpired = !Number.isFinite(windowStartMs) || nowMs - windowStartMs >= HOUR_MS;
  const cooldownMs = obj.cooldownUntilIso ? Date.parse(obj.cooldownUntilIso) : NaN;
  const cooldownActive = Number.isFinite(cooldownMs) && cooldownMs > nowMs;

  return {
    windowStartIso: windowExpired
      ? new Date(nowMs).toISOString()
      : new Date(windowStartMs).toISOString(),
    requestsInWindow: windowExpired
      ? 0
      : Math.max(0, Math.floor(Number(obj.requestsInWindow ?? 0))),
    cooldownUntilIso: cooldownActive ? new Date(cooldownMs).toISOString() : null,
    lastRequestAtMs: Math.max(0, Number(obj.lastRequestAtMs ?? 0)),
    lastStatus: typeof obj.lastStatus === 'number' ? obj.lastStatus : null,
    lastError: typeof obj.lastError === 'string' ? obj.lastError : null,
    consecutiveAuthErrors: cooldownActive
      ? Math.max(0, Math.floor(Number(obj.consecutiveAuthErrors ?? 0)))
      : windowExpired
        ? 0
        : Math.max(0, Math.floor(Number(obj.consecutiveAuthErrors ?? 0))),
  };
}

function getNormalizedMemoryEntry(
  provider: MediaProviderName,
  nowMs = Date.now()
): ProviderStateEntry {
  const mem = getMemoryProviderState();
  const normalized = normalizeProviderEntry(mem[provider], nowMs);
  mem[provider] = normalized;
  return normalized;
}

function mergeProviderEntries(
  dbEntry: ProviderStateEntry,
  memEntry: ProviderStateEntry
): ProviderStateEntry {
  const dbStart = Date.parse(dbEntry.windowStartIso);
  const memStart = Date.parse(memEntry.windowStartIso);
  const dbCooldown = dbEntry.cooldownUntilIso ? Date.parse(dbEntry.cooldownUntilIso) : 0;
  const memCooldown = memEntry.cooldownUntilIso ? Date.parse(memEntry.cooldownUntilIso) : 0;
  const maxCooldown = Math.max(
    Number.isFinite(dbCooldown) ? dbCooldown : 0,
    Number.isFinite(memCooldown) ? memCooldown : 0
  );

  return {
    windowStartIso: dbStart >= memStart ? dbEntry.windowStartIso : memEntry.windowStartIso,
    requestsInWindow: Math.max(dbEntry.requestsInWindow, memEntry.requestsInWindow),
    cooldownUntilIso: maxCooldown > 0 ? new Date(maxCooldown).toISOString() : null,
    lastRequestAtMs: Math.max(dbEntry.lastRequestAtMs, memEntry.lastRequestAtMs),
    lastStatus: dbEntry.lastStatus ?? memEntry.lastStatus,
    lastError: dbEntry.lastError ?? memEntry.lastError,
    consecutiveAuthErrors: Math.max(
      dbEntry.consecutiveAuthErrors ?? 0,
      memEntry.consecutiveAuthErrors ?? 0
    ),
  };
}

function entryToHourlyGifQuotaStatus(
  entry: ProviderStateEntry,
  nowMs = Date.now()
): HourlyGifQuotaStatus {
  const normalized = normalizeProviderEntry(entry, nowMs);
  const cooldownMs = normalized.cooldownUntilIso ? Date.parse(normalized.cooldownUntilIso) : NaN;
  const cooldownActive = Number.isFinite(cooldownMs) && cooldownMs > nowMs;
  const used = Math.min(GIF_HOURLY_QUOTA_LIMIT, Math.max(0, normalized.requestsInWindow));
  const remaining = cooldownActive ? 0 : Math.max(0, GIF_HOURLY_QUOTA_LIMIT - used);
  const windowStartMs = Date.parse(normalized.windowStartIso);
  const resetsAt = cooldownActive
    ? normalized.cooldownUntilIso
    : used > 0 && Number.isFinite(windowStartMs)
      ? new Date(windowStartMs + GIF_QUOTA_WINDOW_MS).toISOString()
      : null;

  return {
    limit: GIF_HOURLY_QUOTA_LIMIT,
    windowMs: GIF_QUOTA_WINDOW_MS,
    used,
    remaining,
    exhausted: remaining <= 0,
    resetsAt,
  };
}

export function isProviderCircuitOpen(provider: MediaProviderName, nowMs = Date.now()): boolean {
  const entry = getNormalizedMemoryEntry(provider, nowMs);
  if (entry.cooldownUntilIso) {
    const cooldownMs = Date.parse(entry.cooldownUntilIso);
    if (Number.isFinite(cooldownMs) && cooldownMs > nowMs) {
      return true;
    }
  }
  return (entry.consecutiveAuthErrors ?? 0) >= AUTH_CIRCUIT_BREAKER_THRESHOLD;
}

export async function loadProviderStateMap(): Promise<ProviderStateMap> {
  const mem = getMemoryProviderState();
  const nowMs = Date.now();
  const merged: ProviderStateMap = {};

  for (const p of PROVIDER_ORDER) {
    merged[p] = normalizeProviderEntry(mem[p], nowMs);
  }

  if (!hasDatabaseUrl()) {
    return merged;
  }

  try {
    await ensureSchema();
    const pool = getPool();
    const res = await pool.query<{
      provider_state: unknown;
      gif_hour_window_start: Date | string | null;
      gif_requests_in_window: number | null;
      gif_window_expired: boolean | null;
    }>(
      `SELECT
         provider_state,
         gif_hour_window_start,
         gif_requests_in_window,
         (gif_hour_window_start IS NULL OR gif_hour_window_start <= NOW() - INTERVAL '1 hour') AS gif_window_expired
       FROM scheduler_state
       WHERE id = 1
       LIMIT 1`
    );
    const row = res.rows[0];
    const dbRaw = row?.provider_state;
    if (dbRaw && typeof dbRaw === 'object' && !Array.isArray(dbRaw)) {
      const dbObj = dbRaw as Record<string, unknown>;
      for (const p of PROVIDER_ORDER) {
        if (dbObj[p]) {
          const dbEntry = normalizeProviderEntry(dbObj[p], nowMs);
          merged[p] = mergeProviderEntries(dbEntry, merged[p]!);
          mem[p] = merged[p];
        }
      }
    }

    // Reconcile legacy/mirrored Giphy columns into provider_state.giphy
    if (row && !row.gif_window_expired && row.gif_hour_window_start) {
      const legacyEntry = normalizeProviderEntry(
        {
          windowStartIso: new Date(row.gif_hour_window_start).toISOString(),
          requestsInWindow: Number(row.gif_requests_in_window ?? 0),
        },
        nowMs
      );
      merged.giphy = mergeProviderEntries(legacyEntry, merged.giphy!);
      mem.giphy = merged.giphy;
    }
  } catch (err) {
    console.warn('[media/quota] Failed reading scheduler_state.provider_state:', err);
  }

  return merged;
}

export async function persistProviderStateEntry(
  provider: MediaProviderName,
  entry: ProviderStateEntry
): Promise<void> {
  getMemoryProviderState()[provider] = entry;
  if (!hasDatabaseUrl()) return;

  try {
    await ensureSchema();
    const pool = getPool();
    if (provider === 'giphy') {
      await pool.query(
        `UPDATE scheduler_state
         SET provider_state = COALESCE(provider_state, '{}'::jsonb) || jsonb_build_object($1::text, $2::jsonb),
             gif_hour_window_start = $3::timestamptz,
             gif_requests_in_window = $4::int,
             updated_at = NOW()
         WHERE id = 1`,
        [
          provider,
          JSON.stringify(entry),
          entry.windowStartIso,
          Math.min(GIF_HOURLY_QUOTA_LIMIT, Math.max(0, Math.floor(entry.requestsInWindow))),
        ]
      );
    } else {
      await pool.query(
        `UPDATE scheduler_state
         SET provider_state = COALESCE(provider_state, '{}'::jsonb) || jsonb_build_object($1::text, $2::jsonb),
             updated_at = NOW()
         WHERE id = 1`,
        [provider, JSON.stringify(entry)]
      );
    }
  } catch (err) {
    console.warn(`[media/quota] Failed persisting provider_state for ${provider}:`, err);
  }
}

export async function persistProviderStateBatch(
  entries: Partial<Record<MediaProviderName, ProviderStateEntry>>
): Promise<void> {
  const providers = Object.keys(entries) as MediaProviderName[];
  if (providers.length === 0) return;

  const mem = getMemoryProviderState();
  for (const provider of providers) {
    const entry = entries[provider];
    if (entry) {
      mem[provider] = entry;
    }
  }

  if (!hasDatabaseUrl()) return;

  try {
    await ensureSchema();
    const pool = getPool();
    if (entries.giphy) {
      await pool.query(
        `UPDATE scheduler_state
         SET provider_state = COALESCE(provider_state, '{}'::jsonb) || $1::jsonb,
             gif_hour_window_start = $2::timestamptz,
             gif_requests_in_window = $3::int,
             updated_at = NOW()
         WHERE id = 1`,
        [
          JSON.stringify(entries),
          entries.giphy.windowStartIso,
          Math.min(
            GIF_HOURLY_QUOTA_LIMIT,
            Math.max(0, Math.floor(entries.giphy.requestsInWindow))
          ),
        ]
      );
    } else {
      await pool.query(
        `UPDATE scheduler_state
         SET provider_state = COALESCE(provider_state, '{}'::jsonb) || $1::jsonb,
             updated_at = NOW()
         WHERE id = 1`,
        [JSON.stringify(entries)]
      );
    }
  } catch (err) {
    console.warn('[media/quota] Failed batch persisting provider_state:', err);
  }
}

export async function reserveProviderSlot(
  provider: MediaProviderName,
  stateMap: ProviderStateMap,
  throttleMs: number,
  dirtyProviders?: Set<MediaProviderName>
): Promise<{ ok: boolean; entry: ProviderStateEntry; skipReason?: string }> {
  const nowMs = Date.now();
  const limit = PROVIDER_HOURLY_LIMITS[provider];
  const mapEntry = stateMap[provider] ? normalizeProviderEntry(stateMap[provider], nowMs) : null;
  const memEntry = getNormalizedMemoryEntry(provider, nowMs);
  const entry = mapEntry ? mergeProviderEntries(memEntry, mapEntry) : memEntry;

  if (entry.cooldownUntilIso) {
    const cooldownMs = Date.parse(entry.cooldownUntilIso);
    if (Number.isFinite(cooldownMs) && cooldownMs > nowMs) {
      stateMap[provider] = entry;
      return { ok: false, entry, skipReason: 'cooldown_active' };
    }
    entry.cooldownUntilIso = null;
  }

  if (entry.requestsInWindow >= limit) {
    entry.cooldownUntilIso = new Date(Date.parse(entry.windowStartIso) + HOUR_MS).toISOString();
    stateMap[provider] = entry;
    await persistProviderStateEntry(provider, entry);
    dirtyProviders?.delete(provider);
    return { ok: false, entry, skipReason: 'hourly_limit_reached' };
  }

  const safeThrottle = Math.min(1000, Math.max(500, throttleMs));
  const elapsed = nowMs - entry.lastRequestAtMs;
  if (entry.lastRequestAtMs > 0 && elapsed >= 0 && elapsed < safeThrottle) {
    await sleep(safeThrottle - elapsed);
  }

  entry.requestsInWindow += 1;
  entry.lastRequestAtMs = Date.now();
  stateMap[provider] = entry;
  getMemoryProviderState()[provider] = entry;
  if (dirtyProviders) {
    dirtyProviders.add(provider);
  } else {
    await persistProviderStateEntry(provider, entry);
  }
  return { ok: true, entry };
}

export async function recordProviderOutcome(
  provider: MediaProviderName,
  stateMap: ProviderStateMap | null,
  outcome: { status: number; rateLimited?: boolean; authError?: boolean; error?: string | null },
  dirtyProviders?: Set<MediaProviderName>
): Promise<void> {
  const nowMs = Date.now();
  const mapEntry = stateMap?.[provider] ? normalizeProviderEntry(stateMap[provider], nowMs) : null;
  const memEntry = getNormalizedMemoryEntry(provider, nowMs);
  const entry = mapEntry ? mergeProviderEntries(memEntry, mapEntry) : memEntry;
  entry.lastStatus = outcome.status;
  entry.lastError = outcome.error || null;

  let shouldFlushImmediately = false;
  if (outcome.rateLimited || outcome.status === 429) {
    entry.cooldownUntilIso = new Date(nowMs + RATE_LIMIT_COOLDOWN_MS).toISOString();
    entry.requestsInWindow = PROVIDER_HOURLY_LIMITS[provider];
    entry.consecutiveAuthErrors = (entry.consecutiveAuthErrors ?? 0) + 1;
    shouldFlushImmediately = true;
  } else if (outcome.authError || outcome.status === 401 || outcome.status === 403) {
    entry.cooldownUntilIso = new Date(nowMs + AUTH_ERROR_COOLDOWN_MS).toISOString();
    entry.consecutiveAuthErrors = (entry.consecutiveAuthErrors ?? 0) + 1;
    shouldFlushImmediately = true;
  } else if (outcome.status >= 200 && outcome.status < 300) {
    entry.consecutiveAuthErrors = 0;
  }

  if (stateMap) {
    stateMap[provider] = entry;
  }
  getMemoryProviderState()[provider] = entry;

  if (shouldFlushImmediately || !dirtyProviders) {
    await persistProviderStateEntry(provider, entry);
    dirtyProviders?.delete(provider);
  } else {
    dirtyProviders.add(provider);
  }
}

/**
 * Synchronous in-memory hourly Giphy quota status (used when `DATABASE_URL` is absent
 * and in unit tests). Authoritative production tracking lives in Postgres `scheduler_state`.
 */
export function getHourlyGifQuotaStatus(now = Date.now()): HourlyGifQuotaStatus {
  const entry = getNormalizedMemoryEntry('giphy', now);
  return entryToHourlyGifQuotaStatus(entry, now);
}

export function canConsumeGifQuota(count = 1, now = Date.now()): boolean {
  const safeCount = Math.max(1, Math.floor(count));
  const entry = getNormalizedMemoryEntry('giphy', now);
  const status = entryToHourlyGifQuotaStatus(entry, now);
  if (status.exhausted) return false;
  return entry.requestsInWindow + safeCount <= GIF_HOURLY_QUOTA_LIMIT;
}

export function consumeGifQuota(count = 1, now = Date.now()): boolean {
  const safeCount = Math.max(1, Math.floor(count));
  const entry = getNormalizedMemoryEntry('giphy', now);
  const status = entryToHourlyGifQuotaStatus(entry, now);
  if (status.exhausted || entry.requestsInWindow + safeCount > GIF_HOURLY_QUOTA_LIMIT) {
    return false;
  }
  if (entry.requestsInWindow === 0) {
    entry.windowStartIso = new Date(now).toISOString();
  }
  entry.requestsInWindow += safeCount;
  entry.lastRequestAtMs = now;
  getMemoryProviderState().giphy = entry;
  return true;
}

/**
 * Reads the authoritative hourly GIF quota from Postgres `scheduler_state` (automatically
 * resetting stale windows older than 1 hour), or falls back to in-memory tracking offline.
 */
export async function getHourlyGifQuotaStatusServer(): Promise<HourlyGifQuotaStatus> {
  const nowMs = Date.now();
  if (!hasDatabaseUrl()) {
    return getHourlyGifQuotaStatus(nowMs);
  }
  try {
    const stateMap = await loadProviderStateMap();
    const entry = stateMap.giphy ?? createFreshProviderEntry(nowMs);
    return entryToHourlyGifQuotaStatus(entry, nowMs);
  } catch (err) {
    console.warn('[media/quota] Postgres quota read fell back to memory:', err);
    return getHourlyGifQuotaStatus(nowMs);
  }
}

/**
 * Atomically resets an expired 1-hour window (if needed) and increments
 * `scheduler_state.gif_requests_in_window` + `provider_state.giphy` BEFORE any outbound GIF API call.
 * Returns `false` cleanly once the 90/hr cap or active cooldown is reached.
 */
export async function consumeHourlyGifQuotaServer(): Promise<boolean> {
  const nowMs = Date.now();
  if (!hasDatabaseUrl()) {
    return consumeGifQuota(1, nowMs);
  }

  const memEntry = getNormalizedMemoryEntry('giphy', nowMs);
  if (memEntry.cooldownUntilIso && Date.parse(memEntry.cooldownUntilIso) > nowMs) {
    return false;
  }

  try {
    await ensureSchema();
    const pool = getPool();
    const res = await pool.query<{
      gif_hour_window_start: Date | string;
      gif_requests_in_window: number;
      provider_state: unknown;
    }>(
      `UPDATE scheduler_state
       SET
         gif_hour_window_start = CASE
           WHEN gif_hour_window_start IS NULL
             OR gif_hour_window_start <= NOW() - INTERVAL '1 hour'
           THEN NOW()
           ELSE gif_hour_window_start
         END,
         gif_requests_in_window = CASE
           WHEN gif_hour_window_start IS NULL
             OR gif_hour_window_start <= NOW() - INTERVAL '1 hour'
           THEN 1
           ELSE gif_requests_in_window + 1
         END,
         updated_at = NOW()
       WHERE id = 1
         AND (
           gif_hour_window_start IS NULL
           OR gif_hour_window_start <= NOW() - INTERVAL '1 hour'
           OR gif_requests_in_window < $1
         )
       RETURNING gif_hour_window_start, gif_requests_in_window, provider_state`,
      [GIF_HOURLY_QUOTA_LIMIT]
    );

    if ((res.rowCount ?? 0) === 0) {
      return false;
    }

    const row = res.rows[0];
    const windowStartIso = row?.gif_hour_window_start
      ? new Date(row.gif_hour_window_start).toISOString()
      : new Date(nowMs).toISOString();
    const requestsInWindow = Math.max(1, Number(row?.gif_requests_in_window ?? 1));
    const existingGiphy =
      row?.provider_state &&
      typeof row.provider_state === 'object' &&
      !Array.isArray(row.provider_state)
        ? normalizeProviderEntry((row.provider_state as Record<string, unknown>).giphy, nowMs)
        : memEntry;

    const updatedEntry: ProviderStateEntry = {
      ...existingGiphy,
      windowStartIso,
      requestsInWindow: Math.max(requestsInWindow, existingGiphy.requestsInWindow),
      lastRequestAtMs: nowMs,
    };
    getMemoryProviderState().giphy = updatedEntry;

    await pool.query(
      `UPDATE scheduler_state
       SET provider_state = COALESCE(provider_state, '{}'::jsonb) || jsonb_build_object('giphy', $1::jsonb),
           updated_at = NOW()
       WHERE id = 1`,
      [JSON.stringify(updatedEntry)]
    );

    return true;
  } catch (err) {
    console.warn('[media/quota] Postgres quota increment failed, falling back cleanly:', err);
    return consumeGifQuota(1, nowMs);
  }
}

/**
 * Locks remaining quota for the active 1-hour window whenever an upstream GIF provider
 * returns HTTP 429 so neither queue workers nor `/api/gif` keep retrying until reset.
 */
export async function markGifHourlyQuotaExhaustedServer(): Promise<void> {
  const nowMs = Date.now();
  const entry = getNormalizedMemoryEntry('giphy', nowMs);
  entry.requestsInWindow = GIF_HOURLY_QUOTA_LIMIT;
  entry.cooldownUntilIso = new Date(nowMs + RATE_LIMIT_COOLDOWN_MS).toISOString();
  entry.lastStatus = 429;
  entry.lastError = 'rate_limited';
  entry.consecutiveAuthErrors = (entry.consecutiveAuthErrors ?? 0) + 1;

  await persistProviderStateEntry('giphy', entry);
}
