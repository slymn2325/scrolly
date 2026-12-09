export interface FeedSnapshotCacheOptions<T> {
  /** Cache entry lifetime in milliseconds. Defaults to 60_000 ms (60 seconds). */
  ttlMs?: number;
  /** Optional clock override for deterministic unit tests. */
  now?: () => number;
  /**
   * Optional predicate deciding whether a loaded value should be stored in the TTL cache.
   * Returning false (e.g. for transient DB error fallbacks) returns the value to callers
   * without caching it for the TTL window.
   */
  shouldCache?: (value: T) => boolean;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

/**
 * In-process TTL snapshot cache with single-flight request coalescing and
 * generation-safe invalidation.
 *
 * Bounded to a single immutable snapshot per cache instance so Node heap usage
 * remains flat under concurrent traffic.
 */
export class FeedSnapshotCache<T> {
  private readonly ttlMs: number;
  private readonly now: () => number;
  private readonly shouldCache: (value: T) => boolean;
  private entry: CacheEntry<T> | null = null;
  private inFlight: Promise<T> | null = null;
  private version = 0;

  constructor(options: FeedSnapshotCacheOptions<T> = {}) {
    this.ttlMs = options.ttlMs ?? 60_000;
    this.now = options.now ?? (() => Date.now());
    this.shouldCache = options.shouldCache ?? (() => true);
  }

  /** Returns the cached snapshot if present and unexpired, otherwise null. */
  peek(): T | null {
    if (!this.entry) return null;
    if (this.now() >= this.entry.expiresAt) {
      this.entry = null;
      return null;
    }
    return this.entry.value;
  }

  /**
   * Returns a warm snapshot if unexpired, joins an existing in-flight load if one
   * is running, or executes `loader` once and caches the result for `ttlMs`.
   */
  async getOrLoad(loader: () => Promise<T>): Promise<T> {
    const cached = this.peek();
    if (cached !== null) {
      return cached;
    }

    if (this.inFlight) {
      return this.inFlight;
    }

    const startVersion = this.version;
    const promise = (async () => {
      const value = await loader();
      // Only populate the cache if no invalidation occurred while loading.
      if (this.version === startVersion && this.shouldCache(value)) {
        this.entry = {
          value,
          expiresAt: this.now() + this.ttlMs,
        };
      }
      return value;
    })();

    this.inFlight = promise;
    try {
      return await promise;
    } finally {
      if (this.inFlight === promise) {
        this.inFlight = null;
      }
    }
  }

  /**
   * Clears any cached snapshot and advances the generation counter so any
   * pre-invalidation in-flight load cannot repopulate stale data.
   */
  invalidate(): void {
    this.version += 1;
    this.entry = null;
    this.inFlight = null;
  }
}
