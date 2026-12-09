import type { FactCard } from '@/types/fact';

export const SEEN_SLUGS_STORAGE_KEY = 'scrolly_seen_slugs_v1';
const MAX_SEEN_RECORDS = 2500;
const FLUSH_DEBOUNCE_MS = 500;
const IDLE_FLUSH_TIMEOUT_MS = 1000;

export interface SeenFactRecord {
  slug: string;
  id: string;
  enSlug?: string;
  trSlug?: string;
  seenAt: number;
}

export interface SeenFactCandidate {
  id: string;
  slug?: string;
  en?: { slug?: string };
  tr?: { slug?: string };
}

interface SeenLookupResult {
  tokenSet: Set<string>;
  timestampByToken: Map<string, number>;
}

type IdleCallbackCapableWindow = {
  requestIdleCallback?: (
    callback: () => void,
    options?: { timeout?: number }
  ) => number;
  cancelIdleCallback?: (handle: number) => void;
};

let cacheHydrated = false;
let cacheVersion = 0;
let isDirty = false;
let flushTimerId: ReturnType<typeof setTimeout> | null = null;
let flushIdleId: number | null = null;
let listenersRegistered = false;
let registeredWindow: Window | null = null;
let registeredDocument: Document | null = null;

// Insertion-ordered oldest-to-newest map keyed by `${rec.id}|${rec.slug}`
const cachedRecordsByKey = new Map<string, SeenFactRecord>();
const keysById = new Map<string, Set<string>>();
const keysBySlug = new Map<string, Set<string>>();
const keysByEnSlug = new Map<string, Set<string>>();
const keysByTrSlug = new Map<string, Set<string>>();

const cachedTokenSet = new Set<string>();
const cachedTimestampByToken = new Map<string, number>();
const tokenRefCounts = new Map<string, number>();

let lastLookupVersion = -1;
let lastLookupExtraIds: string[] | null = null;
let lastLookupResult: SeenLookupResult | null = null;
let lastEmptyLookupVersion = -1;
let lastEmptyLookupResult: SeenLookupResult | null = null;

function getRecordPrimaryKey(rec: Pick<SeenFactRecord, 'id' | 'slug'>): string {
  return `${rec.id}|${rec.slug}`;
}

function addIndexEntry(index: Map<string, Set<string>>, value: string | undefined, key: string): void {
  if (!value) return;
  let bucket = index.get(value);
  if (!bucket) {
    bucket = new Set<string>();
    index.set(value, bucket);
  }
  bucket.add(key);
}

function removeIndexEntry(index: Map<string, Set<string>>, value: string | undefined, key: string): void {
  if (!value) return;
  const bucket = index.get(value);
  if (!bucket) return;
  bucket.delete(key);
  if (bucket.size === 0) {
    index.delete(value);
  }
}

function collectRecordTokens(rec: SeenFactRecord): string[] {
  const tokens: string[] = [];
  if (rec.slug) tokens.push(rec.slug);
  if (rec.id && rec.id !== rec.slug) tokens.push(rec.id);
  if (rec.enSlug && rec.enSlug !== rec.slug && rec.enSlug !== rec.id) tokens.push(rec.enSlug);
  if (
    rec.trSlug &&
    rec.trSlug !== rec.slug &&
    rec.trSlug !== rec.id &&
    rec.trSlug !== rec.enSlug
  ) {
    tokens.push(rec.trSlug);
  }
  return tokens;
}

function insertRecordIntoCache(rec: SeenFactRecord): void {
  const key = getRecordPrimaryKey(rec);
  if (cachedRecordsByKey.has(key)) {
    removeRecordFromCacheByKey(key);
  }
  cachedRecordsByKey.set(key, rec);
  addIndexEntry(keysById, rec.id, key);
  addIndexEntry(keysBySlug, rec.slug, key);
  addIndexEntry(keysByEnSlug, rec.enSlug, key);
  addIndexEntry(keysByTrSlug, rec.trSlug, key);

  for (const token of collectRecordTokens(rec)) {
    const nextCount = (tokenRefCounts.get(token) ?? 0) + 1;
    tokenRefCounts.set(token, nextCount);
    cachedTokenSet.add(token);
    if (!cachedTimestampByToken.has(token)) {
      cachedTimestampByToken.set(token, rec.seenAt);
    }
  }
}

function recomputeOldestTimestampForToken(token: string): void {
  for (const rec of cachedRecordsByKey.values()) {
    if (
      rec.slug === token ||
      rec.id === token ||
      rec.enSlug === token ||
      rec.trSlug === token
    ) {
      cachedTimestampByToken.set(token, rec.seenAt);
      return;
    }
  }
  cachedTimestampByToken.delete(token);
}

function removeRecordFromCacheByKey(key: string): void {
  const existing = cachedRecordsByKey.get(key);
  if (!existing) return;
  cachedRecordsByKey.delete(key);
  removeIndexEntry(keysById, existing.id, key);
  removeIndexEntry(keysBySlug, existing.slug, key);
  removeIndexEntry(keysByEnSlug, existing.enSlug, key);
  removeIndexEntry(keysByTrSlug, existing.trSlug, key);

  for (const token of collectRecordTokens(existing)) {
    const nextCount = (tokenRefCounts.get(token) ?? 0) - 1;
    if (nextCount <= 0) {
      tokenRefCounts.delete(token);
      cachedTokenSet.delete(token);
      cachedTimestampByToken.delete(token);
    } else {
      tokenRefCounts.set(token, nextCount);
      if (cachedTimestampByToken.get(token) === existing.seenAt) {
        recomputeOldestTimestampForToken(token);
      }
    }
  }
}

function evictOldestIfNeeded(): void {
  while (cachedRecordsByKey.size > MAX_SEEN_RECORDS) {
    const oldestKey = cachedRecordsByKey.keys().next().value;
    if (oldestKey === undefined) break;
    removeRecordFromCacheByKey(oldestKey);
  }
}

function clearInMemoryStructures(): void {
  cachedRecordsByKey.clear();
  keysById.clear();
  keysBySlug.clear();
  keysByEnSlug.clear();
  keysByTrSlug.clear();
  cachedTokenSet.clear();
  cachedTimestampByToken.clear();
  tokenRefCounts.clear();
  lastLookupVersion = -1;
  lastLookupExtraIds = null;
  lastLookupResult = null;
  lastEmptyLookupVersion = -1;
  lastEmptyLookupResult = null;
}

function bumpCacheVersion(): void {
  cacheVersion += 1;
  lastLookupVersion = -1;
  lastLookupExtraIds = null;
  lastLookupResult = null;
  lastEmptyLookupVersion = -1;
  lastEmptyLookupResult = null;
}

function cancelScheduledFlush(): void {
  if (flushTimerId !== null) {
    clearTimeout(flushTimerId);
    flushTimerId = null;
  }
  if (flushIdleId !== null && typeof window !== 'undefined') {
    const idleWin = window as unknown as IdleCallbackCapableWindow;
    if (typeof idleWin.cancelIdleCallback === 'function') {
      try {
        idleWin.cancelIdleCallback(flushIdleId);
      } catch {
        // Ignore cancelIdleCallback failures
      }
    }
    flushIdleId = null;
  }
}

function handlePageHide(): void {
  flushSeenRecordsToStorage();
}

function handleVisibilityChange(): void {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    flushSeenRecordsToStorage();
  }
}

function handleStorageEvent(event: StorageEvent): void {
  if (event.key !== SEEN_SLUGS_STORAGE_KEY && event.key !== null) return;
  cancelScheduledFlush();
  isDirty = false;
  cacheHydrated = false;
  clearInMemoryStructures();
  hydrateCacheFromStorage();
}

function ensureWindowListeners(): void {
  if (listenersRegistered || typeof window === 'undefined') return;
  listenersRegistered = true;
  registeredWindow = window;
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('storage', handleStorageEvent);
  }
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    registeredDocument = document;
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }
}

function scheduleDeferredFlush(): void {
  isDirty = true;
  ensureWindowListeners();
  cancelScheduledFlush();
  flushTimerId = setTimeout(() => {
    flushTimerId = null;
    if (typeof window !== 'undefined') {
      const idleWin = window as unknown as IdleCallbackCapableWindow;
      if (typeof idleWin.requestIdleCallback === 'function') {
        try {
          flushIdleId = idleWin.requestIdleCallback(
            () => {
              flushIdleId = null;
              flushSeenRecordsToStorage();
            },
            { timeout: IDLE_FLUSH_TIMEOUT_MS }
          );
          return;
        } catch {
          // Fall back to immediate flush if requestIdleCallback throws
        }
      }
    }
    flushSeenRecordsToStorage();
  }, FLUSH_DEBOUNCE_MS);
  // Avoid keeping Node.js test/CLI processes alive solely for a pending debounce timer
  (flushTimerId as { unref?: () => void } | null)?.unref?.();
}

function normalizeRecord(raw: unknown): SeenFactRecord | null {
  if (typeof raw === 'string') {
    const clean = raw.trim();
    if (!clean) return null;
    return { slug: clean, id: clean, seenAt: 1 };
  }
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  const slug = typeof obj.slug === 'string' ? obj.slug.trim() : id;
  if (!id && !slug) return null;
  const enSlug = typeof obj.enSlug === 'string' ? obj.enSlug.trim() || undefined : undefined;
  const trSlug = typeof obj.trSlug === 'string' ? obj.trSlug.trim() || undefined : undefined;
  const seenAt = typeof obj.seenAt === 'number' && Number.isFinite(obj.seenAt) ? obj.seenAt : Date.now();
  return {
    slug: slug || id,
    id: id || slug,
    ...(enSlug ? { enSlug } : {}),
    ...(trSlug ? { trSlug } : {}),
    seenAt,
  };
}

function hydrateCacheFromStorage(): void {
  if (typeof window === 'undefined') return;
  ensureWindowListeners();
  clearInMemoryStructures();
  cacheHydrated = true;
  try {
    const raw = window.localStorage.getItem(SEEN_SLUGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        const records: SeenFactRecord[] = [];
        const dedup = new Set<string>();
        for (const item of parsed) {
          const normalized = normalizeRecord(item);
          if (!normalized) continue;
          const primaryKey = getRecordPrimaryKey(normalized);
          if (dedup.has(primaryKey)) continue;
          dedup.add(primaryKey);
          records.push(normalized);
        }
        records.sort((a, b) => a.seenAt - b.seenAt);
        for (const rec of records) {
          insertRecordIntoCache(rec);
        }
      }
    }
  } catch {
    // Ignore storage read or JSON parse errors in private mode / corrupted storage
  }
  bumpCacheVersion();
}

function ensureCacheHydrated(): void {
  if (typeof window === 'undefined') return;
  if (!cacheHydrated) {
    hydrateCacheFromStorage();
  } else {
    ensureWindowListeners();
  }
}

/** Loads all seen card records from the in-memory cache (hydrated once from `scrolly_seen_slugs_v1`), ordered oldest to newest. */
export function loadSeenRecords(): SeenFactRecord[] {
  if (typeof window === 'undefined') return [];
  ensureCacheHydrated();
  return Array.from(cachedRecordsByKey.values());
}

function writeSeenRecords(records: SeenFactRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    const sliced =
      records.length > MAX_SEEN_RECORDS
        ? records.slice(records.length - MAX_SEEN_RECORDS)
        : records;
    window.localStorage.setItem(SEEN_SLUGS_STORAGE_KEY, JSON.stringify(sliced));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

/** Synchronously flushes any dirty in-memory seen records to `localStorage`. */
export function flushSeenRecordsToStorage(): void {
  cancelScheduledFlush();
  if (!isDirty || !cacheHydrated) return;
  isDirty = false;
  writeSeenRecords(Array.from(cachedRecordsByKey.values()));
}

/** Builds a fast token Set and oldest-timestamp Map from `scrolly_seen_slugs_v1` plus `memory.seenIds`. */
export function buildSeenLookup(extraSeenIds: string[] = []): SeenLookupResult {
  if (typeof window === 'undefined') {
    const tokenSet = new Set<string>();
    const timestampByToken = new Map<string, number>();
    for (let i = 0; i < extraSeenIds.length; i += 1) {
      const clean = typeof extraSeenIds[i] === 'string' ? extraSeenIds[i].trim() : '';
      if (!clean) continue;
      tokenSet.add(clean);
      if (!timestampByToken.has(clean)) {
        timestampByToken.set(clean, i + 1);
      }
    }
    return { tokenSet, timestampByToken };
  }

  ensureCacheHydrated();

  if (extraSeenIds.length === 0) {
    if (lastEmptyLookupVersion === cacheVersion && lastEmptyLookupResult) {
      return lastEmptyLookupResult;
    }
    const result: SeenLookupResult = {
      tokenSet: cachedTokenSet,
      timestampByToken: cachedTimestampByToken,
    };
    lastEmptyLookupVersion = cacheVersion;
    lastEmptyLookupResult = result;
    return result;
  }

  if (
    lastLookupVersion === cacheVersion &&
    lastLookupExtraIds === extraSeenIds &&
    lastLookupResult
  ) {
    return lastLookupResult;
  }

  let missing: Array<{ token: string; ts: number }> | null = null;
  for (let i = 0; i < extraSeenIds.length; i += 1) {
    const raw = extraSeenIds[i];
    const clean = typeof raw === 'string' ? raw.trim() : '';
    if (!clean || cachedTokenSet.has(clean)) continue;
    if (!missing) missing = [];
    missing.push({ token: clean, ts: i + 1 });
  }

  let result: SeenLookupResult;
  if (!missing) {
    result = {
      tokenSet: cachedTokenSet,
      timestampByToken: cachedTimestampByToken,
    };
  } else {
    const tokenSet = new Set<string>(cachedTokenSet);
    const timestampByToken = new Map<string, number>(cachedTimestampByToken);
    for (const entry of missing) {
      tokenSet.add(entry.token);
      if (!timestampByToken.has(entry.token)) {
        timestampByToken.set(entry.token, entry.ts);
      }
    }
    result = { tokenSet, timestampByToken };
  }

  lastLookupVersion = cacheVersion;
  lastLookupExtraIds = extraSeenIds;
  lastLookupResult = result;
  return result;
}

/** Collects all canonical identifiers (`id`, `slug`, `en.slug`, `tr.slug`) for a fact card. */
export function getFactSeenTokens(fact: SeenFactCandidate): string[] {
  const tokens: string[] = [];
  if (fact.slug) tokens.push(fact.slug.trim());
  if (fact.en?.slug) tokens.push(fact.en.slug.trim());
  if (fact.tr?.slug) tokens.push(fact.tr.slug.trim());
  if (fact.id) tokens.push(fact.id.trim());
  return Array.from(new Set(tokens.filter(Boolean)));
}

/** Checks whether any identifier of `fact` is marked seen. */
export function isFactSeen(fact: FactCard | SeenFactCandidate, seenTokenSet: Set<string>): boolean {
  const tokens = getFactSeenTokens(fact);
  return tokens.some((token) => seenTokenSet.has(token));
}

/** Resolves the seen timestamp for ordering exhausted pools oldest-first. */
export function getFactSeenTimestamp(
  fact: FactCard | SeenFactCandidate,
  timestampByToken: Map<string, number>
): number {
  let oldest = Number.MAX_SAFE_INTEGER;
  for (const token of getFactSeenTokens(fact)) {
    const ts = timestampByToken.get(token);
    if (typeof ts === 'number' && ts < oldest) {
      oldest = ts;
    }
  }
  return oldest === Number.MAX_SAFE_INTEGER ? 0 : oldest;
}

/** Records `fact`'s slug and id into the in-memory seen cache in O(1) and schedules a deferred `localStorage` flush. */
export function markFactSeenInStorage(fact: SeenFactCandidate): SeenFactRecord[] {
  if (typeof window === 'undefined') return [];
  ensureCacheHydrated();

  const primarySlug = (fact.slug || fact.en?.slug || fact.tr?.slug || fact.id || '').trim();
  const id = (fact.id || primarySlug).trim();
  if (!id && !primarySlug) return Array.from(cachedRecordsByKey.values());

  const keysToRemove = new Set<string>();
  const addMatchingKeys = (bucket: Set<string> | undefined) => {
    if (!bucket) return;
    for (const key of bucket) {
      keysToRemove.add(key);
    }
  };
  addMatchingKeys(keysById.get(id));
  addMatchingKeys(keysBySlug.get(primarySlug));
  if (fact.en?.slug) addMatchingKeys(keysByEnSlug.get(fact.en.slug));
  if (fact.tr?.slug) addMatchingKeys(keysByTrSlug.get(fact.tr.slug));

  for (const key of keysToRemove) {
    removeRecordFromCacheByKey(key);
  }

  const nextRecord: SeenFactRecord = {
    slug: primarySlug || id,
    id: id || primarySlug,
    ...(fact.en?.slug ? { enSlug: fact.en.slug } : {}),
    ...(fact.tr?.slug ? { trSlug: fact.tr.slug } : {}),
    seenAt: Date.now(),
  };

  insertRecordIntoCache(nextRecord);
  evictOldestIfNeeded();
  bumpCacheVersion();
  scheduleDeferredFlush();
  return Array.from(cachedRecordsByKey.values());
}

/** Clears `scrolly_seen_slugs_v1` and resets the in-memory seen cache synchronously during memory reset. */
export function clearSeenSlugsStorage(): void {
  cancelScheduledFlush();
  isDirty = false;
  clearInMemoryStructures();
  if (typeof window !== 'undefined') {
    cacheHydrated = true;
    bumpCacheVersion();
    try {
      window.localStorage.removeItem(SEEN_SLUGS_STORAGE_KEY);
    } catch {
      // Ignore storage removal errors
    }
  } else {
    cacheHydrated = false;
    bumpCacheVersion();
  }
}

/** Merges remote seen IDs into `scrolly_seen_slugs_v1` cleanly without overwriting timestamps, persisting synchronously. */
export function mergeSeenIdsInStorage(ids: string[]): SeenFactRecord[] {
  if (typeof window === 'undefined') return [];
  ensureCacheHydrated();
  if (!Array.isArray(ids) || ids.length === 0) {
    return Array.from(cachedRecordsByKey.values());
  }

  const now = Date.now();
  let added = 0;
  for (const raw of ids) {
    if (typeof raw !== 'string') continue;
    const clean = raw.trim();
    if (!clean || cachedTokenSet.has(clean)) continue;
    insertRecordIntoCache({ id: clean, slug: clean, seenAt: now });
    added += 1;
  }

  if (added === 0) {
    if (isDirty) {
      flushSeenRecordsToStorage();
    }
    return Array.from(cachedRecordsByKey.values());
  }

  evictOldestIfNeeded();
  cancelScheduledFlush();
  isDirty = false;
  bumpCacheVersion();
  const next = Array.from(cachedRecordsByKey.values());
  writeSeenRecords(next);
  return next;
}

/** Test-only helper to detach listeners and reset module-level cache state between isolated test cases. */
export function __resetSeenFactsCacheForTests(): void {
  cancelScheduledFlush();
  if (registeredWindow && typeof registeredWindow.removeEventListener === 'function') {
    registeredWindow.removeEventListener('pagehide', handlePageHide);
    registeredWindow.removeEventListener('storage', handleStorageEvent);
  }
  if (registeredDocument && typeof registeredDocument.removeEventListener === 'function') {
    registeredDocument.removeEventListener('visibilitychange', handleVisibilityChange);
  }
  registeredWindow = null;
  registeredDocument = null;
  listenersRegistered = false;
  cacheHydrated = false;
  isDirty = false;
  clearInMemoryStructures();
  cacheVersion = 0;
}
