import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createInitialStudioDraftHistory,
  isDraftDirty,
  MAX_HISTORY_DEPTH,
  studioDraftReducer,
  TYPING_COALESCE_MS,
  type StudioDraftSnapshot,
} from '../lib/studioDraftReducer.ts';
import {
  clearStudioDraft,
  formatDraftSavedAgo,
  getStudioDraftStorageKey,
  loadStudioDraft,
  MAX_STUDIO_DRAFT_BYTES,
  saveStudioDraft,
  type StoredStudioDraft,
} from '../lib/studioDraftStorage.ts';

function makeSampleSnapshot(overrides: Partial<StudioDraftSnapshot> = {}): StudioDraftSnapshot {
  return {
    title: 'Cosmic Time & Ocean Biology',
    sourceUrl: 'https://science.nasa.gov/venus/',
    theme: {
      mode: 'dark',
      accent: '#4F46E5',
      surfaceStyle: 'glass',
      overlayOpacity: 58,
      textAlign: 'left',
      fontStyle: 'modern',
    },
    ctaConfig: {
      enabled: false,
      type: 'link',
      label: 'Join Newsletter',
      url: '',
      placeholder: 'you@example.com',
      successMessage: 'Thanks for subscribing!',
    },
    brandTheme: {
      brandName: '',
      logoUrl: '',
      hideBranding: false,
    },
    isPublic: true,
    allowEmbed: true,
    allowedDomainsInput: '',
    cards: [
      {
        id: 'card-1',
        headline: 'A Day on Venus Lasts Longer Than Its Year',
        body: 'Venus takes 243 Earth days to rotate once on its axis.',
        question: 'How long is 1 Venusian day?',
        options: ['243 Earth days', '24 hours'],
        correctIndex: 0,
        sourceLabel: 'NASA',
        mediaUrl: '',
        gradientId: 'cosmic-plum',
        quizEnabled: true,
      },
      {
        id: 'card-2',
        headline: 'Ocean Plankton Generate 50-80% of Oxygen',
        body: 'Phytoplankton supply more oxygen than every rainforest combined.',
        question: 'Which ocean organisms produce most oxygen?',
        options: ['Phytoplankton', 'Coral reefs'],
        correctIndex: 0,
        sourceLabel: 'NOAA',
        mediaUrl: '',
        gradientId: 'deep-ocean',
        quizEnabled: true,
      },
    ],
    selectedCardId: 'card-1',
    ...overrides,
  };
}

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  public throwOnSet = false;
  public throwOnGet = false;

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    if (this.throwOnGet) throw new Error('Storage disabled');
    return this.map.has(key) ? (this.map.get(key) ?? null) : null;
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    if (this.throwOnSet) throw new DOMException('Quota exceeded', 'QuotaExceededError');
    this.map.set(key, value);
  }
}

test('reducer tracks undo/redo and restores deleted card at original index with focus', () => {
  const initial = createInitialStudioDraftHistory(makeSampleSnapshot());
  assert.equal(isDraftDirty(initial), false);
  assert.equal(initial.past.length, 0);

  // Selecting card-2 does not pollute history or dirty state
  const selected = studioDraftReducer(initial, { type: 'SELECT_CARD', cardId: 'card-2' });
  assert.equal(selected.present.selectedCardId, 'card-2');
  assert.equal(selected.past.length, 0);
  assert.equal(isDraftDirty(selected), false);

  // Delete card-2 (index 1)
  const afterDelete = studioDraftReducer(selected, {
    type: 'UPDATE_DRAFT',
    updater: (draft) => ({
      ...draft,
      cards: draft.cards.filter((_, i) => i !== 1),
      selectedCardId: draft.cards[0].id,
    }),
    timestamp: 1000,
  });
  assert.equal(afterDelete.present.cards.length, 1);
  assert.equal(afterDelete.present.selectedCardId, 'card-1');
  assert.equal(afterDelete.past.length, 1);
  assert.equal(isDraftDirty(afterDelete), true);

  // Undo restores card-2 at index 1 and restores selectedCardId to card-2
  const undone = studioDraftReducer(afterDelete, { type: 'UNDO' });
  assert.equal(undone.present.cards.length, 2);
  assert.equal(undone.present.cards[1].id, 'card-2');
  assert.equal(undone.present.selectedCardId, 'card-2');
  assert.equal(undone.future.length, 1);
  assert.equal(isDraftDirty(undone), false);

  // Redo deletes card-2 again
  const redone = studioDraftReducer(undone, { type: 'REDO' });
  assert.equal(redone.present.cards.length, 1);
  assert.equal(redone.present.selectedCardId, 'card-1');
  assert.equal(isDraftDirty(redone), true);
});

test('reducer coalesces rapid typing within 600ms on the same field into one undo step', () => {
  let state = createInitialStudioDraftHistory(makeSampleSnapshot());

  // First keystroke at t=1000 creates 1 history entry
  state = studioDraftReducer(state, {
    type: 'UPDATE_DRAFT',
    coalesceKey: 'draft:title',
    timestamp: 1000,
    updater: (d) => ({ ...d, title: 'New T' }),
  });
  assert.equal(state.past.length, 1);

  // Rapid keystrokes within 600ms coalesce into the same entry
  state = studioDraftReducer(state, {
    type: 'UPDATE_DRAFT',
    coalesceKey: 'draft:title',
    timestamp: 1200,
    updater: (d) => ({ ...d, title: 'New Ti' }),
  });
  state = studioDraftReducer(state, {
    type: 'UPDATE_DRAFT',
    coalesceKey: 'draft:title',
    timestamp: 1500,
    updater: (d) => ({ ...d, title: 'New Title' }),
  });
  assert.equal(state.past.length, 1);
  assert.equal(state.present.title, 'New Title');

  // After >600ms pause, next edit creates a new history entry
  state = studioDraftReducer(state, {
    type: 'UPDATE_DRAFT',
    coalesceKey: 'draft:title',
    timestamp: 1500 + TYPING_COALESCE_MS + 50,
    updater: (d) => ({ ...d, title: 'New Title v2' }),
  });
  assert.equal(state.past.length, 2);

  // Undo restores 'New Title', second undo restores original title
  state = studioDraftReducer(state, { type: 'UNDO' });
  assert.equal(state.present.title, 'New Title');
  state = studioDraftReducer(state, { type: 'UNDO' });
  assert.equal(state.present.title, 'Cosmic Time & Ocean Biology');
});

test('reducer bounds history stack to 50 snapshots and supports MARK_CLEAN', () => {
  let state = createInitialStudioDraftHistory(makeSampleSnapshot());
  for (let i = 1; i <= 65; i += 1) {
    state = studioDraftReducer(state, {
      type: 'UPDATE_DRAFT',
      timestamp: i * 1000,
      updater: (d) => ({ ...d, title: `Title ${i}` }),
    });
  }

  assert.equal(state.past.length, MAX_HISTORY_DEPTH);
  assert.equal(state.present.title, 'Title 65');
  assert.equal(isDraftDirty(state), true);

  const cleaned = studioDraftReducer(state, { type: 'MARK_CLEAN' });
  assert.equal(isDraftDirty(cleaned), false);
});

test('localStorage key format, save/load/clear, size cap, and error handling work gracefully', () => {
  assert.equal(
    getStudioDraftStorageKey('user-42', null),
    'scrolly_studio_draft_v1:user-42:new'
  );
  assert.equal(
    getStudioDraftStorageKey('user-42', 'story-99'),
    'scrolly_studio_draft_v1:user-42:story-99'
  );

  const storage = new MemoryStorage();
  const key = getStudioDraftStorageKey('user-42', null);
  const payload: StoredStudioDraft = {
    version: 1,
    savedAt: 1_700_000_000_000,
    language: 'en',
    draft: makeSampleSnapshot({ title: 'Saved Draft Title' }),
  };

  const saved = saveStudioDraft(key, payload, storage);
  assert.equal(saved.ok, true);
  assert.ok((saved.bytes ?? 0) < MAX_STUDIO_DRAFT_BYTES);

  const loaded = loadStudioDraft(key, storage);
  assert.ok(loaded);
  assert.equal(loaded.draft.title, 'Saved Draft Title');
  assert.equal(loaded.draft.cards.length, 2);

  // Clear removes entry
  assert.equal(clearStudioDraft(key, storage), true);
  assert.equal(loadStudioDraft(key, storage), null);

  // Quota error does not throw
  storage.throwOnSet = true;
  const quotaRes = saveStudioDraft(key, payload, storage);
  assert.equal(quotaRes.ok, false);
  assert.equal(quotaRes.reason, 'quota_or_storage_error');

  // Disabled storage (null) does not throw
  const nullRes = saveStudioDraft(key, payload, null);
  assert.equal(nullRes.ok, false);
  assert.equal(nullRes.reason, 'unavailable');

  // Oversized payload > 250 KB is rejected gracefully
  storage.throwOnSet = false;
  const hugePayload: StoredStudioDraft = {
    ...payload,
    draft: makeSampleSnapshot({
      title: 'X'.repeat(MAX_STUDIO_DRAFT_BYTES + 1024),
    }),
  };
  const hugeRes = saveStudioDraft(key, hugePayload, storage);
  assert.equal(hugeRes.ok, false);
  assert.equal(hugeRes.reason, 'too_large');

  // Corrupted JSON returns null safely
  storage.setItem(key, '{bad json');
  assert.equal(loadStudioDraft(key, storage), null);
});

test('formatDraftSavedAgo formats relative timestamps in English and Turkish', () => {
  const now = 1_700_000_000_000;
  assert.equal(formatDraftSavedAgo(now - 10_000, 'en', now), 'just now');
  assert.equal(formatDraftSavedAgo(now - 10_000, 'tr', now), 'az önce');
  assert.equal(formatDraftSavedAgo(now - 120_000, 'en', now), '2 min ago');
  assert.equal(formatDraftSavedAgo(now - 120_000, 'tr', now), '2 dk önce');
  assert.equal(formatDraftSavedAgo(now - 7_200_000, 'en', now), '2 hrs ago');
  assert.equal(formatDraftSavedAgo(now - 7_200_000, 'tr', now), '2 sa önce');
});
