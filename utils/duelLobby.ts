import { VOCABULARY_FACTS } from '@/data/vocabularyFacts';
import { getCategoryMeta, type CategoryFilter, type Language } from '@/i18n/translations';
import type { CategoryId, FactCard } from '@/types/fact';
import type { VocabularyCard } from '@/types/vocabulary';
import { formatPhoneticForDisplay } from '@/utils/phoneticDisplay';
import {
  normalizeRoomCode,
  type DuelMatchHistoryRecord,
  type ScrollaPlayer,
  type ScrollaReactionGif,
  type ScrollaRoom,
  type ScrollaRoomStatus,
} from '@/lib/duelStore';
import { createAdaptivePoller, type AdaptivePoller } from '@/lib/adaptivePoller';
import {
  CLIENT_FETCH_TIMEOUTS,
  clientFetch,
  isFetchAbortError,
  isFetchTimeoutError,
  parseRetryAfterMs,
} from '@/lib/clientFetch';
import { pickSeededFacts } from '@/utils/seededRandom';

export type {
  DuelMatchHistoryRecord,
  ScrollaPlayer,
  ScrollaReactionGif,
  ScrollaRoom,
  ScrollaRoomStatus,
};

export const DUEL_QUESTION_COUNTS = [3, 5, 7, 10] as const;
export type DuelQuestionCount = (typeof DUEL_QUESTION_COUNTS)[number];

const SCROLLA_PLAYER_KEY = 'scrolly_scrolla_player_id_v1';
const USER_MEMORY_STORAGE_KEY = 'merak_user_state_v1';

export function getOrCreateScrollaPlayerId(preferredId?: string): string {
  const cleanPreferred =
    preferredId && preferredId.trim().length >= 4 && preferredId !== 'local-default-player'
      ? preferredId.trim().slice(0, 64)
      : '';

  if (typeof window !== 'undefined') {
    if (cleanPreferred) {
      try {
        window.localStorage.setItem(SCROLLA_PLAYER_KEY, cleanPreferred);
      } catch {
        // Ignore storage failures
      }
      return cleanPreferred;
    }

    try {
      // Align with UserMemory playerId so DuelModal & ShareResultModal share host identity
      const rawMemory = window.localStorage.getItem(USER_MEMORY_STORAGE_KEY);
      if (rawMemory) {
        const parsed = JSON.parse(rawMemory) as { playerId?: unknown };
        if (
          typeof parsed?.playerId === 'string' &&
          parsed.playerId.trim().length >= 4 &&
          parsed.playerId !== 'local-default-player'
        ) {
          const unified = parsed.playerId.trim().slice(0, 64);
          window.localStorage.setItem(SCROLLA_PLAYER_KEY, unified);
          return unified;
        }
      }

      const existing = window.localStorage.getItem(SCROLLA_PLAYER_KEY);
      if (existing && existing.trim().length >= 4) {
        return existing.trim().slice(0, 64);
      }
      const created = createPlayerId();
      window.localStorage.setItem(SCROLLA_PLAYER_KEY, created);
      return created;
    } catch {
      // Ignore storage failures
    }
  }
  return cleanPreferred || createPlayerId();
}

export function createPlayerId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  }
  return `p${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
}

export function clearScrollaPlayerId(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SCROLLA_PLAYER_KEY);
  } catch {
    // Ignore storage failures
  }
}

/** Converts a VocabularyCard into a playable FactCard quiz item for Scrolla/Quiz modes. */
export function vocabCardToFactCard(
  vocab: VocabularyCard,
  pool: VocabularyCard[] = VOCABULARY_FACTS
): FactCard {
  const distractors = pool
    .filter((v) => v.id !== vocab.id && v.definitionEn !== vocab.definitionEn)
    .slice(0, 2)
    .map((v) => v.definitionEn);
  while (distractors.length < 2) {
    distractors.push(
      distractors.length === 0
        ? 'Moving rapidly without clear direction.'
        : 'Relating purely to decorative shapes.'
    );
  }
  const enOptions: [string, string, string] = [
    vocab.definitionEn,
    distractors[0],
    distractors[1],
  ];

  return {
    id: vocab.id,
    slug: vocab.id,
    category: 'science',
    accentColor: '#6366F1',
    iconName: 'globe',
    emoji: '🌐',
    sketchType: 'vocabulary',
    tr: {
      slug: vocab.id,
      title: `${vocab.word} (${vocab.partOfSpeech})`,
      teaserTitle: vocab.word,
      factText: `"${vocab.word}" ${formatPhoneticForDisplay(vocab.phonetic)}: ${vocab.meaningTr}`,
      deepDiveDetail: `${vocab.exampleEn} · ${vocab.exampleTr}`,
      sourceHint: 'Scrolly Dil Laboratuvarı',
      tag: 'Dil Öğrenme',
      quiz: {
        question: `"${vocab.word}" (${vocab.partOfSpeech}) kelimesinin Türkçesi nedir?`,
        options: (() => {
          const opts = vocab.quizOptions.map((o) => o.trim()).filter(Boolean);
          if (opts.length >= 3 && vocab.correctIndex <= 2) {
            return [opts[0], opts[1], opts[2]] as [string, string, string];
          }
          const correct = opts[vocab.correctIndex] || vocab.meaningTr;
          const rest = opts.filter((_, i) => i !== vocab.correctIndex).slice(0, 2);
          return [correct, rest[0] || 'geçici', rest[1] || 'belirsiz'] as [string, string, string];
        })(),
        correctIndex: (vocab.correctIndex <= 2 ? vocab.correctIndex : 0) as 0 | 1 | 2,
        explanation: `"${vocab.word}" = "${vocab.meaningTr}". Örnek: ${vocab.exampleTr}`,
      },
    },
    en: {
      slug: vocab.id,
      title: `${vocab.word} (${formatPhoneticForDisplay(vocab.phonetic)})`,
      teaserTitle: vocab.word,
      factText: `"${vocab.word}": ${vocab.definitionEn}`,
      deepDiveDetail: `Example: "${vocab.exampleEn}"`,
      sourceHint: 'Scrolly Language Lab',
      tag: 'Language Learning',
      quiz: {
        question: `What does "${vocab.word}" mean?`,
        options: enOptions,
        correctIndex: 0,
        explanation: `"${vocab.word}" means: ${vocab.definitionEn} ("${vocab.exampleEn}").`,
      },
    },
  };
}

export function filterFactsForDuel(
  allFacts: FactCard[],
  category: CategoryFilter
): FactCard[] {
  if (category === 'vocabulary') {
    return VOCABULARY_FACTS.map((v) => vocabCardToFactCard(v, VOCABULARY_FACTS));
  }
  if (category === 'all') return allFacts;
  return allFacts.filter((f) => f.category === category);
}

export function pickDuelQuestionIds(
  allFacts: FactCard[],
  category: CategoryFilter,
  questionCount: number,
  seedId: string
): string[] {
  const pool = filterFactsForDuel(allFacts, category);
  const fallback = pool.length > 0 ? pool : allFacts;
  const picked = pickSeededFacts(fallback, questionCount, `scrolla-${seedId}`);
  return picked.map((f) => f.id);
}

export function resolveFactsByIds(allFacts: FactCard[], ids: string[]): FactCard[] {
  return ids
    .map((id) => {
      const direct = allFacts.find(
        (f) => f.id === id || f.slug === id || f.en.slug === id || f.tr.slug === id
      );
      if (direct) return direct;
      const vocab = VOCABULARY_FACTS.find(
        (v) => v.id === id || v.word.toLowerCase() === id.toLowerCase()
      );
      return vocab ? vocabCardToFactCard(vocab, VOCABULARY_FACTS) : undefined;
    })
    .filter((f): f is FactCard => Boolean(f));
}

function inferCategoryFromCardId(cardId: string): CategoryId | null {
  const lower = cardId.toLowerCase();
  if (lower.startsWith('space')) return 'space';
  if (lower.startsWith('nature')) return 'nature';
  if (lower.startsWith('human') || lower.startsWith('body')) return 'human_body';
  if (lower.startsWith('history')) return 'history';
  if (lower.startsWith('science')) return 'science';
  if (lower.startsWith('weird') || lower.startsWith('record')) return 'records';
  if (lower.startsWith('stat')) return 'statistics';
  return null;
}

function truncatePackTitle(raw: string, maxLen = 32): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen - 1).trim();
  const lastSpace = sliced.lastIndexOf(' ');
  return `${lastSpace > 14 ? sliced.slice(0, lastSpace) : sliced}…`;
}

/**
 * Resolves human-readable pack preview labels for Scrolla Lobby ("Ortak paket")
 * and never exposes raw slug/id strings to the user.
 */
export function resolveDuelPackItems(
  allFacts: FactCard[],
  cardIds: string[],
  lang: Language
): string[] {
  return cardIds.map((id, idx) => {
    const vocab = VOCABULARY_FACTS.find(
      (v) => v.id === id || v.word.toLowerCase() === id.toLowerCase()
    );
    if (vocab) {
      return vocab.word;
    }

    const fact = allFacts.find(
      (f) => f.id === id || f.slug === id || f.en.slug === id || f.tr.slug === id
    );
    if (fact) {
      const title = (fact[lang]?.teaserTitle || fact[lang]?.title || '').trim();
      if (title) return truncatePackTitle(title);
      return `${getCategoryMeta(fact.category).label[lang]} #${idx + 1}`;
    }

    const inferred = inferCategoryFromCardId(id);
    if (inferred) {
      return `${getCategoryMeta(inferred).label[lang]} #${idx + 1}`;
    }

    return lang === 'tr' ? `Kart #${idx + 1}` : `Card #${idx + 1}`;
  });
}

export interface ScrollaApiResult {
  ok: boolean;
  room?: ScrollaRoom;
  serverNowMs?: number;
  kicked?: boolean;
  error?: string;
  status?: number;
  retryAfterMs?: number | null;
  timedOut?: boolean;
  aborted?: boolean;
  etag?: string;
  notModified?: boolean;
}

function parseServerNow(raw?: string): number {
  const parsed = raw ? Date.parse(raw) : NaN;
  return Number.isFinite(parsed) ? parsed : Date.now();
}

export async function createScrollaRoom(params: {
  hostId: string;
  hostName: string;
  hostEmoji?: string;
  category: CategoryFilter;
  questionCount: number;
  cardIds?: string[];
}): Promise<ScrollaApiResult> {
  try {
    const res = await clientFetch('/api/duels', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      timeoutMs: CLIENT_FETCH_TIMEOUTS.duelAction,
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      room?: ScrollaRoom;
      serverNow?: string;
      error?: string;
    };
    return {
      ok: Boolean(res.ok && json.ok && json.room),
      room: json.room,
      serverNowMs: parseServerNow(json.serverNow),
      error: json.error,
      status: res.status,
      retryAfterMs: res.status === 429 ? parseRetryAfterMs(res.headers.get('Retry-After')) : null,
    };
  } catch (error) {
    if (isFetchAbortError(error)) {
      return { ok: false, error: 'aborted', aborted: true };
    }
    if (isFetchTimeoutError(error)) {
      return { ok: false, error: 'timeout', timedOut: true };
    }
    return { ok: false, error: 'network_error' };
  }
}

export async function fetchScrollaRoom(
  code: string,
  playerId: string,
  options?: { etag?: string; signal?: AbortSignal; timeoutMs?: number }
): Promise<ScrollaApiResult> {
  const cleanCode = normalizeRoomCode(code);
  if (cleanCode.length !== 6) {
    return { ok: false, error: 'invalid_code', status: 400 };
  }
  const signal = options?.signal;
  if (signal?.aborted) {
    return { ok: false, error: 'aborted' };
  }
  try {
    const headers: Record<string, string> = {};
    if (options?.etag) {
      headers['If-None-Match'] = options.etag;
    }
    const res = await clientFetch(
      `/api/duels/${encodeURIComponent(cleanCode)}?playerId=${encodeURIComponent(playerId)}`,
      {
        cache: 'no-store',
        credentials: 'same-origin',
        headers,
        signal: options?.signal,
        timeoutMs: options?.timeoutMs ?? CLIENT_FETCH_TIMEOUTS.duelPoll,
      }
    );
    const nextEtag = res.headers.get('etag') ?? options?.etag;
    if (res.status === 304) {
      return {
        ok: true,
        notModified: true,
        etag: nextEtag ?? undefined,
        status: 304,
      };
    }
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      kicked?: boolean;
      room?: ScrollaRoom;
      serverNow?: string;
      error?: string;
    };
    return {
      ok: Boolean(res.ok && json.ok && json.room),
      kicked: Boolean(json.kicked),
      room: json.room,
      serverNowMs: parseServerNow(json.serverNow),
      error: json.error,
      status: res.status,
      retryAfterMs: res.status === 429 ? parseRetryAfterMs(res.headers.get('Retry-After')) : null,
      etag: nextEtag ?? undefined,
    };
  } catch (error) {
    if (isFetchAbortError(error)) {
      return { ok: false, error: 'aborted', aborted: true };
    }
    if (isFetchTimeoutError(error)) {
      return { ok: false, error: 'timeout', timedOut: true };
    }
    return { ok: false, error: 'network_error' };
  }
}

export type DuelConnectionIssue = 'reconnecting' | 'rate_limited' | 'not_found';

export interface ScrollaRoomSubscriptionCallbacks {
  onRoom: (room: ScrollaRoom, serverNowMs: number) => void;
  onKicked?: () => void;
  onDeleted?: () => void;
  shouldSkipPoll?: () => boolean;
  onConnectionIssue?: (issue: DuelConnectionIssue | null) => void;
  onRetryHandle?: (retryNow: (() => void) | null) => void;
  /** Optional hook to adjust fallback poll cadence or stop polling after a room update. */
  getNextPollIntervalMs?: (room: ScrollaRoom) => number | 'stop' | undefined;
}

/**
 * Subscribes to live Scrolla room updates over SSE (`GET /api/duels/[code]/stream`),
 * automatically falling back to ETag-aware adaptive polling (with hidden-tab pause,
 * exponential backoff + jitter, and Retry-After handling) whenever SSE disconnects
 * or is unsupported, and stopping fallback polling as soon as SSE reconnects.
 */
export function subscribeToScrollaRoom(
  code: string,
  playerId: string,
  callbacks: ScrollaRoomSubscriptionCallbacks
): () => void {
  const cleanCode = normalizeRoomCode(code);
  if (cleanCode.length !== 6 || typeof window === 'undefined') {
    return () => {};
  }

  let closed = false;
  let etag: string | undefined;
  let consecutiveErrors = 0;
  let fallbackPoller: AdaptivePoller | null = null;
  let eventSource: EventSource | null = null;

  const stopFallbackPolling = () => {
    if (fallbackPoller !== null) {
      fallbackPoller.stop();
      fallbackPoller = null;
      callbacks.onRetryHandle?.(null);
    }
  };

  const startFallbackPolling = () => {
    if (closed || fallbackPoller !== null) return;
    const poller = createAdaptivePoller({
      baseIntervalMs: 2500,
      maxIntervalMs: 15_000,
      runImmediately: true,
      poll: async (signal) => {
        if (closed) return { status: 'stop' };
        if (callbacks.shouldSkipPoll?.()) return { status: 'ok' };
        const res = await fetchScrollaRoom(cleanCode, playerId, { etag, signal });
        if (closed || signal.aborted || res.aborted || res.error === 'aborted') {
          return { status: 'stop' };
        }
        if (res.etag) etag = res.etag;
        if (res.notModified) {
          consecutiveErrors = 0;
          callbacks.onConnectionIssue?.(null);
          return { status: 'ok' };
        }
        if (res.kicked) {
          callbacks.onConnectionIssue?.(null);
          callbacks.onKicked?.();
          return { status: 'stop' };
        }
        if (res.status === 404 || res.error === 'room_not_found') {
          callbacks.onConnectionIssue?.('not_found');
          callbacks.onDeleted?.();
          return { status: 'stop' };
        }
        if (res.status === 429 || res.error === 'rate_limited') {
          consecutiveErrors += 1;
          callbacks.onConnectionIssue?.('rate_limited');
          return { status: 'rate_limited', retryAfterMs: res.retryAfterMs };
        }
        if (res.ok && res.room) {
          consecutiveErrors = 0;
          callbacks.onConnectionIssue?.(null);
          callbacks.onRoom(res.room, res.serverNowMs ?? Date.now());
          const next = callbacks.getNextPollIntervalMs?.(res.room);
          if (next === 'stop') {
            return { status: 'stop' };
          }
          if (typeof next === 'number') {
            return { status: 'ok', nextIntervalMs: next };
          }
          return { status: 'ok' };
        }
        consecutiveErrors += 1;
        if (consecutiveErrors >= 2) {
          callbacks.onConnectionIssue?.('reconnecting');
        }
        return { status: 'error' };
      },
    });
    fallbackPoller = poller;
    callbacks.onRetryHandle?.(() => {
      poller.triggerNow();
    });
    poller.start();
  };

  if (typeof EventSource !== 'undefined') {
    const streamUrl = `/api/duels/${encodeURIComponent(cleanCode)}/stream?playerId=${encodeURIComponent(playerId)}`;
    try {
      eventSource = new EventSource(streamUrl, { withCredentials: true });
      eventSource.onopen = () => {
        consecutiveErrors = 0;
        callbacks.onConnectionIssue?.(null);
        stopFallbackPolling();
      };
      eventSource.addEventListener('room', (evt) => {
        if (closed) return;
        consecutiveErrors = 0;
        callbacks.onConnectionIssue?.(null);
        stopFallbackPolling();
        try {
          const data = JSON.parse((evt as MessageEvent<string>).data) as {
            ok?: boolean;
            kicked?: boolean;
            room?: ScrollaRoom;
            serverNow?: string;
          };
          if (data.kicked) {
            callbacks.onKicked?.();
            return;
          }
          if (data.ok && data.room) {
            callbacks.onRoom(data.room, parseServerNow(data.serverNow));
          }
        } catch {
          // Ignore malformed SSE payload
        }
      });
      eventSource.addEventListener('room_deleted', () => {
        if (closed) return;
        stopFallbackPolling();
        eventSource?.close();
        callbacks.onConnectionIssue?.('not_found');
        callbacks.onDeleted?.();
      });
      eventSource.onerror = () => {
        if (closed) return;
        startFallbackPolling();
      };
    } catch {
      startFallbackPolling();
    }
  } else {
    startFallbackPolling();
  }

  return () => {
    closed = true;
    stopFallbackPolling();
    callbacks.onConnectionIssue?.(null);
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
  };
}

export async function fetchPublicScrollaRooms(options?: {
  mode?: '1v1' | 'arena';
  category?: string;
  limit?: number;
}): Promise<{ ok: boolean; rooms: ScrollaRoom[]; serverNowMs?: number }> {
  try {
    const params = new URLSearchParams({ public: 'true' });
    if (options?.mode) params.set('mode', options.mode);
    if (options?.category && options.category !== 'all') params.set('category', options.category);
    if (options?.limit) params.set('limit', String(options.limit));
    const res = await clientFetch(`/api/duels?${params.toString()}`, {
      cache: 'no-store',
      credentials: 'same-origin',
      timeoutMs: CLIENT_FETCH_TIMEOUTS.default,
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      rooms?: ScrollaRoom[];
      serverNow?: string;
    };
    return {
      ok: Boolean(res.ok && json.ok),
      rooms: Array.isArray(json.rooms) ? json.rooms : [],
      serverNowMs: parseServerNow(json.serverNow),
    };
  } catch {
    return { ok: false, rooms: [] };
  }
}

export async function fetchDuelMatchHistory(
  playerId?: string,
  limit = 15
): Promise<{ ok: boolean; history: DuelMatchHistoryRecord[] }> {
  try {
    const params = new URLSearchParams({ limit: String(limit) });
    if (playerId) params.set('playerId', playerId);
    const res = await clientFetch(`/api/duels/history?${params.toString()}`, {
      cache: 'no-store',
      credentials: 'same-origin',
      timeoutMs: CLIENT_FETCH_TIMEOUTS.default,
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      history?: DuelMatchHistoryRecord[];
    };
    return {
      ok: Boolean(res.ok && json.ok),
      history: Array.isArray(json.history) ? json.history : [],
    };
  } catch {
    return { ok: false, history: [] };
  }
}

async function postScrollaAction(
  code: string,
  payload: Record<string, unknown>
): Promise<ScrollaApiResult> {
  const cleanCode = normalizeRoomCode(code);
  if (cleanCode.length !== 6) {
    return { ok: false, error: 'invalid_code', status: 400 };
  }
  try {
    const res = await clientFetch(`/api/duels/${encodeURIComponent(cleanCode)}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      timeoutMs: CLIENT_FETCH_TIMEOUTS.duelAction,
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      room?: ScrollaRoom | null;
      serverNow?: string;
      error?: string;
    };
    return {
      ok: Boolean(res.ok && json.ok && json.room),
      room: json.room ?? undefined,
      serverNowMs: parseServerNow(json.serverNow),
      error: json.error,
      status: res.status,
      retryAfterMs: res.status === 429 ? parseRetryAfterMs(res.headers.get('Retry-After')) : null,
    };
  } catch (error) {
    if (isFetchAbortError(error)) {
      return { ok: false, error: 'aborted', aborted: true };
    }
    if (isFetchTimeoutError(error)) {
      return { ok: false, error: 'timeout', timedOut: true };
    }
    return { ok: false, error: 'network_error' };
  }
}

export function joinScrollaRoom(
  code: string,
  params: { playerId: string; name: string; emoji?: string }
): Promise<ScrollaApiResult> {
  return postScrollaAction(code, { action: 'join', ...params });
}

export function setSelfScrollaReady(
  code: string,
  playerId: string,
  ready: boolean
): Promise<ScrollaApiResult> {
  return postScrollaAction(code, { action: 'ready', playerId, ready });
}

export function kickScrollaPlayer(
  code: string,
  hostId: string,
  targetPlayerId: string
): Promise<ScrollaApiResult> {
  return postScrollaAction(code, { action: 'kick', playerId: hostId, targetPlayerId });
}

export function startScrollaRoom(
  code: string,
  hostId: string
): Promise<ScrollaApiResult> {
  return postScrollaAction(code, { action: 'start', playerId: hostId });
}

export function completeScrollaRoom(
  code: string,
  playerId: string,
  _score: number,
  options?: {
    elapsedSec?: number;
    selectedOptionIndices?: (number | null)[];
    lang?: Language;
  }
): Promise<ScrollaApiResult> {
  return postScrollaAction(code, {
    action: 'complete',
    playerId,
    ...(options?.elapsedSec !== undefined ? { elapsedSec: options.elapsedSec } : {}),
    ...(options?.selectedOptionIndices !== undefined
      ? { selectedOptionIndices: options.selectedOptionIndices }
      : {}),
    ...(options?.lang ? { lang: options.lang } : {}),
  });
}

export function sendScrollaReaction(
  code: string,
  playerId: string,
  gif: { url: string; title?: string }
): Promise<ScrollaApiResult> {
  return postScrollaAction(code, {
    action: 'reaction',
    playerId,
    gifUrl: gif.url,
    ...(gif.title ? { title: gif.title } : {}),
  });
}

export async function leaveScrollaRoom(code: string, playerId: string): Promise<void> {
  await postScrollaAction(code, { action: 'leave', playerId });
}
