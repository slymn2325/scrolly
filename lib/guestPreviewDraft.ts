import type { StoryDraft } from '@/types/story';

const GUEST_PREVIEW_STORAGE_KEY = 'scrolly_pending_guest_story_draft_v1';
const DRAFT_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

interface StoredGuestDraftEnvelope {
  draft: StoryDraft;
  savedAt: number;
}

export function savePendingGuestDraft(draft: StoryDraft): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: StoredGuestDraftEnvelope = {
      draft,
      savedAt: Date.now(),
    };
    window.sessionStorage.setItem(GUEST_PREVIEW_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private-browsing errors
  }
}

export function consumePendingGuestDraft(): StoryDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(GUEST_PREVIEW_STORAGE_KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(GUEST_PREVIEW_STORAGE_KEY);

    const parsed = JSON.parse(raw) as Partial<StoredGuestDraftEnvelope> | null;
    if (!parsed || typeof parsed !== 'object' || !parsed.draft) return null;

    if (typeof parsed.savedAt === 'number' && Date.now() - parsed.savedAt > DRAFT_TTL_MS) {
      return null;
    }

    const draft = parsed.draft;
    if (
      typeof draft.title !== 'string' ||
      !draft.title.trim() ||
      !Array.isArray(draft.cards) ||
      draft.cards.length === 0
    ) {
      return null;
    }

    return {
      title: draft.title,
      sourceUrl: typeof draft.sourceUrl === 'string' ? draft.sourceUrl : null,
      language: draft.language === 'en' ? 'en' : 'tr',
      cards: draft.cards,
      ...(draft.ctaConfig ? { ctaConfig: draft.ctaConfig } : {}),
    };
  } catch {
    return null;
  }
}
