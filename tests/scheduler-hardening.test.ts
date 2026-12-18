import assert from 'node:assert/strict';
import test from 'node:test';
import type { Pool } from 'pg';
import './helpers/register-loader.mjs';
import {
  acquirePostgresCardGenerationLock,
  CARD_FAILURE_BACKOFF_BASE_MINUTES,
  loadDedupBaselinesFromDbAndSeed,
  releasePostgresCardGenerationLock,
  triggerSchedulerTickNonBlocking,
} from '@/lib/herokuCardScheduler';
import {
  acquirePostgresGifMatchingLock,
  releasePostgresGifMatchingLock,
} from '@/lib/serverGifMatcher';

interface MockSchedulerRow {
  is_generating_cards: boolean;
  card_lock_owner: string | null;
  card_generation_retry_after: string | null;
  card_generation_consecutive_failures: number;
  is_matching_gifs: boolean;
  gif_lock_owner: string | null;
}

function createSchedulerMockPool(state: MockSchedulerRow) {
  const queries: Array<{ sql: string; params: unknown[] }> = [];

  const pool = {
    query: async (sql: string, params: unknown[] = []) => {
      queries.push({ sql, params });

      if (sql.includes('to_regclass')) {
        return { rows: [{ facts_ready: true, scheduler_ready: true }], rowCount: 1 };
      }

      if (sql.includes('SET is_generating_cards = TRUE')) {
        const owner = String(params[1]);
        if (state.is_generating_cards) {
          return { rows: [], rowCount: 0 };
        }
        state.is_generating_cards = true;
        state.card_lock_owner = owner;
        return { rows: [{ id: 1 }], rowCount: 1 };
      }

      if (sql.includes('SET is_generating_cards = FALSE')) {
        const markCompleted = Boolean(params[0]);
        const owner = String(params[1]);
        if (state.card_lock_owner !== owner) {
          return { rows: [], rowCount: 0 };
        }
        state.is_generating_cards = false;
        state.card_lock_owner = null;
        if (markCompleted) {
          state.card_generation_consecutive_failures = 0;
          state.card_generation_retry_after = null;
        } else {
          state.card_generation_consecutive_failures += 1;
          state.card_generation_retry_after = new Date(
            Date.now() + CARD_FAILURE_BACKOFF_BASE_MINUTES * 60 * 1000
          ).toISOString();
        }
        return {
          rows: [{ card_generation_retry_after: state.card_generation_retry_after }],
          rowCount: 1,
        };
      }

      if (sql.includes('SET is_matching_gifs = TRUE')) {
        const owner = String(params[0]);
        if (state.is_matching_gifs) {
          return { rows: [], rowCount: 0 };
        }
        state.is_matching_gifs = true;
        state.gif_lock_owner = owner;
        return { rows: [{ id: 1 }], rowCount: 1 };
      }

      if (sql.includes('SET is_matching_gifs = FALSE')) {
        const owner = String(params[0]);
        if (state.gif_lock_owner !== owner) {
          return { rows: [], rowCount: 0 };
        }
        state.is_matching_gifs = false;
        state.gif_lock_owner = null;
        return { rows: [{ id: 1 }], rowCount: 1 };
      }

      if (sql.includes('FROM facts')) {
        return {
          rows: [
            {
              slug: 'scoped-space-fact',
              title_en: 'Scoped Space Fact',
              title_tr: 'Uzay Bilgisi',
              summary_en: 'Space summary',
              summary_tr: 'Uzay özeti',
            },
          ],
          rowCount: 1,
        };
      }

      if (sql.includes('FROM vocabulary_cards')) {
        return {
          rows: [{ word: 'ephemeral', target_lang: 'en', native_lang: 'tr' }],
          rowCount: 1,
        };
      }

      return { rows: [], rowCount: 0 };
    },
  } as unknown as Pool;

  return { pool, queries };
}

test('card and GIF locks require matching owner tokens so a slow worker cannot release a reclaimed lock', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  const prevPool = globalThis.__scrollyPgPool;
  const prevReady = globalThis.__scrollySchemaReadyPromise;
  const prevBackoff = globalThis.__scrollyCardGenerationBackoffUntil;

  const state: MockSchedulerRow = {
    is_generating_cards: false,
    card_lock_owner: null,
    card_generation_retry_after: null,
    card_generation_consecutive_failures: 0,
    is_matching_gifs: false,
    gif_lock_owner: null,
  };
  const mock = createSchedulerMockPool(state);

  process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/scrolly_test';
  globalThis.__scrollyPgPool = mock.pool;
  globalThis.__scrollySchemaReadyPromise = undefined;
  globalThis.__scrollyCardGenerationBackoffUntil = undefined;

  try {
    // 1. Card lock owner verification
    const cardOwnerA = await acquirePostgresCardGenerationLock(true);
    assert.ok(cardOwnerA && cardOwnerA.startsWith('card-'));
    assert.equal(state.card_lock_owner, cardOwnerA);

    // Simulate worker B reclaiming after lock expiry
    state.card_lock_owner = 'card-worker-b-reclaimed';
    const staleRelease = await releasePostgresCardGenerationLock(cardOwnerA, true);
    assert.equal(staleRelease, false, 'stale worker must not release another worker lock');
    assert.equal(state.is_generating_cards, true);
    assert.equal(state.card_lock_owner, 'card-worker-b-reclaimed');

    // Active owner can release cleanly
    const validRelease = await releasePostgresCardGenerationLock('card-worker-b-reclaimed', true);
    assert.equal(validRelease, true);
    assert.equal(state.is_generating_cards, false);
    assert.equal(state.card_lock_owner, null);

    // 2. GIF lock owner verification
    const gifOwnerA = await acquirePostgresGifMatchingLock();
    assert.ok(gifOwnerA && gifOwnerA.startsWith('gif-'));
    assert.equal(state.gif_lock_owner, gifOwnerA);

    state.gif_lock_owner = 'gif-worker-b-reclaimed';
    const staleGifRelease = await releasePostgresGifMatchingLock(gifOwnerA);
    assert.equal(staleGifRelease, false, 'stale GIF worker must not release another worker lock');
    assert.equal(state.is_matching_gifs, true);

    const validGifRelease = await releasePostgresGifMatchingLock('gif-worker-b-reclaimed');
    assert.equal(validGifRelease, true);
    assert.equal(state.is_matching_gifs, false);
    assert.equal(state.gif_lock_owner, null);
  } finally {
    globalThis.__scrollyPgPool = prevPool;
    globalThis.__scrollySchemaReadyPromise = prevReady;
    globalThis.__scrollyCardGenerationBackoffUntil = prevBackoff;
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
  }
});

test('failed or zero-insert card generation records backoff and suppresses 60s traffic retries', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  const prevAiKey = process.env.GEMINI_API_KEY;
  const prevGiphyKey = process.env.GIPHY_API_KEY;
  const prevPexelsKey = process.env.PEXELS_API_KEY;
  const prevTenorKey = process.env.TENOR_API_KEY;
  const prevPool = globalThis.__scrollyPgPool;
  const prevReady = globalThis.__scrollySchemaReadyPromise;
  const prevBackoff = globalThis.__scrollyCardGenerationBackoffUntil;
  const prevLastTick = globalThis.__scrollySchedulerTickLastAt;

  const state: MockSchedulerRow = {
    is_generating_cards: false,
    card_lock_owner: null,
    card_generation_retry_after: null,
    card_generation_consecutive_failures: 0,
    is_matching_gifs: false,
    gif_lock_owner: null,
  };
  const mock = createSchedulerMockPool(state);

  process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/scrolly_test';
  process.env.GEMINI_API_KEY = 'test-gemini-key';
  delete process.env.GIPHY_API_KEY;
  delete process.env.PEXELS_API_KEY;
  delete process.env.TENOR_API_KEY;
  globalThis.__scrollyPgPool = mock.pool;
  globalThis.__scrollySchemaReadyPromise = undefined;
  globalThis.__scrollyCardGenerationBackoffUntil = undefined;
  globalThis.__scrollySchedulerTickLastAt = 0;

  try {
    const owner = await acquirePostgresCardGenerationLock(false);
    assert.ok(owner);

    // Release with markCompletedRun=false (0 cards inserted or error)
    const released = await releasePostgresCardGenerationLock(owner, false);
    assert.equal(released, true);
    assert.equal(state.card_generation_consecutive_failures, 1);
    assert.ok(state.card_generation_retry_after);
    assert.ok(
      typeof globalThis.__scrollyCardGenerationBackoffUntil === 'number' &&
        globalThis.__scrollyCardGenerationBackoffUntil > Date.now() + 10 * 60 * 1000
    );

    // Traffic tick from GET /api/facts must back off instead of retrying every 60s
    const triggered = triggerSchedulerTickNonBlocking();
    assert.equal(triggered, false, 'traffic tick must back off while in failure backoff window');

    // Verify SQL enforces card_generation_retry_after check
    const acquireSql = mock.queries.find((q) => q.sql.includes('SET is_generating_cards = TRUE'))?.sql ?? '';
    assert.match(acquireSql, /card_generation_retry_after IS NULL OR card_generation_retry_after <= NOW\(\)/);
  } finally {
    globalThis.__scrollyPgPool = prevPool;
    globalThis.__scrollySchemaReadyPromise = prevReady;
    globalThis.__scrollyCardGenerationBackoffUntil = prevBackoff;
    globalThis.__scrollySchedulerTickLastAt = prevLastTick;
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
    if (prevAiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevAiKey;
    if (prevGiphyKey !== undefined) process.env.GIPHY_API_KEY = prevGiphyKey;
    if (prevPexelsKey !== undefined) process.env.PEXELS_API_KEY = prevPexelsKey;
    if (prevTenorKey !== undefined) process.env.TENOR_API_KEY = prevTenorKey;
  }
});

test('loadDedupBaselinesFromDbAndSeed scopes facts and vocabulary queries by category/pair with explicit LIMITs', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  const prevPool = globalThis.__scrollyPgPool;

  const state: MockSchedulerRow = {
    is_generating_cards: false,
    card_lock_owner: null,
    card_generation_retry_after: null,
    card_generation_consecutive_failures: 0,
    is_matching_gifs: false,
    gif_lock_owner: null,
  };
  const mock = createSchedulerMockPool(state);

  process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/scrolly_test';
  globalThis.__scrollyPgPool = mock.pool;

  try {
    const baseline = await loadDedupBaselinesFromDbAndSeed({
      targetCategories: ['space'],
      targetPairs: [{ nativeLang: 'tr', targetLang: 'en' }],
      maxFacts: 75,
      maxVocab: 120,
    });

    assert.ok(baseline.existingSlugs.has('scoped-space-fact'));
    assert.ok(baseline.existingVocabByPair.get('tr->en')?.includes('ephemeral'));

    const factsQuery = mock.queries.find((q) => q.sql.includes('FROM facts'));
    assert.ok(factsQuery, 'should query facts');
    assert.match(factsQuery.sql, /WHERE category = ANY\(\$1::text\[\]\)/);
    assert.match(factsQuery.sql, /LIMIT \$2/);
    assert.deepEqual(factsQuery.params, [['space'], 75]);

    const vocabQuery = mock.queries.find((q) => q.sql.includes('FROM vocabulary_cards'));
    assert.ok(vocabQuery, 'should query vocabulary_cards');
    assert.match(vocabQuery.sql, /ANY\(\$1::text\[\]\)/);
    assert.match(vocabQuery.sql, /LIMIT \$2/);
    assert.deepEqual(vocabQuery.params, [['tr->en'], 120]);

    // Empty target lists should skip DB table queries completely
    mock.queries.length = 0;
    await loadDedupBaselinesFromDbAndSeed({
      targetCategories: [],
      targetPairs: [],
    });
    assert.equal(
      mock.queries.some((q) => q.sql.includes('FROM facts')),
      false,
      'empty targetCategories should skip facts query'
    );
    assert.equal(
      mock.queries.some((q) => q.sql.includes('FROM vocabulary_cards')),
      false,
      'empty targetPairs should skip vocabulary_cards query'
    );
  } finally {
    globalThis.__scrollyPgPool = prevPool;
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
  }
});
