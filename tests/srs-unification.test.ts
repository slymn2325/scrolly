import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const loaderSource = `
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = ${JSON.stringify(root)};

function tryResolveTsFile(basePath) {
  const candidates = [
    basePath,
    basePath + '.ts',
    basePath + '.tsx',
    path.join(basePath, 'index.ts'),
    path.join(basePath, 'index.tsx'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return pathToFileURL(candidate).href;
    }
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) {
    const target = path.resolve(root, specifier.slice(2));
    const resolved = tryResolveTsFile(target);
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
    const parentDir = path.dirname(new URL(context.parentURL).pathname.replace(/^\\/([A-Za-z]:)/, '$1'));
    const target = path.resolve(parentDir, specifier);
    const resolved = tryResolveTsFile(target);
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`);

const { computeSm2NextState, SRS_INTERVAL_LADDER } = await import('../lib/srs.ts');
const {
  getDueLocalSrsItems,
  loadLocalSrsQueue,
  recordLocalSrsReview,
  recordSrsReviewAndSync,
  SRS_UPDATED_EVENT,
} = await import('../utils/srsQueue.ts');

function createMockWindow() {
  const store = new Map<string, string>();
  const dispatched: Array<{ type: string; detail: unknown }> = [];
  const listeners = new Map<string, Set<(event: Event) => void>>();

  const mockWindow = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, String(value));
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => {
        store.clear();
      },
    },
    dispatchEvent: (event: Event) => {
      dispatched.push({
        type: event.type,
        detail: (event as CustomEvent).detail,
      });
      const set = listeners.get(event.type);
      if (set) {
        for (const fn of set) fn(event);
      }
      return true;
    },
    addEventListener: (type: string, fn: (event: Event) => void) => {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener: (type: string, fn: (event: Event) => void) => {
      listeners.get(type)?.delete(fn);
    },
  };

  return { mockWindow, store, dispatched };
}

test('computeSm2NextState follows the [1, 3, 7, 21] day ladder and resets on miss', () => {
  assert.deepEqual([...SRS_INTERVAL_LADDER], [1, 3, 7, 21]);
  const baseNow = new Date('2026-12-09T12:00:00.000Z');

  let state = computeSm2NextState({ itemType: 'vocab', itemId: 'vocab-1' }, 4, baseNow);
  assert.equal(state.repetitions, 1);
  assert.equal(state.intervalDays, 1);

  state = computeSm2NextState(state, 4, baseNow);
  assert.equal(state.repetitions, 2);
  assert.equal(state.intervalDays, 3);

  state = computeSm2NextState(state, 4, baseNow);
  assert.equal(state.repetitions, 3);
  assert.equal(state.intervalDays, 7);

  state = computeSm2NextState(state, 4, baseNow);
  assert.equal(state.repetitions, 4);
  assert.equal(state.intervalDays, 21);

  // Mature card scales by easeFactor
  const mature = computeSm2NextState(state, 5, baseNow);
  assert.equal(mature.repetitions, 5);
  assert.ok(mature.intervalDays >= 21);

  // Miss resets repetitions to 0 and intervalDays to 1
  const missed = computeSm2NextState(mature, 1, baseNow);
  assert.equal(missed.repetitions, 0);
  assert.equal(missed.intervalDays, 1);
  assert.equal(
    missed.nextReviewAt,
    new Date(baseNow.getTime() + 24 * 60 * 60 * 1000).toISOString()
  );
});

test('recordLocalSrsReview and recordSrsReviewAndSync match computeSm2NextState across qualities 1, 3, 4, 5', async () => {
  const { mockWindow, dispatched } = createMockWindow();
  const prevWindow = globalThis.window;
  const prevFetch = globalThis.fetch;

  Object.defineProperty(globalThis, 'window', {
    value: mockWindow,
    configurable: true,
    writable: true,
  });

  const postedBodies: Array<Record<string, unknown>> = [];
  globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
    if (init?.body && typeof init.body === 'string') {
      postedBodies.push(JSON.parse(init.body) as Record<string, unknown>);
    }
    return new Response(JSON.stringify({ ok: false }), { status: 503 });
  }) as typeof fetch;

  try {
    const fixedNow = new Date('2026-12-09T12:00:00.000Z');
    for (const quality of [1, 3, 4, 5] as const) {
      mockWindow.localStorage.clear();
      const itemId = `vocab-parity-q${quality}`;
      const expected = computeSm2NextState({ itemType: 'vocab', itemId }, quality, fixedNow);
      const actual = recordLocalSrsReview('vocab', itemId, quality, fixedNow);

      assert.equal(actual.intervalDays, expected.intervalDays);
      assert.equal(actual.repetitions, expected.repetitions);
      assert.equal(actual.easeFactor, expected.easeFactor);
      assert.equal(actual.nextReviewAt, expected.nextReviewAt);
    }

    // Verify recordSrsReviewAndSync persists locally, dispatches SRS_UPDATED_EVENT, and posts to /api/srs
    mockWindow.localStorage.clear();
    dispatched.length = 0;
    postedBodies.length = 0;

    const synced = await recordSrsReviewAndSync('vocab', 'vocab-sync-1', 1);
    assert.equal(synced.repetitions, 0);
    assert.equal(synced.intervalDays, 1);
    assert.ok(
      dispatched.some((e) => e.type === SRS_UPDATED_EVENT),
      'Expected SRS_UPDATED_EVENT to be dispatched'
    );
    assert.equal(postedBodies.length, 1);
    assert.equal(postedBodies[0].itemType, 'vocab');
    assert.equal(postedBodies[0].itemId, 'vocab-sync-1');
    assert.equal(postedBodies[0].quality, 1);

    // Missed card (repetitions === 0) appears immediately in getDueLocalSrsItems()
    const dueAfterMiss = getDueLocalSrsItems();
    assert.equal(dueAfterMiss.length, 1);
    assert.equal(dueAfterMiss[0].itemId, 'vocab-sync-1');

    // Answering correctly (quality 4) clears it from due queue immediately
    const afterCorrect = await recordSrsReviewAndSync('vocab', 'vocab-sync-1', 4);
    assert.equal(afterCorrect.repetitions, 1);
    assert.equal(afterCorrect.intervalDays, 1);
    assert.equal(getDueLocalSrsItems().length, 0);
    assert.equal(loadLocalSrsQueue().length, 1);
  } finally {
    Object.defineProperty(globalThis, 'window', {
      value: prevWindow,
      configurable: true,
      writable: true,
    });
    globalThis.fetch = prevFetch;
  }
});

test('ClilWordDrawer, lib/db.ts, app/api/srs/route.ts, and TikTokFeed follow unified SM-2 architecture', () => {
  const clilSrc = fs.readFileSync(path.join(root, 'components/ClilWordDrawer.tsx'), 'utf8');
  assert.match(clilSrc, /recordSrsReviewAndSync\('vocab'/);
  assert.doesNotMatch(clilSrc, /q < 3 \? Date\.now\(\)/);

  const dbSrc = fs.readFileSync(path.join(root, 'lib/db.ts'), 'utf8');
  assert.match(dbSrc, /import \{ computeSm2NextState, normalizeSrsItemType \} from '@\/lib\/srs'/);
  assert.match(dbSrc, /const nextState = computeSm2NextState\(/);

  const apiSrc = fs.readFileSync(path.join(root, 'app/api/srs/route.ts'), 'utf8');
  assert.doesNotMatch(apiSrc, /UPDATE user_srs_queue/);

  const feedSrc = fs.readFileSync(path.join(root, 'components/TikTokFeed.tsx'), 'utf8');
  assert.match(feedSrc, /addEventListener\(SRS_UPDATED_EVENT/);
});
