import type { StoryLanguage } from '@/types/story';
import type { StudioDraftSnapshot } from './studioDraftReducer';

export const STUDIO_DRAFT_STORAGE_PREFIX = 'scrolly_studio_draft_v1';
export const MAX_STUDIO_DRAFT_BYTES = 250 * 1024;

export interface StoredStudioDraft {
  version: 1;
  savedAt: number;
  language: StoryLanguage;
  draft: StudioDraftSnapshot;
}

export interface SaveStudioDraftResult {
  ok: boolean;
  bytes?: number;
  reason?: 'unavailable' | 'too_large' | 'quota_or_storage_error';
}

export function getStudioDraftStorageKey(
  userId: string,
  editingStoryId: string | null
): string {
  const safeUser = (userId || 'anon').trim() || 'anon';
  const safeStory = editingStoryId && editingStoryId.trim() ? editingStoryId.trim() : 'new';
  return `${STUDIO_DRAFT_STORAGE_PREFIX}:${safeUser}:${safeStory}`;
}

function getUtf8ByteLength(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).byteLength;
  }
  return str.length * 2;
}

function sanitizeDraftForStorage(
  draft: StudioDraftSnapshot,
  stripMediaAlternatives: boolean
): StudioDraftSnapshot {
  return {
    title: draft.title,
    sourceUrl: draft.sourceUrl,
    theme: { ...draft.theme },
    ctaConfig: { ...draft.ctaConfig },
    brandTheme: { ...draft.brandTheme },
    isPublic: Boolean(draft.isPublic),
    allowEmbed: Boolean(draft.allowEmbed),
    allowedDomainsInput: draft.allowedDomainsInput,
    selectedCardId: draft.selectedCardId,
    cards: draft.cards.map((card) => {
      if (!stripMediaAlternatives) {
        return { ...card, options: [...card.options] };
      }
      const { mediaAlternatives: _omitted, ...rest } = card;
      return { ...rest, options: [...card.options] };
    }),
  };
}

function isValidStoredDraft(value: unknown): value is StoredStudioDraft {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<StoredStudioDraft>;
  if (record.version !== 1) return false;
  if (typeof record.savedAt !== 'number' || !Number.isFinite(record.savedAt)) return false;
  if (record.language !== 'tr' && record.language !== 'en') return false;
  if (!record.draft || typeof record.draft !== 'object') return false;
  const draft = record.draft as Partial<StudioDraftSnapshot>;
  if (typeof draft.title !== 'string') return false;
  if (!Array.isArray(draft.cards) || draft.cards.length === 0) return false;
  if (!draft.theme || typeof draft.theme !== 'object') return false;
  if (!draft.ctaConfig || typeof draft.ctaConfig !== 'object') return false;
  if (!draft.brandTheme || typeof draft.brandTheme !== 'object') return false;
  return true;
}

function resolveStorage(customStorage?: Storage | null): Storage | null {
  if (customStorage !== undefined) return customStorage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function saveStudioDraft(
  key: string,
  payload: StoredStudioDraft,
  customStorage?: Storage | null
): SaveStudioDraftResult {
  const storage = resolveStorage(customStorage);
  if (!storage) {
    return { ok: false, reason: 'unavailable' };
  }

  let serialized = JSON.stringify({
    version: 1 as const,
    savedAt: payload.savedAt,
    language: payload.language,
    draft: sanitizeDraftForStorage(payload.draft, false),
  });
  let bytes = getUtf8ByteLength(serialized);

  if (bytes > MAX_STUDIO_DRAFT_BYTES) {
    serialized = JSON.stringify({
      version: 1 as const,
      savedAt: payload.savedAt,
      language: payload.language,
      draft: sanitizeDraftForStorage(payload.draft, true),
    });
    bytes = getUtf8ByteLength(serialized);
  }

  if (bytes > MAX_STUDIO_DRAFT_BYTES) {
    return { ok: false, bytes, reason: 'too_large' };
  }

  try {
    storage.setItem(key, serialized);
    return { ok: true, bytes };
  } catch {
    return { ok: false, bytes, reason: 'quota_or_storage_error' };
  }
}

export function loadStudioDraft(
  key: string,
  customStorage?: Storage | null
): StoredStudioDraft | null {
  const storage = resolveStorage(customStorage);
  if (!storage) return null;

  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isValidStoredDraft(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearStudioDraft(
  key: string,
  customStorage?: Storage | null
): boolean {
  const storage = resolveStorage(customStorage);
  if (!storage) return false;

  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function formatDraftSavedAgo(
  savedAt: number,
  lang: StoryLanguage,
  now = Date.now()
): string {
  const diffSec = Math.max(0, Math.floor((now - savedAt) / 1000));
  if (diffSec < 45) {
    return lang === 'tr' ? 'az önce' : 'just now';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return lang === 'tr' ? `${diffMin} dk önce` : `${diffMin} min ago`;
  }
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    return lang === 'tr'
      ? `${diffHours} sa önce`
      : `${diffHours} ${diffHours === 1 ? 'hr' : 'hrs'} ago`;
  }
  const diffDays = Math.floor(diffHours / 24);
  return lang === 'tr'
    ? `${diffDays} gün önce`
    : `${diffDays} ${diffDays === 1 ? 'day' : 'days'} ago`;
}
