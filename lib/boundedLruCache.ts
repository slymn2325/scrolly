export interface BoundedLruCacheOptions {
  maxEntries: number;
  ttlMs: number;
  now?: () => number;
}

interface CacheEntry<V> {
  value: V;
  expiresAt: number;
}

/**
 * Bounded LRU + TTL in-memory cache backed by Map insertion order.
 * Keeps heap usage strictly capped under Heroku's 384MB V8 memory limit.
 */
export class BoundedLruCache<K, V> {
  private readonly maxEntries: number;
  private readonly ttlMs: number;
  private readonly now: () => number;
  private readonly store = new Map<K, CacheEntry<V>>();

  constructor(options: BoundedLruCacheOptions) {
    this.maxEntries = Math.max(1, Math.floor(options.maxEntries));
    this.ttlMs = Math.max(1, Math.floor(options.ttlMs));
    this.now = options.now ?? (() => Date.now());
  }

  get size(): number {
    this.pruneExpired();
    return this.store.size;
  }

  get capacity(): number {
    return this.maxEntries;
  }

  get ttl(): number {
    return this.ttlMs;
  }

  get(key: K): V | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;

    if (this.now() >= entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }

    // Refresh recency by re-inserting at the end of the Map.
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  has(key: K): boolean {
    const entry = this.store.get(key);
    if (!entry) return false;
    if (this.now() >= entry.expiresAt) {
      this.store.delete(key);
      return false;
    }
    return true;
  }

  set(key: K, value: V): void {
    const nowMs = this.now();
    if (this.store.has(key)) {
      this.store.delete(key);
    }

    if (this.store.size >= this.maxEntries) {
      this.pruneExpired(nowMs);
    }

    while (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      this.store.delete(oldestKey);
    }

    this.store.set(key, {
      value,
      expiresAt: nowMs + this.ttlMs,
    });
  }

  delete(key: K): boolean {
    return this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  private pruneExpired(nowMs: number = this.now()): void {
    for (const [key, entry] of this.store.entries()) {
      if (nowMs >= entry.expiresAt) {
        this.store.delete(key);
      }
    }
  }
}

export const DEFAULT_TRANSLATION_CACHE_MAX_ENTRIES = 250;
export const DEFAULT_TRANSLATION_CACHE_TTL_MS = 30 * 60 * 1000;

export function resolveTranslationCacheConfig(
  env: Record<string, string | undefined> = process.env
): { maxEntries: number; ttlMs: number } {
  const rawMax = Number(env.TRANSLATION_CACHE_MAX_ENTRIES);
  const maxEntries =
    Number.isFinite(rawMax) && rawMax >= 1
      ? Math.min(5000, Math.floor(rawMax))
      : DEFAULT_TRANSLATION_CACHE_MAX_ENTRIES;

  const rawTtl = Number(env.TRANSLATION_CACHE_TTL_MS);
  const ttlMs =
    Number.isFinite(rawTtl) && rawTtl >= 1000
      ? Math.min(24 * 60 * 60 * 1000, Math.floor(rawTtl))
      : DEFAULT_TRANSLATION_CACHE_TTL_MS;

  return { maxEntries, ttlMs };
}
