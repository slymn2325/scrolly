import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearStudioGuestDraft,
  isStudioGuestModeActive,
  loadStudioGuestDraft,
  saveStudioGuestDraft,
  setStudioGuestModeActive,
  STUDIO_GUEST_DRAFT_KEY,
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

test('saves and loads guest draft with cards, theme, CTA config, and language', () => {
  const storage = createMemoryStorage();
  const cards = LANDING_DEMO_CARDS.en.slice(0, 2);

  const saved = saveStudioGuestDraft(
    {
      title: 'My Custom Guest Deck',
      sourceUrl: 'https://example.com/article',
      language: 'en',
      cards,
      theme: { ...DEFAULT_STORY_THEME, mode: 'light', surfaceStyle: 'solid' },
      ctaConfig: { enabled: true, type: 'link', label: 'Read more', url: 'https://example.com' },
      brandTheme: { brandName: 'Acme', logoUrl: '', hideBranding: false },
      isPublic: true,
      allowEmbed: true,
      allowedDomainsInput: 'example.com',
      selectedCardId: cards[1].id,
    },
    storage
  );

  assert.equal(saved, true);

  const loaded = loadStudioGuestDraft(storage);
  assert.ok(loaded);
  assert.equal(loaded.title, 'My Custom Guest Deck');
  assert.equal(loaded.language, 'en');
  assert.equal(loaded.cards.length, 2);
  assert.equal(loaded.theme.mode, 'light');
  assert.equal(loaded.theme.surfaceStyle, 'solid');
  assert.equal(loaded.ctaConfig.enabled, true);
  assert.equal(loaded.ctaConfig.label, 'Read more');
  assert.equal(loaded.selectedCardId, cards[1].id);

  clearStudioGuestDraft(storage);
  assert.equal(loadStudioGuestDraft(storage), null);
});

test('returns null for malformed or empty guest draft payloads', () => {
  const storage = createMemoryStorage();
  storage.setItem(STUDIO_GUEST_DRAFT_KEY, '{not-valid-json');
  assert.equal(loadStudioGuestDraft(storage), null);

  storage.setItem(STUDIO_GUEST_DRAFT_KEY, JSON.stringify({ title: 'No cards', cards: [] }));
  assert.equal(loadStudioGuestDraft(storage), null);
});

test('degrades safely when storage throws (e.g. private browsing)', () => {
  const throwing = createThrowingStorage();
  const cards = LANDING_DEMO_CARDS.tr.slice(0, 1);

  assert.equal(
    saveStudioGuestDraft(
      {
        title: 'Private draft',
        sourceUrl: '',
        language: 'tr',
        cards,
        theme: DEFAULT_STORY_THEME,
        ctaConfig: { enabled: false },
        brandTheme: {},
        isPublic: true,
        allowEmbed: true,
        allowedDomainsInput: '',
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

test('persists and clears guest mode active flag', () => {
  const storage = createMemoryStorage();
  assert.equal(isStudioGuestModeActive(storage), false);

  setStudioGuestModeActive(true, storage);
  assert.equal(isStudioGuestModeActive(storage), true);

  setStudioGuestModeActive(false, storage);
  assert.equal(isStudioGuestModeActive(storage), false);
});
