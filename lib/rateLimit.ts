import { createHash, timingSafeEqual } from 'node:crypto';
import Redis, { type RedisOptions } from 'ioredis';

interface Bucket {
  count: number;
  resetAt: number;
}

export type RateLimitFailurePolicy = 'fallback-memory' | 'strict-local' | 'fail-closed';

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSec: number;
}

export interface RateLimitOptions {
  /**
   * Policy when Redis is unavailable or errors (in production, or whenever REDIS_URL is configured).
   * - 'fallback-memory': fall back to bounded in-memory Map with maxRequests (default).
   * - 'strict-local': fall back to bounded in-memory Map with a reduced local cap.
   * - 'fail-closed': reject the request with retryAfterSec so paid quotas stay protected.
   */
  onRedisError?: RateLimitFailurePolicy;
  /** Optional Redis client override (primarily for multi-dyno integration tests). */
  client?: Redis | null;
}

export interface XpBudgetOptions {
  /** Optional Redis client override (primarily for multi-dyno integration tests). */
  client?: Redis | null;
}

const MAX_STORE_ENTRIES = 20_000;
const PURGE_THRESHOLD = 5_000;
const XP_BUDGET_10M_CAP = 600;
const XP_BUDGET_10M_WINDOW_MS = 10 * 60_000;
const XP_BUDGET_24H_CAP = 2_500;
const XP_BUDGET_24H_WINDOW_MS = 24 * 60 * 60_000;

const REDIS_CONNECT_TIMEOUT_MS = 1_500;
const REDIS_COMMAND_TIMEOUT_MS = 750;
const REDIS_ERROR_LOG_INTERVAL_MS = 30_000;

const REDIS_RATE_LIMIT_LUA = `
local maxReq = tonumber(ARGV[1])
local windowMs = tonumber(ARGV[2])
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
if current >= maxReq then
  local pttl = redis.call('PTTL', KEYS[1])
  if pttl < 0 then
    redis.call('PEXPIRE', KEYS[1], windowMs)
    pttl = windowMs
  end
  return { 0, pttl }
end
local nextVal = redis.call('INCR', KEYS[1])
if nextVal == 1 or redis.call('PTTL', KEYS[1]) < 0 then
  redis.call('PEXPIRE', KEYS[1], windowMs)
end
return { 1, 0 }
`;

const REDIS_XP_BUDGET_LUA = `
local requested = tonumber(ARGV[1])
local cap10m = tonumber(ARGV[2])
local win10m = tonumber(ARGV[3])
local cap24h = tonumber(ARGV[4])
local win24h = tonumber(ARGV[5])

if requested <= 0 then
  return 0
end

local used10m = tonumber(redis.call('GET', KEYS[1]) or '0')
local used24h = tonumber(redis.call('GET', KEYS[2]) or '0')

local rem10m = math.max(0, cap10m - used10m)
local rem24h = math.max(0, cap24h - used24h)
local granted = math.min(requested, rem10m, rem24h)

if granted > 0 then
  local next10m = redis.call('INCRBY', KEYS[1], granted)
  if next10m == granted or redis.call('PTTL', KEYS[1]) < 0 then
    redis.call('PEXPIRE', KEYS[1], win10m)
  end
  local next24h = redis.call('INCRBY', KEYS[2], granted)
  if next24h == granted or redis.call('PTTL', KEYS[2]) < 0 then
    redis.call('PEXPIRE', KEYS[2], win24h)
  end
end

return granted
`;

declare global {
  var __scrollyRateLimitStore: Map<string, Bucket> | undefined;
  var __scrollyXpBudgetStore: Map<string, Bucket> | undefined;
  var __scrollyRedisClient: Redis | undefined;
  var __scrollyRedisUrl: string | undefined;
  var __scrollyRedisLastErrorLogAt: number | undefined;
}

function getRateLimitStore(): Map<string, Bucket> {
  if (!globalThis.__scrollyRateLimitStore) {
    globalThis.__scrollyRateLimitStore = new Map<string, Bucket>();
  }
  return globalThis.__scrollyRateLimitStore;
}

function getXpBudgetStore(): Map<string, Bucket> {
  if (!globalThis.__scrollyXpBudgetStore) {
    globalThis.__scrollyXpBudgetStore = new Map<string, Bucket>();
  }
  return globalThis.__scrollyXpBudgetStore;
}

function logRedisWarningThrottled(message: string, err?: unknown): void {
  const now = Date.now();
  const lastLog = globalThis.__scrollyRedisLastErrorLogAt ?? 0;
  if (now - lastLog < REDIS_ERROR_LOG_INTERVAL_MS) return;
  globalThis.__scrollyRedisLastErrorLogAt = now;
  if (err instanceof Error) {
    console.warn(`[lib/rateLimit] ${message}: ${err.message}`);
  } else if (err !== undefined) {
    console.warn(`[lib/rateLimit] ${message}:`, err);
  } else {
    console.warn(`[lib/rateLimit] ${message}`);
  }
}

function getConfiguredRedisUrl(): string {
  return (process.env.REDIS_URL || process.env.REDIS_TLS_URL || '').trim();
}

export function createRateLimitRedisClient(
  redisUrl: string,
  overrides?: Partial<RedisOptions>
): Redis {
  const isTls = redisUrl.toLowerCase().startsWith('rediss://');
  const tlsOptions = isTls
    ? process.env.REDIS_CA_CERT
      ? { rejectUnauthorized: true, ca: process.env.REDIS_CA_CERT }
      : { rejectUnauthorized: false }
    : undefined;

  const client = new Redis(redisUrl, {
    lazyConnect: true,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 0,
    connectTimeout: REDIS_CONNECT_TIMEOUT_MS,
    commandTimeout: REDIS_COMMAND_TIMEOUT_MS,
    retryStrategy(times) {
      return Math.min(times * 250, 5_000);
    },
    ...(tlsOptions ? { tls: tlsOptions } : {}),
    ...overrides,
  });

  client.on('error', (err) => {
    logRedisWarningThrottled('Redis client error', err);
  });

  return client;
}

function getSharedRedisClient(): Redis | null {
  const url = getConfiguredRedisUrl();
  if (!url) return null;

  if (globalThis.__scrollyRedisClient && globalThis.__scrollyRedisUrl === url) {
    return globalThis.__scrollyRedisClient;
  }

  if (globalThis.__scrollyRedisClient) {
    try {
      globalThis.__scrollyRedisClient.disconnect();
    } catch {
      // ignore disconnect errors during URL rotation
    }
  }

  const client = createRateLimitRedisClient(url);
  globalThis.__scrollyRedisClient = client;
  globalThis.__scrollyRedisUrl = url;
  return client;
}

const pendingConnects = new WeakMap<Redis, Promise<boolean>>();

async function ensureRedisReady(client: Redis): Promise<boolean> {
  if (client.status === 'ready') return true;

  const existing = pendingConnects.get(client);
  if (existing) {
    return existing;
  }

  if (client.status === 'wait') {
    const connectPromise = client
      .connect()
      .then(() => (client.status as string) === 'ready')
      .catch((err) => {
        logRedisWarningThrottled('Redis initial connect failed', err);
        return false;
      })
      .finally(() => {
        pendingConnects.delete(client);
      });
    pendingConnects.set(client, connectPromise);
    return connectPromise;
  }

  return false;
}

function hashIdentifier(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 32);
}

function buildRateLimitRedisKey(rawKey: string): string {
  const rawPrefix = rawKey.split(':')[0] || 'default';
  const safePrefix = rawPrefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'default';
  return `scrolly:rl:${safePrefix}:${hashIdentifier(rawKey)}`;
}

function buildXpBudgetRedisKeys(cleanId: string): [string, string] {
  const hashedId = hashIdentifier(cleanId);
  return [`scrolly:xp_10m:${hashedId}`, `scrolly:xp_24h:${hashedId}`];
}

function normalizeIp(raw: string): string {
  let cleaned = raw.trim().slice(0, 128);
  if (cleaned.startsWith('[') && cleaned.endsWith(']')) {
    cleaned = cleaned.slice(1, -1);
  }
  if (cleaned.toLowerCase().startsWith('::ffff:')) {
    cleaned = cleaned.slice(7);
  }
  return cleaned;
}

function isIPv4(candidate: string): boolean {
  const parts = candidate.split('.');
  if (parts.length !== 4) return false;
  return parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}

function isIPv6(candidate: string): boolean {
  if (!candidate.includes(':') || candidate.length > 45) return false;
  const doubleColons = candidate.match(/::/g);
  if (doubleColons && doubleColons.length > 1) return false;
  return /^[0-9a-f:]+(?:\.\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})?$/i.test(candidate);
}

export function isValidIpAddress(raw: string): boolean {
  const cleaned = normalizeIp(raw);
  if (!cleaned || cleaned.length > 45 || /\s/.test(cleaned)) return false;
  return isIPv4(cleaned) || isIPv6(cleaned);
}

function ipv4ToBigInt(ip: string): bigint | null {
  if (!isIPv4(ip)) return null;
  const parts = ip.split('.').map(Number);
  return (
    (BigInt(parts[0]) << BigInt(24)) |
    (BigInt(parts[1]) << BigInt(16)) |
    (BigInt(parts[2]) << BigInt(8)) |
    BigInt(parts[3])
  );
}

function ipv6ToBigInt(ip: string): bigint | null {
  if (!isIPv6(ip)) return null;

  let working = ip.toLowerCase();
  const lastColon = working.lastIndexOf(':');
  if (lastColon !== -1 && working.includes('.')) {
    const ipv4Tail = working.slice(lastColon + 1);
    const v4 = ipv4ToBigInt(ipv4Tail);
    if (v4 === null) return null;
    const mask16 = BigInt(0xffff);
    const hi = ((v4 >> BigInt(16)) & mask16).toString(16);
    const lo = (v4 & mask16).toString(16);
    working = `${working.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const sides = working.split('::');
  if (sides.length > 2) return null;

  const left = sides[0] ? sides[0].split(':').filter((p) => p.length > 0) : [];
  const right = sides.length === 2 && sides[1] ? sides[1].split(':').filter((p) => p.length > 0) : [];

  let groups: string[];
  if (sides.length === 2) {
    const missing = 8 - (left.length + right.length);
    if (missing < 0) return null;
    groups = [...left, ...Array<string>(missing).fill('0'), ...right];
  } else {
    if (left.length !== 8) return null;
    groups = left;
  }

  let result = BigInt(0);
  const shift16 = BigInt(16);
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    result = (result << shift16) | BigInt(parseInt(group, 16));
  }
  return result;
}

export function isIpInCidr(ip: string, cidr: string): boolean {
  const cleanIp = normalizeIp(ip);
  const trimmedCidr = cidr.trim();
  if (!cleanIp || !trimmedCidr) return false;

  const slashIdx = trimmedCidr.indexOf('/');
  const rawBase = slashIdx === -1 ? trimmedCidr : trimmedCidr.slice(0, slashIdx);
  const rawPrefix = slashIdx === -1 ? null : trimmedCidr.slice(slashIdx + 1).trim();
  const baseIp = normalizeIp(rawBase);

  if (isIPv4(cleanIp) && isIPv4(baseIp)) {
    const prefix = rawPrefix === null ? 32 : Number(rawPrefix);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
    const ipVal = ipv4ToBigInt(cleanIp);
    const baseVal = ipv4ToBigInt(baseIp);
    if (ipVal === null || baseVal === null) return false;
    if (prefix === 0) return true;
    const shift = BigInt(32 - prefix);
    return (ipVal >> shift) === (baseVal >> shift);
  }

  if (isIPv6(cleanIp) && isIPv6(baseIp)) {
    const prefix = rawPrefix === null ? 128 : Number(rawPrefix);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 128) return false;
    const ipVal = ipv6ToBigInt(cleanIp);
    const baseVal = ipv6ToBigInt(baseIp);
    if (ipVal === null || baseVal === null) return false;
    if (prefix === 0) return true;
    const shift = BigInt(128 - prefix);
    return (ipVal >> shift) === (baseVal >> shift);
  }

  return false;
}

function hasValidCfOriginSecret(request: Request): boolean {
  const expectedSecret = (process.env.CF_ORIGIN_SECRET || '').trim();
  if (!expectedSecret) return false;

  const headerName = (process.env.CF_ORIGIN_SECRET_HEADER || 'x-cf-origin-secret')
    .trim()
    .toLowerCase();
  if (!headerName) return false;

  const providedSecret = (request.headers.get(headerName) || '').trim();
  if (!providedSecret) return false;

  const expectedDigest = createHash('sha256').update(expectedSecret).digest();
  const providedDigest = createHash('sha256').update(providedSecret).digest();
  return timingSafeEqual(expectedDigest, providedDigest);
}

function isTrustedProxyHop(proxyIp: string | null): boolean {
  if (!proxyIp) return false;
  const rawCidrs = (process.env.TRUSTED_PROXY_CIDRS || '').trim();
  if (!rawCidrs) return false;

  const cidrs = rawCidrs
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  return cidrs.some((cidr) => isIpInCidr(proxyIp, cidr));
}

export function extractClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  let rightmostXff: string | null = null;
  if (forwarded) {
    const validIps = forwarded
      .split(',')
      .map((entry) => normalizeIp(entry))
      .filter((entry) => isValidIpAddress(entry));
    if (validIps.length > 0) {
      // Rightmost IP is appended by the trusted reverse proxy (e.g., Heroku Router).
      rightmostXff = validIps[validIps.length - 1];
    }
  }

  if (process.env.TRUST_CF_CONNECTING_IP === 'true') {
    const cfIp = request.headers.get('cf-connecting-ip');
    if (cfIp) {
      const normalizedCf = normalizeIp(cfIp);
      if (
        isValidIpAddress(normalizedCf) &&
        (hasValidCfOriginSecret(request) || isTrustedProxyHop(rightmostXff))
      ) {
        return normalizedCf;
      }
    }
  }

  if (rightmostXff) {
    return rightmostXff;
  }

  return 'unknown';
}

function pruneAndCapStore(store: Map<string, Bucket>, now: number): void {
  if (store.size > PURGE_THRESHOLD) {
    for (const [k, v] of store) {
      if (now >= v.resetAt) store.delete(k);
    }
  }
  while (store.size >= MAX_STORE_ENTRIES) {
    const oldestKey = store.keys().next().value;
    if (!oldestKey) break;
    store.delete(oldestKey);
  }
}

function checkRateLimitInMemory(
  key: string,
  maxRequests: number,
  windowMs: number
): RateLimitResult {
  const store = getRateLimitStore();
  const now = Date.now();
  const existing = store.get(key);

  if (!existing || now >= existing.resetAt) {
    pruneAndCapStore(store, now);
    store.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (existing.count >= maxRequests) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  existing.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

function applyRateLimitFailurePolicy(
  key: string,
  maxRequests: number,
  windowMs: number,
  policy: RateLimitFailurePolicy
): RateLimitResult {
  if (policy === 'fail-closed') {
    return {
      allowed: false,
      retryAfterSec: Math.min(30, Math.max(5, Math.ceil(windowMs / 1000))),
    };
  }
  if (policy === 'strict-local') {
    const strictCap = Math.max(1, Math.min(maxRequests, Math.ceil(maxRequests / 4)));
    return checkRateLimitInMemory(key, strictCap, windowMs);
  }
  return checkRateLimitInMemory(key, maxRequests, windowMs);
}

export async function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
  options?: RateLimitOptions
): Promise<RateLimitResult> {
  const safeMax = Math.max(1, Math.floor(maxRequests));
  const safeWindowMs = Math.max(1, Math.floor(windowMs));
  const policy: RateLimitFailurePolicy = options?.onRedisError ?? 'fallback-memory';

  const client = options?.client !== undefined ? options.client : getSharedRedisClient();
  if (!client) {
    if (process.env.NODE_ENV === 'production') {
      logRedisWarningThrottled('REDIS_URL is not configured in production; applying fallback policy');
      return applyRateLimitFailurePolicy(key, safeMax, safeWindowMs, policy);
    }
    return checkRateLimitInMemory(key, safeMax, safeWindowMs);
  }

  try {
    const ready = await ensureRedisReady(client);
    if (!ready) {
      logRedisWarningThrottled(`Redis client unavailable (status=${client.status})`);
      return applyRateLimitFailurePolicy(key, safeMax, safeWindowMs, policy);
    }

    const redisKey = buildRateLimitRedisKey(key);
    const rawResult = (await client.eval(
      REDIS_RATE_LIMIT_LUA,
      1,
      redisKey,
      String(safeMax),
      String(safeWindowMs)
    )) as [number | string, number | string];

    const allowed = Number(rawResult?.[0]) === 1;
    const pttlMs = Number(rawResult?.[1] ?? 0);
    return {
      allowed,
      retryAfterSec: allowed ? 0 : Math.max(1, Math.ceil(pttlMs / 1000)),
    };
  } catch (err) {
    logRedisWarningThrottled('Redis checkRateLimit failed', err);
    return applyRateLimitFailurePolicy(key, safeMax, safeWindowMs, policy);
  }
}

function readOrInitBudgetBucket(
  store: Map<string, Bucket>,
  key: string,
  windowMs: number,
  now: number
): Bucket {
  const existing = store.get(key);
  if (!existing || now >= existing.resetAt) {
    pruneAndCapStore(store, now);
    const fresh: Bucket = { count: 0, resetAt: now + windowMs };
    store.set(key, fresh);
    return fresh;
  }
  return existing;
}

function consumeXpBudgetInMemory(cleanId: string, cleanRequest: number): number {
  const store = getXpBudgetStore();
  const now = Date.now();
  const bucket10m = readOrInitBudgetBucket(
    store,
    `xp_10m:${cleanId}`,
    XP_BUDGET_10M_WINDOW_MS,
    now
  );
  const bucket24h = readOrInitBudgetBucket(
    store,
    `xp_24h:${cleanId}`,
    XP_BUDGET_24H_WINDOW_MS,
    now
  );

  const rem10m = Math.max(0, XP_BUDGET_10M_CAP - bucket10m.count);
  const rem24h = Math.max(0, XP_BUDGET_24H_CAP - bucket24h.count);
  const granted = Math.min(cleanRequest, rem10m, rem24h);

  if (granted > 0) {
    bucket10m.count += granted;
    bucket24h.count += granted;
  }

  return granted;
}

export async function consumeXpBudget(
  deviceId: string,
  requestedXp: number,
  options?: XpBudgetOptions
): Promise<number> {
  const cleanRequest = Math.max(0, Math.floor(requestedXp));
  if (cleanRequest <= 0) return 0;

  const cleanId = deviceId.trim().slice(0, 128);
  if (!cleanId) return 0;

  const client = options?.client !== undefined ? options.client : getSharedRedisClient();
  if (!client) {
    return consumeXpBudgetInMemory(cleanId, cleanRequest);
  }

  try {
    const ready = await ensureRedisReady(client);
    if (!ready) {
      logRedisWarningThrottled(`Redis client unavailable for XP budget (status=${client.status})`);
      return consumeXpBudgetInMemory(cleanId, cleanRequest);
    }

    const [key10m, key24h] = buildXpBudgetRedisKeys(cleanId);
    const grantedRaw = await client.eval(
      REDIS_XP_BUDGET_LUA,
      2,
      key10m,
      key24h,
      String(cleanRequest),
      String(XP_BUDGET_10M_CAP),
      String(XP_BUDGET_10M_WINDOW_MS),
      String(XP_BUDGET_24H_CAP),
      String(XP_BUDGET_24H_WINDOW_MS)
    );
    const granted = Number(grantedRaw);
    return Number.isFinite(granted) && granted > 0 ? Math.min(cleanRequest, Math.floor(granted)) : 0;
  } catch (err) {
    logRedisWarningThrottled('Redis consumeXpBudget failed; falling back to local cap', err);
    return consumeXpBudgetInMemory(cleanId, cleanRequest);
  }
}

export async function resetRateLimitStoresForTesting(): Promise<void> {
  globalThis.__scrollyRateLimitStore?.clear();
  globalThis.__scrollyXpBudgetStore?.clear();
  globalThis.__scrollyRedisLastErrorLogAt = 0;
  if (globalThis.__scrollyRedisClient) {
    try {
      globalThis.__scrollyRedisClient.disconnect();
    } catch {
      // ignore
    }
    globalThis.__scrollyRedisClient = undefined;
    globalThis.__scrollyRedisUrl = undefined;
  }
}
