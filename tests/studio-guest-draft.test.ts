import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  clearStudioGuestDraft,
  isStudioGuestModeActive,
  loadStudioGuestDraft,
  saveStudioGuestDraft,
  setStudioGuestModeActive,
  STUDIO_GUEST_DRAFT_MAX_BYTES,
  STUDIO_GUEST_DRAFT_STORAGE_KEY,
} from '../lib/studioGuestDraft.ts';
import { DEFAULT_STORY_THEME, LANDING_DEMO_CARDS } from '../types/story.ts';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
  };
}

function createThrowingStorage() {
  return {
    getItem() {
      throw new Error('SecurityError: storage blocked');
    },
    setItem() {
      throw new Error('QuotaExceededError');
    },
    removeItem() {
      throw new Error('SecurityError: storage blocked');
    },
  };
}

describe('studioGuestDraft storage helper', () => {
  it('saves, loads, and clears a guest draft cleanly', () => {
    const storage = createMemoryStorage();
    const cards = LANDING_DEMO_CARDS.en.map((card, idx) =>
      idx === 0 ? { ...card, headline: 'Custom Edited Venus Headline', gradientId: 'emerald-noir' } : card
    );

    const saved = saveStudioGuestDraft(
      {
        title: 'My Custom Draft',
        sourceUrl: 'https://science.nasa.gov/venus/',
        language: 'en',
        theme: { ...DEFAULT_STORY_THEME, mode: 'light' },
        cards,
        selectedCardId: cards[0].id,
      },
      storage
    );

    assert.equal(saved, true);
    const loaded = loadStudioGuestDraft(storage);
    assert.ok(loaded);
    assert.equal(loaded.title, 'My Custom Draft');
    assert.equal(loaded.language, 'en');
    assert.equal(loaded.theme.mode, 'light');
    assert.equal(loaded.cards.length, 3);
    assert.equal(loaded.cards[0].headline, 'Custom Edited Venus Headline');
    assert.equal(loaded.cards[0].gradientId, 'emerald-noir');

    clearStudioGuestDraft(storage);
    assert.equal(loadStudioGuestDraft(storage), null);
  });

  it('rejects oversized payloads above safe browser storage limit', () => {
    const storage = createMemoryStorage();
    storage.setItem(STUDIO_GUEST_DRAFT_STORAGE_KEY, 'x'.repeat(STUDIO_GUEST_DRAFT_MAX_BYTES + 10));
    assert.equal(loadStudioGuestDraft(storage), null);
  });

  it('returns null for malformed JSON or empty cards', () => {
    const storage = createMemoryStorage();
    storage.setItem(STUDIO_GUEST_DRAFT_STORAGE_KEY, '{invalid-json');
    assert.equal(loadStudioGuestDraft(storage), null);

    storage.setItem(
      STUDIO_GUEST_DRAFT_STORAGE_KEY,
      JSON.stringify({ version: 1, title: 'Empty', language: 'en', cards: [] })
    );
    assert.equal(loadStudioGuestDraft(storage), null);
  });

  it('degrades safely when storage throws (e.g. private browsing)', () => {
    const throwing = createThrowingStorage();
    const cards = LANDING_DEMO_CARDS.tr.slice(0, 1);

    assert.equal(
      saveStudioGuestDraft(
        {
          title: 'Private draft',
          sourceUrl: '',
          language: 'tr',
          theme: DEFAULT_STORY_THEME,
          cards,
          selectedCardId: cards[0].id,
        },
        throwing
      ),
      false
    );
    assert.equal(loadStudioGuestDraft(throwing), null);
    assert.doesNotThrow(() => clearStudioGuestDraft(throwing));
    assert.equal(isStudioGuestModeActive(throwing), false);
    assert.doesNotThrow(() => setStudioGuestModeActive(true, throwing));
  });

  it('persists and clears guest mode active flag', () => {
    const storage = createMemoryStorage();
    assert.equal(isStudioGuestModeActive(storage), false);

    setStudioGuestModeActive(true, storage);
    assert.equal(isStudioGuestModeActive(storage), true);

    setStudioGuestModeActive(false, storage);
    assert.equal(isStudioGuestModeActive(storage), false);
  });
});
