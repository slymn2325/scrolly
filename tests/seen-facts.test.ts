import assert from 'node:assert/strict';
import test from 'node:test';
import {
  __resetSeenFactsCacheForTests,
  buildSeenLookup,
  clearSeenSlugsStorage,
  flushSeenRecordsToStorage,
  getFactSeenTimestamp,
  isFactSeen,
  loadSeenRecords,
  markFactSeenInStorage,
  mergeSeenIdsInStorage,
  SEEN_SLUGS_STORAGE_KEY,
  type SeenFactCandidate,
  type SeenFactRecord,
} from '../utils/seenFacts.ts';

interface MockEnv {
  store: Map<string, string>;
  getItemCalls: number;
  setItemCalls: number;
  removeItemCalls: number;
  dispatchWindowEvent: (type: string, event?: Record<string, unknown>) => void;
  dispatchDocumentEvent: (type: string, event?: Record<string, unknown>) => void;
  setVisibilityState: (state: 'visible' | 'hidden') => void;
  runIdleCallbacks: () => void;
  teardown: () => void;
}

function setupMockBrowserEnv(options?: {
  withRequestIdleCallback?: boolean;
  throwOnStorage?: boolean;
}): MockEnv {
  const store = new Map<string, string>();
  const windowListeners = new Map<string, Set<(event: unknown) => void>>();
  const documentListeners = new Map<string, Set<(event: unknown) => void>>();
  const idleCallbacks = new Map<number, () => void>();
  let nextIdleId = 1;
  let visibilityState: 'visible' | 'hidden' = 'visible';

  const env: MockEnv = {
    store,
    getItemCalls: 0,
    setItemCalls: 0,
    removeItemCalls: 0,
    dispatchWindowEvent(type, event = {}) {
      for (const fn of windowListeners.get(type) ?? []) {
        fn(event);
      }
    },
    dispatchDocumentEvent(type, event = {}) {
      for (const fn of documentListeners.get(type) ?? []) {
        fn(event);
      }
    },
    setVisibilityState(state) {
      visibilityState = state;
    },
    runIdleCallbacks() {
      const entries = Array.from(idleCallbacks.entries());
      idleCallbacks.clear();
      for (const [, cb] of entries) {
        cb();
      }
    },
    teardown() {
      __resetSeenFactsCacheForTests();
      delete (globalThis as Record<string, unknown>).window;
      delete (globalThis as Record<string, unknown>).document;
    },
  };

  const mockWindow: Record<string, unknown> = {
    localStorage: {
      getItem(key: string) {
        env.getItemCalls += 1;
        if (options?.throwOnStorage) throw new Error('Storage disabled');
        return store.get(key) ?? null;
      },
      setItem(key: string, value: string) {
        env.setItemCalls += 1;
        if (options?.throwOnStorage) throw new Error('QuotaExceededError');
        store.set(key, String(value));
      },
      removeItem(key: string) {
        env.removeItemCalls += 1;
        if (options?.throwOnStorage) throw new Error('Storage disabled');
        store.delete(key);
      },
    },
    addEventListener(type: string, fn: (event: unknown) => void) {
      if (!windowListeners.has(type)) windowListeners.set(type, new Set());
      windowListeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: (event: unknown) => void) {
      windowListeners.get(type)?.delete(fn);
    },
  };

  if (options?.withRequestIdleCallback) {
    mockWindow.requestIdleCallback = (cb: () => void) => {
      const id = nextIdleId++;
      idleCallbacks.set(id, cb);
      return id;
    };
    mockWindow.cancelIdleCallback = (id: number) => {
      idleCallbacks.delete(id);
    };
  }

  const mockDocument = {
    get visibilityState() {
      return visibilityState;
    },
    addEventListener(type: string, fn: (event: unknown) => void) {
      if (!documentListeners.has(type)) documentListeners.set(type, new Set());
      documentListeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: (event: unknown) => void) {
      documentListeners.get(type)?.delete(fn);
    },
  };

  (globalThis as Record<string, unknown>).window = mockWindow;
  (globalThis as Record<string, unknown>).document = mockDocument;
  __resetSeenFactsCacheForTests();
  return env;
}

test('regression: 5 consecutive buildSeenLookup calls after markFactSeenInStorage perform 0 localStorage.getItem and 0 synchronous setItem calls', () => {
  const env = setupMockBrowserEnv();
  try {
    const seed: SeenFactRecord[] = Array.from({ length: 2500 }, (_, i) => ({
      id: `fact-${i}`,
      slug: `slug-${i}`,
      enSlug: `en-slug-${i}`,
      trSlug: `tr-slug-${i}`,
      seenAt: 1000 + i,
    }));
    env.store.set(SEEN_SLUGS_STORAGE_KEY, JSON.stringify(seed));

    // Initial hydration reads localStorage once
    const initial = loadSeenRecords();
    assert.equal(initial.length, 2500);
    assert.equal(env.getItemCalls, 1);

    // Reset counters for steady-state swipe check
    env.getItemCalls = 0;
    env.setItemCalls = 0;

    const newFact: SeenFactCandidate = {
      id: 'fact-new-1',
      slug: 'slug-new-1',
      en: { slug: 'en-slug-new-1' },
      tr: { slug: 'tr-slug-new-1' },
    };
    const seenIds = ['fact-2499', 'fact-new-1'];

    markFactSeenInStorage(newFact);

    const lookups = [];
    for (let i = 0; i < 5; i += 1) {
      lookups.push(buildSeenLookup(seenIds));
    }

    assert.equal(env.getItemCalls, 0, 'Expected 0 localStorage.getItem calls during swipe');
    assert.equal(
      env.setItemCalls,
      0,
      'Expected 0 synchronous localStorage.setItem calls during swipe'
    );

    // All 5 calls share the exact memoized lookup object
    for (let i = 1; i < lookups.length; i += 1) {
      assert.strictEqual(lookups[i], lookups[0]);
    }
    assert.ok(isFactSeen(newFact, lookups[0].tokenSet));
  } finally {
    env.teardown();
  }
});

test('MAX_SEEN_RECORDS = 2500 eviction preserves oldest-to-newest order and exact JSON schema on flush', () => {
  const env = setupMockBrowserEnv();
  try {
    const seed: SeenFactRecord[] = Array.from({ length: 2500 }, (_, i) => ({
      id: `fact-${i}`,
      slug: `slug-${i}`,
      enSlug: `en-slug-${i}`,
      seenAt: 1000 + i,
    }));
    env.store.set(SEEN_SLUGS_STORAGE_KEY, JSON.stringify(seed));

    // Mark 3 new facts -> should evict fact-0, fact-1, fact-2
    for (let j = 0; j < 3; j += 1) {
      const updated = markFactSeenInStorage({
        id: `fact-extra-${j}`,
        slug: `slug-extra-${j}`,
        en: { slug: `en-extra-${j}` },
        tr: { slug: `tr-extra-${j}` },
      });
      assert.equal(updated.length, 2500);
    }

    const { tokenSet } = buildSeenLookup();
    assert.equal(tokenSet.has('fact-0'), false);
    assert.equal(tokenSet.has('fact-1'), false);
    assert.equal(tokenSet.has('fact-2'), false);
    assert.equal(tokenSet.has('fact-3'), true);
    assert.equal(tokenSet.has('fact-extra-2'), true);

    // Flush synchronously and verify persisted JSON
    flushSeenRecordsToStorage();
    assert.equal(env.setItemCalls, 1);

    const persisted = JSON.parse(env.store.get(SEEN_SLUGS_STORAGE_KEY)!) as SeenFactRecord[];
    assert.equal(persisted.length, 2500);
    assert.equal(persisted[0].id, 'fact-3');
    assert.equal(persisted[persisted.length - 1].id, 'fact-extra-2');
    assert.equal(persisted[persisted.length - 1].enSlug, 'en-extra-2');
    assert.equal(persisted[persisted.length - 1].trSlug, 'tr-extra-2');
    for (let i = 1; i < persisted.length; i += 1) {
      assert.ok(persisted[i].seenAt >= persisted[i - 1].seenAt);
    }
  } finally {
    env.teardown();
  }
});

test('visibilitychange (hidden) and pagehide flush pending writes synchronously', () => {
  const env = setupMockBrowserEnv();
  try {
    markFactSeenInStorage({ id: 'fact-vis-1', slug: 'slug-vis-1' });
    assert.equal(env.setItemCalls, 0);

    // Visible state should not flush
    env.setVisibilityState('visible');
    env.dispatchDocumentEvent('visibilitychange');
    assert.equal(env.setItemCalls, 0);

    // Hidden state flushes synchronously
    env.setVisibilityState('hidden');
    env.dispatchDocumentEvent('visibilitychange');
    assert.equal(env.setItemCalls, 1);
    const persisted1 = JSON.parse(env.store.get(SEEN_SLUGS_STORAGE_KEY)!) as SeenFactRecord[];
    assert.equal(persisted1.length, 1);
    assert.equal(persisted1[0].id, 'fact-vis-1');

    // Second hidden event when not dirty is a no-op
    env.dispatchDocumentEvent('visibilitychange');
    assert.equal(env.setItemCalls, 1);

    // pagehide flushes subsequent dirty writes synchronously
    markFactSeenInStorage({ id: 'fact-pagehide-2', slug: 'slug-pagehide-2' });
    assert.equal(env.setItemCalls, 1);
    env.dispatchWindowEvent('pagehide');
    assert.equal(env.setItemCalls, 2);
    const persisted2 = JSON.parse(env.store.get(SEEN_SLUGS_STORAGE_KEY)!) as SeenFactRecord[];
    assert.equal(persisted2.length, 2);
    assert.equal(persisted2[1].id, 'fact-pagehide-2');
  } finally {
    env.teardown();
  }
});

test('cross-tab window storage events invalidate and re-hydrate the cache on update and clear', () => {
  const env = setupMockBrowserEnv();
  try {
    env.store.set(
      SEEN_SLUGS_STORAGE_KEY,
      JSON.stringify([{ id: 'tab1-fact', slug: 'tab1-slug', seenAt: 100 }])
    );
    assert.equal(buildSeenLookup().tokenSet.has('tab1-fact'), true);

    // Simulate another tab writing a new record
    env.store.set(
      SEEN_SLUGS_STORAGE_KEY,
      JSON.stringify([
        { id: 'tab1-fact', slug: 'tab1-slug', seenAt: 100 },
        { id: 'tab2-fact', slug: 'tab2-slug', seenAt: 200 },
      ])
    );
    env.dispatchWindowEvent('storage', { key: SEEN_SLUGS_STORAGE_KEY });

    const lookupAfterUpdate = buildSeenLookup();
    assert.equal(lookupAfterUpdate.tokenSet.has('tab2-fact'), true);
    assert.equal(loadSeenRecords().length, 2);

    // Unrelated storage key does not trigger re-hydration
    const readsBefore = env.getItemCalls;
    env.dispatchWindowEvent('storage', { key: 'unrelated_key' });
    assert.equal(env.getItemCalls, readsBefore);

    // Simulate another tab removing the key
    env.store.delete(SEEN_SLUGS_STORAGE_KEY);
    env.dispatchWindowEvent('storage', { key: SEEN_SLUGS_STORAGE_KEY });
    assert.equal(loadSeenRecords().length, 0);
    assert.equal(buildSeenLookup().tokenSet.has('tab1-fact'), false);
  } finally {
    env.teardown();
  }
});

test('clearSeenSlugsStorage and mergeSeenIdsInStorage cancel pending timers and keep cache + localStorage strictly consistent', async () => {
  const env = setupMockBrowserEnv();
  try {
    // Queue a deferred write
    markFactSeenInStorage({ id: 'pending-fact', slug: 'pending-slug' });
    assert.equal(env.setItemCalls, 0);

    // clearSeenSlugsStorage cancels pending timer and clears both cache and storage immediately
    clearSeenSlugsStorage();
    assert.equal(env.removeItemCalls, 1);
    assert.equal(loadSeenRecords().length, 0);
    assert.equal(buildSeenLookup().tokenSet.has('pending-fact'), false);

    // Wait past debounce window to ensure cancelled timer does not resurrect cleared data
    await new Promise((resolve) => setTimeout(resolve, 550));
    assert.equal(env.setItemCalls, 0);
    assert.equal(env.store.has(SEEN_SLUGS_STORAGE_KEY), false);

    // mergeSeenIdsInStorage updates cache and writes synchronously
    const merged = mergeSeenIdsInStorage(['remote-1', 'remote-2', 'remote-1']);
    assert.equal(merged.length, 2);
    assert.equal(env.setItemCalls, 1);
    const persisted = JSON.parse(env.store.get(SEEN_SLUGS_STORAGE_KEY)!) as SeenFactRecord[];
    assert.deepEqual(
      persisted.map((r) => r.id),
      ['remote-1', 'remote-2']
    );
    assert.equal(buildSeenLookup().tokenSet.has('remote-2'), true);

    // Merging existing IDs after a dirty swipe flushes cleanly without duplicating
    markFactSeenInStorage({ id: 'local-3', slug: 'local-3' });
    const afterReMerge = mergeSeenIdsInStorage(['remote-1']);
    assert.equal(afterReMerge.length, 3);
    assert.equal(env.setItemCalls, 2);
  } finally {
    env.teardown();
  }
});

test('re-marking an existing fact deduplicates and moves it to newest timestamp', () => {
  const env = setupMockBrowserEnv();
  try {
    env.store.set(
      SEEN_SLUGS_STORAGE_KEY,
      JSON.stringify([
        { id: 'fact-a', slug: 'slug-a', enSlug: 'en-a', seenAt: 100 },
        { id: 'fact-b', slug: 'slug-b', enSlug: 'en-b', seenAt: 200 },
      ])
    );

    const beforeLookup = buildSeenLookup();
    assert.equal(
      getFactSeenTimestamp({ id: 'fact-a', slug: 'slug-a' }, beforeLookup.timestampByToken),
      100
    );

    markFactSeenInStorage({ id: 'fact-a', slug: 'slug-a', en: { slug: 'en-a' } });
    const records = loadSeenRecords();
    assert.equal(records.length, 2);
    assert.equal(records[0].id, 'fact-b');
    assert.equal(records[1].id, 'fact-a');
    assert.ok(records[1].seenAt > 200);

    const afterLookup = buildSeenLookup();
    assert.equal(
      getFactSeenTimestamp({ id: 'fact-a', slug: 'slug-a' }, afterLookup.timestampByToken),
      records[1].seenAt
    );
  } finally {
    env.teardown();
  }
});

test('SSR (no window) and private-mode storage errors never throw', () => {
  __resetSeenFactsCacheForTests();
  delete (globalThis as Record<string, unknown>).window;
  delete (globalThis as Record<string, unknown>).document;

  assert.deepEqual(loadSeenRecords(), []);
  const ssrLookup = buildSeenLookup(['ssr-id-1']);
  assert.equal(ssrLookup.tokenSet.has('ssr-id-1'), true);
  assert.deepEqual(markFactSeenInStorage({ id: 'ssr-fact' }), []);
  assert.doesNotThrow(() => clearSeenSlugsStorage());
  assert.deepEqual(mergeSeenIdsInStorage(['ssr-id-2']), []);

  // Private-mode storage throwing errors
  const env = setupMockBrowserEnv({ throwOnStorage: true });
  try {
    assert.deepEqual(loadSeenRecords(), []);
    assert.doesNotThrow(() => markFactSeenInStorage({ id: 'private-1', slug: 'private-1' }));
    assert.doesNotThrow(() => flushSeenRecordsToStorage());
    assert.doesNotThrow(() => clearSeenSlugsStorage());
    assert.doesNotThrow(() => mergeSeenIdsInStorage(['private-2']));
  } finally {
    env.teardown();
  }
});

test('buildSeenLookup shared tokenSet is not mutated across series checks', () => {
  const env = setupMockBrowserEnv();
  try {
    const seriesCards: SeenFactCandidate[] = [
      { id: 's1', slug: 'slug-s1' },
      { id: 's2', slug: 'slug-s2' },
      { id: 's3', slug: 'slug-s3' },
      { id: 's4', slug: 'slug-s4' },
      { id: 's5', slug: 'slug-s5' },
    ];
    // Mark first 4 cards seen; s5 is the active card not yet in storage
    for (let i = 0; i < 4; i += 1) {
      markFactSeenInStorage(seriesCards[i]);
    }

    const activeCard = seriesCards[4];
    const { tokenSet } = buildSeenLookup();
    assert.equal(tokenSet.has('s5'), false);

    const seenCount = seriesCards.filter(
      (card) => card.id === activeCard.id || isFactSeen(card, tokenSet)
    ).length;
    const isSeriesComplete = seriesCards.length >= 5 && seenCount >= seriesCards.length;

    assert.equal(seenCount, 5);
    assert.equal(isSeriesComplete, true);
    // Shared tokenSet must remain unmutated
    assert.equal(tokenSet.has('s5'), false);
  } finally {
    env.teardown();
  }
});

test('deferred flush coalesces rapid swipes and flushes once via requestIdleCallback after debounce', async () => {
  const env = setupMockBrowserEnv({ withRequestIdleCallback: true });
  try {
    markFactSeenInStorage({ id: 'rapid-1', slug: 'rapid-1' });
    markFactSeenInStorage({ id: 'rapid-2', slug: 'rapid-2' });
    markFactSeenInStorage({ id: 'rapid-3', slug: 'rapid-3' });
    assert.equal(env.setItemCalls, 0);

    // Wait for 500ms debounce timer to schedule idle callback
    await new Promise((resolve) => setTimeout(resolve, 550));
    // Still waiting for browser idle callback
    assert.equal(env.setItemCalls, 0);

    // Trigger idle callback -> single coalesced write
    env.runIdleCallbacks();
    assert.equal(env.setItemCalls, 1);

    const persisted = JSON.parse(env.store.get(SEEN_SLUGS_STORAGE_KEY)!) as SeenFactRecord[];
    assert.deepEqual(
      persisted.map((r) => r.id),
      ['rapid-1', 'rapid-2', 'rapid-3']
    );
  } finally {
    env.teardown();
  }
});
