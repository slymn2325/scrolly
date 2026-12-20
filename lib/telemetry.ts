'use client';

import {
  ATTRIBUTION_COOKIE_MAX_AGE,
  ATTRIBUTION_COOKIE_NAME,
  ATTRIBUTION_STORAGE_KEY,
  extractAttributionFromUrlAndHeaders,
  readAttributionCookieFromHeader,
  sanitizeAttribution,
  serializeAttributionCookie,
  type FirstTouchAttribution,
} from '@/lib/attribution';
import type { FeedFactCard } from '@/lib/factProjection';
import {
  DEVICE_ID_HEADER_NAME,
  sanitizeTelemetryMeta,
  scrubSensitiveString,
} from '@/lib/piiScrub';
import type { FactCard } from '@/types/fact';
import type { SavedVocabularyEntry, VocabularyCard } from '@/types/vocabulary';
import { cryptoRandomUuid } from '@/utils/cryptoRandom';

export type TelemetryEventType =
  | 'view'
  | 'like'
  | 'unlike'
  | 'save'
  | 'unsave'
  | 'expand'
  | 'guess'
  | 'quick_guess'
  | 'quiz_answer'
  | 'detail_open'
  | 'card_dwell'
  | 'share'
  | 'duel'
  | 'profile_sync'
  | 'challenge_complete'
  | 'session_landing';

export interface ProfileSyncPayload {
  xp?: number;
  streak?: number;
  username?: string;
}

export interface TelemetryEventRecord {
  device_id: string;
  fact_slug: string;
  category: string;
  event_type: TelemetryEventType;
  meta: Record<string, unknown>;
  xp?: number;
  streak?: number;
  username?: string;
  queued_at: string;
}

const DEVICE_ID_STORAGE_KEY = 'scrolly_device_id';
const OFFLINE_QUEUE_STORAGE_KEY = 'scrolly_offline_events';
const CACHED_FACTS_STORAGE_KEY = 'scrolly_cached_facts_v1';
const MAX_OFFLINE_QUEUE_LENGTH = 200;

declare global {
  interface Window {
    dataLayer?: Array<Record<string, unknown> | unknown[]>;
    gtag?: (...args: unknown[]) => void;
  }
}

let syncListenersRegistered = false;
let isFlushingQueue = false;
let lastProfileSyncWarnAt = 0;

function notifyProfileSyncUnavailable(): void {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  if (now - lastProfileSyncWarnAt < 60_000) return;
  lastProfileSyncWarnAt = now;
  const isEn = typeof document !== 'undefined' && document.documentElement?.lang === 'en';
  window.dispatchEvent(
    new CustomEvent('scrolly-toast', {
      detail: {
        text: isEn
          ? 'Progress saved on this device, but server sync is temporarily unavailable.'
          : 'İlerleme bu cihaza kaydedildi ancak sunucu eşitlemesi geçici olarak başarısız oldu.',
      },
    })
  );
}

function generateUuid(): string {
  return cryptoRandomUuid();
}

function getStoredViewerNickname(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = window.localStorage.getItem('merak_user_state_v1');
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as { nickname?: unknown };
    if (typeof parsed?.nickname === 'string' && parsed.nickname.trim().length > 0) {
      return parsed.nickname.trim().slice(0, 28);
    }
  } catch {
    // Ignore storage parse failures
  }
  return undefined;
}

export function getOrCaptureClientAttribution(): FirstTouchAttribution | null {
  if (typeof window === 'undefined') return null;

  let stored: FirstTouchAttribution | null = null;
  try {
    const rawStored = window.localStorage.getItem(ATTRIBUTION_STORAGE_KEY);
    if (rawStored) {
      stored = sanitizeAttribution(JSON.parse(rawStored));
    }
  } catch {
    // Ignore storage read failures
  }

  const fromCookie =
    typeof document !== 'undefined'
      ? readAttributionCookieFromHeader(document.cookie)
      : null;

  const resolved =
    fromCookie ??
    stored ??
    extractAttributionFromUrlAndHeaders(
      window.location.href,
      typeof document !== 'undefined' ? document.referrer : null
    );

  if (!resolved) return null;

  if (!stored) {
    try {
      window.localStorage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(resolved));
    } catch {
      // Ignore storage quota failures
    }
  }

  if (!fromCookie && typeof document !== 'undefined') {
    const serialized = serializeAttributionCookie(resolved);
    if (serialized) {
      const securePart = window.location.protocol === 'https:' ? '; Secure' : '';
      document.cookie = `${ATTRIBUTION_COOKIE_NAME}=${serialized}; Path=/; Max-Age=${ATTRIBUTION_COOKIE_MAX_AGE}; SameSite=Lax${securePart}`;
    }
  }

  return resolved;
}

export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'server';
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.trim().length > 0) {
      return existing.trim();
    }
    const created = generateUuid();
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return generateUuid();
  }
}

/** Wipe telemetry-side client caches and mint a fresh anonymous device id. */
export function resetTelemetryClientState(): { previousDeviceId: string | null; deviceId: string } {
  if (typeof window === 'undefined') {
    return { previousDeviceId: null, deviceId: 'server' };
  }

  let previousDeviceId: string | null = null;
  try {
    previousDeviceId = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    window.localStorage.removeItem(DEVICE_ID_STORAGE_KEY);
    window.localStorage.removeItem(OFFLINE_QUEUE_STORAGE_KEY);
    window.localStorage.removeItem(CACHED_FACTS_STORAGE_KEY);
  } catch {
    // Ignore storage failures in private mode
  }

  return { previousDeviceId, deviceId: getOrCreateDeviceId() };
}

function readOfflineQueue(): TelemetryEventRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TelemetryEventRecord[]) : [];
  } catch {
    return [];
  }
}

function writeOfflineQueue(queue: TelemetryEventRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed =
      queue.length > MAX_OFFLINE_QUEUE_LENGTH
        ? queue.slice(queue.length - MAX_OFFLINE_QUEUE_LENGTH)
        : queue;
    window.localStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore quota errors in restricted storage environments
  }
}

function enqueueOfflineEvent(record: TelemetryEventRecord): void {
  const queue = readOfflineQueue();
  queue.push(record);
  writeOfflineQueue(queue);
}

export async function flushOfflineEvents(): Promise<void> {
  if (typeof window === 'undefined') return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  if (isFlushingQueue) return;

  const queue = readOfflineQueue();
  if (queue.length === 0) return;

  isFlushingQueue = true;
  try {
    const deviceId = getOrCreateDeviceId();
    const fallbackUsername = getStoredViewerNickname();
    const attribution = getOrCaptureClientAttribution();
    const res = await fetch('/api/events', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        device_id: deviceId,
        ...(fallbackUsername ? { username: fallbackUsername } : {}),
        ...(attribution ? { attribution } : {}),
        events: queue,
      }),
      keepalive: true,
    });

    if (res.ok) {
      // Preserve any events queued concurrently while the flush request was in flight
      const latestQueue = readOfflineQueue();
      const remaining = latestQueue.slice(queue.length);
      writeOfflineQueue(remaining);
    }
  } catch {
    // Keep queue intact so the next online trigger retries cleanly
  } finally {
    isFlushingQueue = false;
  }
}

export function initTelemetrySync(): void {
  if (typeof window === 'undefined') return;

  getOrCaptureClientAttribution();

  if (!syncListenersRegistered) {
    syncListenersRegistered = true;
    window.addEventListener('online', () => {
      void flushOfflineEvents();
    });
  }

  if (typeof navigator === 'undefined' || navigator.onLine) {
    void flushOfflineEvents();
  }
}

export async function trackEvent(
  factSlug: string,
  category: string,
  eventType: TelemetryEventType,
  meta: Record<string, unknown> = {},
  profileSync?: ProfileSyncPayload
): Promise<void> {
  if (typeof window === 'undefined') return;

  const sanitizedMeta = sanitizeTelemetryMeta(meta);
  const safeFactSlug = scrubSensitiveString(factSlug);
  const safeCategory = scrubSensitiveString(category);

  try {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({
      event: `scrolly_${eventType}`,
      fact_slug: safeFactSlug,
      category: safeCategory,
      ...sanitizedMeta,
    });
    if (typeof window.gtag === 'function') {
      window.gtag('event', eventType, {
        fact_slug: safeFactSlug,
        event_category: safeCategory,
        ...sanitizedMeta,
      });
    }
  } catch {
    // Ignore third-party tag layer errors cleanly
  }

  const deviceId = getOrCreateDeviceId();
  const effectiveUsername = profileSync?.username || getStoredViewerNickname();
  const record: TelemetryEventRecord = {
    device_id: deviceId,
    fact_slug: safeFactSlug,
    category: safeCategory,
    event_type: eventType,
    meta: sanitizedMeta,
    ...(typeof profileSync?.xp === 'number' ? { xp: profileSync.xp } : {}),
    ...(typeof profileSync?.streak === 'number' ? { streak: profileSync.streak } : {}),
    ...(effectiveUsername ? { username: effectiveUsername } : {}),
    queued_at: new Date().toISOString(),
  };

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    enqueueOfflineEvent(record);
    return;
  }

  try {
    const attribution = getOrCaptureClientAttribution();
    const res = await fetch('/api/events', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...record,
        ...(attribution ? { attribution } : {}),
      }),
      keepalive: true,
    });

    if (!res.ok) {
      enqueueOfflineEvent(record);
      return;
    }

    if (readOfflineQueue().length > 0) {
      void flushOfflineEvents();
    }
  } catch {
    enqueueOfflineEvent(record);
  }
}

export interface PaginatedFactsResult<T extends FeedFactCard | FactCard = FactCard> {
  facts: T[];
  /** Live Postgres `vocabulary_cards` merged with static cards (present when the API returns it). */
  vocabulary?: VocabularyCard[];
  vocabOffset?: number;
  vocabLimit?: number;
  vocabTotal?: number;
  vocabHasMore?: boolean;
  source?: 'postgres' | 'local';
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

export interface FetchPaginatedFactsOptions {
  offset?: number;
  limit?: number;
  category?: string;
  includeVocabulary?: boolean;
  vocabOffset?: number;
  vocabLimit?: number;
  view?: 'feed';
  lang?: 'tr' | 'en';
  ids?: string[];
}

function sanitizeApiVocabulary(raw: unknown): VocabularyCard[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.filter(
    (item): item is VocabularyCard =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof (item as VocabularyCard).id === 'string' &&
      typeof (item as VocabularyCard).word === 'string' &&
      typeof (item as VocabularyCard).meaningTr === 'string' &&
      Array.isArray((item as VocabularyCard).quizOptions) &&
      (item as VocabularyCard).quizOptions.length === 3
  );
}

export function fetchPaginatedFactsFromApi(
  options: FetchPaginatedFactsOptions & { view: 'feed' }
): Promise<PaginatedFactsResult<FeedFactCard> | null>;
export function fetchPaginatedFactsFromApi(
  options?: FetchPaginatedFactsOptions & { view?: undefined }
): Promise<PaginatedFactsResult<FactCard> | null>;
export function fetchPaginatedFactsFromApi(
  options?: FetchPaginatedFactsOptions
): Promise<PaginatedFactsResult<FeedFactCard | FactCard> | null>;
export async function fetchPaginatedFactsFromApi(
  options?: FetchPaginatedFactsOptions
): Promise<PaginatedFactsResult<FeedFactCard | FactCard> | null> {
  if (typeof window === 'undefined') return null;
  const offset = Math.max(0, options?.offset ?? 0);
  const limit = Math.max(1, Math.min(500, options?.limit ?? 30));
  const category = options?.category;

  const params = new URLSearchParams({
    offset: String(offset),
    limit: String(limit),
  });
  if (category && category !== 'all' && category !== 'vocabulary') {
    params.set('category', category);
  }
  if (options?.view === 'feed') {
    params.set('view', 'feed');
  }
  if (options?.lang === 'tr' || options?.lang === 'en') {
    params.set('lang', options.lang);
  }
  if (Array.isArray(options?.ids) && options.ids.length > 0) {
    params.set('ids', options.ids.slice(0, 50).join(','));
  }
  if (options?.includeVocabulary === true) {
    params.set('includeVocabulary', '1');
    if (typeof options.vocabOffset === 'number' && options.vocabOffset >= 0) {
      params.set('vocabOffset', String(Math.floor(options.vocabOffset)));
    }
    if (typeof options.vocabLimit === 'number' && options.vocabLimit > 0) {
      params.set('vocabLimit', String(Math.min(100, Math.floor(options.vocabLimit))));
    }
  }

  try {
    const res = await fetch(`/api/facts?${params.toString()}`, {
      method: 'GET',
    });
    if (res.ok) {
      const data = (await res.json()) as Partial<PaginatedFactsResult<FeedFactCard | FactCard>> & {
        vocabulary?: unknown;
        vocabOffset?: number;
        vocabLimit?: number;
        vocabTotal?: number;
        vocabHasMore?: boolean;
      };
      if (Array.isArray(data.facts)) {
        const vocabulary = sanitizeApiVocabulary(data.vocabulary);
        return {
          facts: data.facts,
          ...(vocabulary ? { vocabulary } : {}),
          ...(typeof data.vocabOffset === 'number' ? { vocabOffset: data.vocabOffset } : {}),
          ...(typeof data.vocabLimit === 'number' ? { vocabLimit: data.vocabLimit } : {}),
          ...(typeof data.vocabTotal === 'number' ? { vocabTotal: data.vocabTotal } : {}),
          ...(typeof data.vocabHasMore === 'boolean' ? { vocabHasMore: data.vocabHasMore } : {}),
          ...(data.source === 'postgres' || data.source === 'local' ? { source: data.source } : {}),
          total: typeof data.total === 'number' ? data.total : data.facts.length,
          offset: typeof data.offset === 'number' ? data.offset : offset,
          limit: typeof data.limit === 'number' ? data.limit : limit,
          hasMore: Boolean(data.hasMore),
        };
      }
    }
  } catch {
    // Fall through to cached offline facts below
  }

  return null;
}

export async function hydrateFactsByIdsFromApi(ids: string[]): Promise<FactCard[]> {
  if (typeof window === 'undefined' || ids.length === 0) return [];
  const cleaned = Array.from(new Set(ids.map((id) => id.trim()).filter(Boolean))).slice(0, 50);
  if (cleaned.length === 0) return [];
  const params = new URLSearchParams({ ids: cleaned.join(',') });
  try {
    const res = await fetch(`/api/facts?${params.toString()}`, {
      method: 'GET',
    });
    if (res.ok) {
      const data = (await res.json()) as { facts?: FactCard[] };
      if (Array.isArray(data.facts)) {
        return data.facts;
      }
    }
  } catch {
    // Non-fatal: caller retains existing card data
  }
  return [];
}

export async function fetchFactsFromApiWithCache(): Promise<FactCard[] | null> {
  if (typeof window === 'undefined') return null;

  try {
    const res = await fetch('/api/facts?offset=0&limit=120', {
      method: 'GET',
    });
    if (res.ok) {
      const data = (await res.json()) as { facts?: FactCard[] };
      if (Array.isArray(data.facts) && data.facts.length > 0) {
        try {
          window.localStorage.setItem(CACHED_FACTS_STORAGE_KEY, JSON.stringify(data.facts));
        } catch {
          // Ignore storage quota errors
        }
        return data.facts;
      }
    }
  } catch {
    // Fall through to cached offline facts
  }

  try {
    const cachedRaw = window.localStorage.getItem(CACHED_FACTS_STORAGE_KEY);
    if (cachedRaw) {
      const parsed = JSON.parse(cachedRaw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed as FactCard[];
      }
    }
  } catch {
    // Ignore malformed cache
  }

  return null;
}

export interface RemoteProfileSnapshot {
  deviceId: string;
  userId?: string | null;
  username: string;
  handle?: string;
  xp: number;
  weeklyXp: number;
  dailyBestScore: number;
  lastDailyQuizDate: string;
  streak: number;
  lastVisitDate: string;
  seenIds: string[];
  favoriteIds: string[];
  likedIds?: string[];
  vocabNotebook?: SavedVocabularyEntry[];
  categoryWeights: Record<string, number>;
  categoryAccuracy: Record<string, { attempts: number; totalPct: number }>;
  badges: string[];
  updatedAt: string;
}

export async function fetchProfileFromApi(): Promise<RemoteProfileSnapshot | null> {
  if (typeof window === 'undefined') return null;
  try {
    const deviceId = getOrCreateDeviceId();
    const res = await fetch('/api/profile', {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: {
        [DEVICE_ID_HEADER_NAME]: deviceId,
      },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      ok?: boolean;
      persisted?: boolean;
      profile?: RemoteProfileSnapshot | null;
    };
    return json.ok ? (json.profile ?? null) : null;
  } catch {
    return null;
  }
}

export async function syncProfileToApi(payload: {
  username?: string;
  handle?: string;
  xp?: number;
  weeklyXp?: number;
  dailyBestScore?: number;
  lastDailyQuizDate?: string;
  streak?: number;
  lastVisitDate?: string;
  seenIds?: string[];
  favoriteIds?: string[];
  likedIds?: string[];
  vocabNotebook?: SavedVocabularyEntry[];
  categoryWeights?: Record<string, number>;
  categoryAccuracy?: Record<string, { attempts: number; totalPct: number }>;
  badges?: string[];
  reset?: boolean;
}): Promise<RemoteProfileSnapshot | null> {
  if (typeof window === 'undefined') return null;
  try {
    const deviceId = getOrCreateDeviceId();
    const attribution = getOrCaptureClientAttribution();
    const body = JSON.stringify({
      deviceId,
      ...(attribution ? { attribution } : {}),
      ...payload,
    });
    const res = await fetch('/api/profile', {
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: body.length < 48_000,
    });
    if (!res.ok) {
      if (res.status >= 500) {
        notifyProfileSyncUnavailable();
      }
      return null;
    }
    const json = (await res.json()) as {
      ok?: boolean;
      profile?: RemoteProfileSnapshot | null;
    };
    return json.ok ? (json.profile ?? null) : null;
  } catch {
    return null;
  }
}

export interface ResolvedCardMedia {
  url: string | null;
  mediaType: string | null;
  mediaSource: string | null;
  mediaCredit: string | null;
  posterUrl: string | null;
}

export async function fetchCardMediaFromApi(
  visualQuery: string,
  slug?: string,
  isVocab = false
): Promise<ResolvedCardMedia | null> {
  if (typeof window === 'undefined' || !visualQuery.trim()) return null;
  try {
    const params = new URLSearchParams({ query: visualQuery.trim() });
    if (slug) params.set(isVocab ? 'vocabId' : 'slug', slug.trim());
    const res = await fetch(`/api/gif?${params.toString()}`);
    if (!res.ok) return null;
    const json = (await res.json()) as {
      gifUrl?: string | null;
      mediaType?: string | null;
      mediaSource?: string | null;
      mediaCredit?: string | null;
      posterUrl?: string | null;
    };
    const url = typeof json.gifUrl === 'string' && json.gifUrl.startsWith('https://') ? json.gifUrl : null;
    return {
      url,
      mediaType: json.mediaType || null,
      mediaSource: json.mediaSource || null,
      mediaCredit: json.mediaCredit || null,
      posterUrl: json.posterUrl || null,
    };
  } catch {
    return null;
  }
}

export async function fetchTopicGifFromApi(
  visualQuery: string,
  slug?: string
): Promise<string | null> {
  const media = await fetchCardMediaFromApi(visualQuery, slug, false);
  return media?.url || null;
}
