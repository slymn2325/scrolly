import assert from 'node:assert/strict';
import { register } from 'node:module';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { StoryCardItem } from '../types/story.ts';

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
    basePath + '.mjs',
    basePath + '.js',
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
  if (specifier === 'next/server') {
    const nextServerPath = path.resolve(root, 'node_modules/next/server.js');
    if (fs.existsSync(nextServerPath)) {
      return { url: pathToFileURL(nextServerPath).href, shortCircuit: true };
    }
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url.endsWith('.json') && url.startsWith('file:')) {
    const filePath = new URL(url).pathname.replace(/^\\/([A-Za-z]:)/, '$1');
    return {
      format: 'module',
      shortCircuit: true,
      source: 'export default ' + fs.readFileSync(filePath, 'utf8') + ';',
    };
  }
  return nextLoad(url, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`, pathToFileURL(`${root}/`));

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function parseRequestUrl(input: string | URL | Request): URL | null {
  try {
    if (input instanceof URL) return input;
    if (typeof input === 'string') return new URL(input);
    return new URL(input.url);
  } catch {
    return null;
  }
}

const { attachAutoMediaToCards, fetchCleanTextFromPublicUrl } = await import(
  pathToFileURL(path.join(root, 'lib/storyGenerator.ts')).href
);
const { matchMedia3Layer, searchNasaCandidates } = await import(
  pathToFileURL(path.join(root, 'lib/mediaMatcher.ts')).href
);

interface StubPoolRecord {
  sql: string;
  params?: unknown[];
  timestampMs: number;
}

type GlobalWithScrolly = typeof globalThis & {
  __scrollyPgPool?: unknown;
  __scrollySchemaReadyPromise?: Promise<void>;
  __scrollyMediaProviderState?: Record<string, unknown>;
  __scrollyGifQuotaTimestamps?: number[];
};

const g = globalThis as GlobalWithScrolly;

function makeCards(count: number, prefix: string): StoryCardItem[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `${prefix}-card-${idx + 1}`,
    order: idx,
    headline: `${prefix} Discovery ${idx + 1}`,
    body: `Scientific observation number ${idx + 1} exploring ${prefix} phenomena in detail.`,
    question: `What is ${prefix} ${idx + 1}?`,
    options: ['Alpha', 'Beta', 'Gamma'],
    correctIndex: 0,
    sourceLabel: 'Test Source',
    mediaUrl: '',
  }));
}

function setupStubDb(options?: { gifQuotaUsed?: number; gifQuotaLimit?: number }) {
  const providerUpdateQueries: StubPoolRecord[] = [];
  const gifQuotaQueries: StubPoolRecord[] = [];
  let gifUsed = options?.gifQuotaUsed ?? 0;
  const gifLimit = options?.gifQuotaLimit ?? 90;

  process.env.DATABASE_URL = 'postgres://stub:stub@localhost:5432/scrolly_test';
  g.__scrollySchemaReadyPromise = Promise.resolve();
  g.__scrollyMediaProviderState = {};
  g.__scrollyGifQuotaTimestamps = [];

  Reflect.set(globalThis, '__scrollyPgPool', {
    async query(sql: string, params?: unknown[]) {
      const text = String(sql || '');
      if (
        /UPDATE\s+scheduler_state/i.test(text) &&
        /RETURNING\s+gif_hour_window_start/i.test(text)
      ) {
        gifQuotaQueries.push({ sql: text, params, timestampMs: performance.now() });
        if (gifUsed >= gifLimit) {
          return { rows: [], rowCount: 0 };
        }
        gifUsed += 1;
        return {
          rows: [
            {
              gif_hour_window_start: new Date().toISOString(),
              gif_requests_in_window: gifUsed,
              provider_state: {},
            },
          ],
          rowCount: 1,
        };
      }
      if (/UPDATE\s+scheduler_state/i.test(text) && /provider_state/i.test(text)) {
        providerUpdateQueries.push({ sql: text, params, timestampMs: performance.now() });
        return { rows: [], rowCount: 1 };
      }
      if (/SELECT[\s\S]*provider_state/i.test(text)) {
        return {
          rows: [
            {
              provider_state: {},
              gif_hour_window_start: new Date().toISOString(),
              gif_requests_in_window: gifUsed,
              gif_window_expired: false,
            },
          ],
          rowCount: 1,
        };
      }
      if (/SELECT\s+gif_hour_window_start/i.test(text)) {
        return {
          rows: [
            { gif_hour_window_start: new Date().toISOString(), gif_requests_in_window: gifUsed },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  });

  return {
    providerUpdateQueries,
    gifQuotaQueries,
    getGifUsed: () => gifUsed,
  };
}

test('attachAutoMediaToCards runs cards concurrently, deduplicates URLs deterministically, and respects 90/hr quota', async () => {
  const originalFetch = globalThis.fetch;
  const originalGiphyKey = process.env.GIPHY_API_KEY;
  process.env.GIPHY_API_KEY = 'test-giphy-key';

  try {
    // 1. Concurrent execution + deterministic deduplication
    const db = setupStubDb({ gifQuotaUsed: 0 });
    const PER_CALL_DELAY_MS = 120;
    let giphyCallCount = 0;

    globalThis.fetch = (async (input: string | URL | Request) => {
      const parsedUrl = parseRequestUrl(input);
      if (parsedUrl?.hostname === 'api.giphy.com') {
        const callId = ++giphyCallCount;
        await sleep(PER_CALL_DELAY_MS);
        const q = parsedUrl.searchParams.get('q') || 'science';
        // Intentionally return a shared URL first + query-specific unique URLs so dedup must run deterministically
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 'shared001',
                title: `${q} shared visual`,
                is_sticker: 0,
                images: {
                  original: {
                    url: 'https://media.giphy.com/media/shared0001/giphy.gif',
                    mp4: 'https://media.giphy.com/media/shared0001/giphy.mp4',
                    width: '480',
                    height: '360',
                  },
                  fixed_height: {
                    url: 'https://media.giphy.com/media/shared0001/200.gif',
                    mp4: 'https://media.giphy.com/media/shared0001/200.mp4',
                    width: '480',
                    height: '360',
                  },
                },
              },
              {
                id: `uniq${callId}`,
                title: `${q} unique visual`,
                is_sticker: 0,
                images: {
                  original: {
                    url: `https://media.giphy.com/media/uniq${String(callId).padStart(4, '0')}/giphy.gif`,
                    mp4: `https://media.giphy.com/media/uniq${String(callId).padStart(4, '0')}/giphy.mp4`,
                    width: '480',
                    height: '360',
                  },
                  fixed_height: {
                    url: `https://media.giphy.com/media/uniq${String(callId).padStart(4, '0')}/200.gif`,
                    mp4: `https://media.giphy.com/media/uniq${String(callId).padStart(4, '0')}/200.mp4`,
                    width: '480',
                    height: '360',
                  },
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ query: { pages: {} } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const cards = makeCards(6, 'conc');
    const queries = [
      'nebula galaxy cosmos',
      'volcano lava magma',
      'glacier iceberg arctic',
      'coral reef ocean',
      'lightning storm thunder',
      'aurora borealis night',
    ];

    const t0 = performance.now();
    const enriched = await attachAutoMediaToCards(cards, queries, 'en');
    const elapsedMs = performance.now() - t0;

    assert.equal(enriched.length, 6);
    // Serial would be at least 6 * 2 * 120ms = 1440ms; concurrent pool (3 workers, parallel per-card) should be well under 750ms
    const serialFloorMs = cards.length * 2 * PER_CALL_DELAY_MS;
    assert.ok(
      elapsedMs < serialFloorMs * 0.6,
      `Expected concurrent wall-clock (${Math.round(elapsedMs)}ms) to be strictly less than 60% of serial (${serialFloorMs}ms)`
    );

    const urls = enriched.map((c: StoryCardItem) => c.mediaUrl);
    assert.ok(
      urls.every((u: string | undefined) => typeof u === 'string' && u.startsWith('https://'))
    );
    assert.equal(new Set(urls).size, 6, 'Every enriched card must have a unique mediaUrl');
    assert.ok(
      urls[0]?.includes('shared0001'),
      `Card 0 should deterministically claim the shared top URL (got ${urls[0]})`
    );
    assert.ok(
      db.gifQuotaQueries.length > 0,
      'GIPHY calls must pass through atomic Postgres quota guard'
    );

    // 2. Respect 90/hr quota guard: with 88/90 used, concurrent cards cannot exceed 90/hr in Postgres
    const dbQuotaCap = setupStubDb({ gifQuotaUsed: 88, gifQuotaLimit: 90 });
    globalThis.fetch = (async () => {
      return new Response(JSON.stringify({ data: [], query: { pages: {} } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const quotaCards = makeCards(5, 'quota');
    const quotaQueries = [
      'quasar pulsar neutron',
      'tectonic basalt crater',
      'bioluminescent squid trench',
      'photosynthesis chlorophyll leaf',
      'superconductor magnet lattice',
    ];
    const quotaEnriched = await attachAutoMediaToCards(quotaCards, quotaQueries, 'en');
    assert.equal(quotaEnriched.length, 5);
    assert.equal(
      dbQuotaCap.getGifUsed(),
      90,
      'Concurrent cards must never exceed the 90/hr Postgres quota cap'
    );
    assert.ok(
      dbQuotaCap.gifQuotaQueries.length >= 2,
      'Concurrent lookups must gate through consumeHourlyGifQuotaServer'
    );

    // When already exhausted (90/90), searchStudioGifs & searchTopicGif do not consume quota or call quota-gated GIPHY
    const dbExhausted = setupStubDb({ gifQuotaUsed: 90, gifQuotaLimit: 90 });
    let quotaGatedGiphyCalls = 0;
    globalThis.fetch = (async (input: string | URL | Request) => {
      const parsedUrl = parseRequestUrl(input);
      const limit = parsedUrl?.searchParams.get('limit');
      if (parsedUrl?.hostname === 'api.giphy.com' && (limit === '16' || limit === '20')) {
        quotaGatedGiphyCalls += 1;
      }
      return new Response(JSON.stringify({ data: [], query: { pages: {} } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const exhaustedCards = makeCards(5, 'exhausted');
    const exhaustedQueries = [
      'magnetosphere solar wind',
      'mycelium forest network',
      'cryovolcano europa plume',
      'piezoelectric quartz crystal',
      'thermohaline ocean current',
    ];
    await attachAutoMediaToCards(exhaustedCards, exhaustedQueries, 'en');
    assert.equal(
      quotaGatedGiphyCalls,
      0,
      'Quota-gated GIPHY searches must not fire when 90/hr quota is exhausted'
    );
    assert.equal(
      dbExhausted.gifQuotaQueries.length,
      0,
      'Should short-circuit on exhausted quota before incrementing'
    );

    // 3. Per-card timeout budget falls back cleanly to gradientId
    setupStubDb({ gifQuotaUsed: 0 });
    let draining = false;
    const pendingSlowResolvers: Array<() => void> = [];
    globalThis.fetch = (async () => {
      if (!draining) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 600);
          pendingSlowResolvers.push(() => {
            clearTimeout(timer);
            resolve();
          });
        });
      }
      return new Response(JSON.stringify({ data: [], query: { pages: {} } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const slowCards = makeCards(5, 'slow');
    const slowQueries = slowCards.map((_, i) => `slowupstream topic${i + 1}`);
    const tSlow0 = performance.now();
    const slowEnriched = await attachAutoMediaToCards(slowCards, slowQueries, 'en', {
      perCardTimeoutMs: 80,
      totalBudgetMs: 250,
    });
    const slowElapsed = performance.now() - tSlow0;

    // Drain any in-flight stubbed promises so they cannot bleed into subsequent tests
    draining = true;
    for (const done of pendingSlowResolvers) done();
    await sleep(30);

    assert.equal(slowEnriched.length, 5);
    assert.ok(
      slowElapsed < 500,
      `Expected timeout budget to bound execution (got ${Math.round(slowElapsed)}ms)`
    );
    for (const card of slowEnriched) {
      assert.equal(card.mediaUrl, '');
      assert.ok(
        card.gradientId && card.gradientId.length > 0,
        'Timed-out card must fall back to a gradientId'
      );
    }
  } finally {
    globalThis.fetch = originalFetch;
    if (originalGiphyKey === undefined) delete process.env.GIPHY_API_KEY;
    else process.env.GIPHY_API_KEY = originalGiphyKey;
  }
});

test('matchMedia3Layer parallel mode runs Wave 1 concurrently, triggers Wave 2 only on sparse results with 650ms throttle, and batches SQL writes', async () => {
  const originalFetch = globalThis.fetch;
  const origKeys = {
    giphy: process.env.GIPHY_API_KEY,
    pexels: process.env.PEXELS_API_KEY,
    pixabay: process.env.PIXABAY_API_KEY,
  };
  process.env.GIPHY_API_KEY = 'test-giphy';
  process.env.PEXELS_API_KEY = 'test-pexels';
  process.env.PIXABAY_API_KEY = 'test-pixabay';

  try {
    // Case A: Wave 1 returns enough candidates -> Wave 2 is NOT triggered, 1 batched SQL update
    const dbDense = setupStubDb();
    const denseCalls: Array<{ provider: string; timeMs: number }> = [];

    globalThis.fetch = (async (input: string | URL | Request) => {
      const hostname = parseRequestUrl(input)?.hostname;
      const now = performance.now();
      if (hostname === 'api.giphy.com') {
        denseCalls.push({ provider: 'giphy', timeMs: now });
        await sleep(120);
        return new Response(
          JSON.stringify({
            data: [1, 2, 3, 4].map((n) => ({
              id: `denseg${n}`,
              title: `cosmos nebula galaxy ${n}`,
              is_sticker: 0,
              images: {
                original: {
                  url: `https://media.giphy.com/media/denseg${n}xx/giphy.gif`,
                  mp4: `https://media.giphy.com/media/denseg${n}xx/giphy.mp4`,
                  width: '480',
                  height: '360',
                },
                fixed_height: {
                  url: `https://media.giphy.com/media/denseg${n}xx/200.gif`,
                  mp4: `https://media.giphy.com/media/denseg${n}xx/200.mp4`,
                  width: '480',
                  height: '360',
                },
              },
            })),
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (hostname === 'api.pexels.com') {
        denseCalls.push({ provider: 'pexels', timeMs: now });
        await sleep(120);
        return new Response(JSON.stringify({ videos: [], photos: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (hostname === 'pixabay.com') {
        denseCalls.push({ provider: 'pixabay', timeMs: now });
        await sleep(120);
        return new Response(JSON.stringify({ hits: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (hostname === 'images-api.nasa.gov') {
        denseCalls.push({ provider: 'nasa', timeMs: now });
        await sleep(120);
        return new Response(JSON.stringify({ collection: { items: [] } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    const tDense0 = performance.now();
    const denseRes = await matchMedia3Layer({
      cinematicQuery: 'cosmos nebula galaxy',
      actionQuery: 'starlight supernova orbit',
      emotionQuery: 'wonder space awe',
      strategy: 'parallel',
      maxAlternatives: 3, // maxTotal = 4
      skipDbDedup: true,
    });
    const denseElapsed = performance.now() - tDense0;

    assert.ok(denseRes.primary, 'Dense parallel search should return primary candidate');
    assert.equal(denseRes.alternatives.length, 3);
    // All 4 providers ran in parallel (~120ms, strictly < 4 * 120ms = 480ms)
    assert.ok(
      denseElapsed < 360,
      `Expected Wave 1 parallel execution < 360ms (got ${Math.round(denseElapsed)}ms)`
    );
    // Each provider called only once (no Wave 2)
    assert.equal(denseCalls.filter((c) => c.provider === 'giphy').length, 1);
    assert.equal(denseCalls.filter((c) => c.provider === 'pexels').length, 1);
    assert.equal(denseCalls.filter((c) => c.provider === 'pixabay').length, 1);
    assert.equal(denseCalls.filter((c) => c.provider === 'nasa').length, 1);
    // Exactly 1 batched UPDATE scheduler_state query
    assert.equal(
      dbDense.providerUpdateQueries.length,
      1,
      `Expected 1 batched UPDATE scheduler_state, got ${dbDense.providerUpdateQueries.length}`
    );

    // Case B: Sparse Wave 1 -> Wave 2 triggers for non-NASA providers with >= 650ms same-provider throttle, still 1 SQL update
    const dbSparse = setupStubDb();
    const sparseCalls: Record<string, number[]> = { giphy: [], pexels: [], pixabay: [], nasa: [] };

    globalThis.fetch = (async (input: string | URL | Request) => {
      const hostname = parseRequestUrl(input)?.hostname;
      const now = performance.now();
      if (hostname === 'api.giphy.com') {
        sparseCalls.giphy.push(now);
        await sleep(80);
        return new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (hostname === 'api.pexels.com') {
        sparseCalls.pexels.push(now);
        await sleep(80);
        return new Response(JSON.stringify({ videos: [], photos: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (hostname === 'pixabay.com') {
        sparseCalls.pixabay.push(now);
        await sleep(80);
        return new Response(JSON.stringify({ hits: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (hostname === 'images-api.nasa.gov') {
        sparseCalls.nasa.push(now);
        await sleep(80);
        return new Response(JSON.stringify({ collection: { items: [] } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    await matchMedia3Layer({
      cinematicQuery: 'cosmos nebula galaxy',
      actionQuery: 'starlight supernova orbit',
      emotionQuery: 'wonder space awe',
      strategy: 'parallel',
      maxAlternatives: 3,
      skipDbDedup: true,
    });

    assert.equal(sparseCalls.giphy.length, 2, 'GIPHY should run in Wave 1 and Wave 2');
    assert.equal(sparseCalls.pexels.length, 2, 'Pexels should run in Wave 1 and Wave 2');
    assert.equal(sparseCalls.pixabay.length, 2, 'Pixabay should run in Wave 1 and Wave 2');
    assert.equal(sparseCalls.nasa.length, 1, 'NASA must NOT run in Wave 2');

    // Verify 650ms same-provider throttle between Wave 1 and Wave 2 (allow 30ms timer jitter)
    for (const p of ['giphy', 'pexels', 'pixabay'] as const) {
      const gap = sparseCalls[p][1] - sparseCalls[p][0];
      assert.ok(
        gap >= 620,
        `Expected >= 620ms same-provider throttle for ${p} between waves, got ${Math.round(gap)}ms`
      );
    }

    assert.equal(
      dbSparse.providerUpdateQueries.length,
      1,
      `Expected 1 batched UPDATE scheduler_state across both waves, got ${dbSparse.providerUpdateQueries.length}`
    );

    // Case C: Immediate flush on HTTP 429 rate limit
    const dbRateLimit = setupStubDb();
    globalThis.fetch = (async (input: string | URL | Request) => {
      const hostname = parseRequestUrl(input)?.hostname;
      if (hostname === 'api.giphy.com') {
        return new Response('rate limited', { status: 429 });
      }
      if (hostname === 'api.pexels.com') {
        await sleep(50);
        return new Response(JSON.stringify({ videos: [], photos: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (hostname === 'pixabay.com') {
        await sleep(50);
        return new Response(JSON.stringify({ hits: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (hostname === 'images-api.nasa.gov') {
        await sleep(50);
        return new Response(JSON.stringify({ collection: { items: [] } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    const rlRes = await matchMedia3Layer({
      cinematicQuery: 'cosmos nebula galaxy',
      actionQuery: 'cosmos nebula galaxy',
      emotionQuery: 'cosmos nebula galaxy',
      strategy: 'parallel',
      skipDbDedup: true,
    });

    assert.equal(rlRes.providerDiagnostics.giphy.status, 429);
    assert.ok(rlRes.providerDiagnostics.giphy.cooldownUntil, '429 must set cooldownUntil');
    // 1 immediate write for GIPHY 429 + 1 batched write for the remaining 3 providers = 2
    assert.equal(
      dbRateLimit.providerUpdateQueries.length,
      2,
      `Expected 1 immediate 429 write + 1 batched write (total 2), got ${dbRateLimit.providerUpdateQueries.length}`
    );
    assert.ok(
      dbRateLimit.providerUpdateQueries[0].sql.includes('jsonb_build_object'),
      'First write should be immediate single-provider flush for 429'
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (origKeys.giphy === undefined) delete process.env.GIPHY_API_KEY;
    else process.env.GIPHY_API_KEY = origKeys.giphy;
    if (origKeys.pexels === undefined) delete process.env.PEXELS_API_KEY;
    else process.env.PEXELS_API_KEY = origKeys.pexels;
    if (origKeys.pixabay === undefined) delete process.env.PIXABAY_API_KEY;
    else process.env.PIXABAY_API_KEY = origKeys.pixabay;
  }
});

test('searchNasaCandidates resolves NASA video MP4 manifests concurrently and caps at 4 candidates', async () => {
  const originalFetch = globalThis.fetch;
  const MANIFEST_DELAY_MS = 180;
  let manifestFetches = 0;

  try {
    globalThis.fetch = (async (input: string | URL | Request) => {
      const parsedUrl = parseRequestUrl(input);
      if (parsedUrl?.hostname === 'images-api.nasa.gov' && parsedUrl.pathname === '/search') {
        const items = [1, 2, 3, 4, 5, 6].map((n) => ({
          href: `https://images-assets.nasa.gov/video/nasa_vid_${n}/collection.json`,
          data: [
            {
              nasa_id: `nasa_vid_${n}`,
              title: `jupiter storm aurora ${n}`,
              description: 'jupiter atmosphere aurora video',
              media_type: 'video',
              keywords: ['jupiter', 'aurora'],
            },
          ],
          links: [
            {
              href: `https://images-assets.nasa.gov/video/nasa_vid_${n}/thumb.jpg`,
              rel: 'preview',
            },
          ],
        }));
        return new Response(JSON.stringify({ collection: { items } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (
        parsedUrl?.hostname === 'images-assets.nasa.gov' &&
        parsedUrl.pathname.startsWith('/video/') &&
        parsedUrl.pathname.endsWith('collection.json')
      ) {
        manifestFetches += 1;
        await sleep(MANIFEST_DELAY_MS);
        const match = /\/video\/([^/]+)\//.exec(parsedUrl.pathname);
        const id = match?.[1] || 'vid';
        if (id === 'nasa_vid_3') {
          // Simulate one manifest failure to verify previewLink fallback
          return new Response('server error', { status: 500 });
        }
        return new Response(
          JSON.stringify([`https://images-assets.nasa.gov/video/${id}/${id}~small.mp4`]),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    const t0 = performance.now();
    const outcome = await searchNasaCandidates('jupiter aurora', 'cinematic');
    const elapsedMs = performance.now() - t0;

    assert.equal(outcome.status, 200);
    assert.equal(outcome.candidates.length, 4, 'NASA results must be capped at 4 candidates');
    assert.equal(manifestFetches, 4, 'Should only fetch manifests for the 4 capped candidates');
    // Serial would be 4 * 180ms = 720ms; parallel should finish in ~180-300ms
    assert.ok(
      elapsedMs < MANIFEST_DELAY_MS * 2.5,
      `Expected concurrent MP4 resolution < ${MANIFEST_DELAY_MS * 2.5}ms, got ${Math.round(elapsedMs)}ms`
    );

    assert.equal(outcome.candidates[0].id, 'nasa:nasa_vid_1');
    assert.equal(outcome.candidates[0].type, 'video');
    assert.ok(outcome.candidates[0].mp4Url?.endsWith('nasa_vid_1~small.mp4'));

    // Item 3 failed manifest resolution -> falls back to previewLink as image
    assert.equal(outcome.candidates[2].id, 'nasa:nasa_vid_3');
    assert.equal(outcome.candidates[2].type, 'image');
    assert.equal(
      outcome.candidates[2].url,
      'https://images-assets.nasa.gov/video/nasa_vid_3/thumb.jpg'
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fetchCleanTextFromPublicUrl SSRF guards reject loopback, private IP, and non-HTTP URLs', async () => {
  await assert.rejects(
    () => fetchCleanTextFromPublicUrl('http://127.0.0.1/secret'),
    /blocked_private_host/
  );
  await assert.rejects(
    () => fetchCleanTextFromPublicUrl('http://localhost/admin'),
    /blocked_private_host/
  );
  await assert.rejects(
    () => fetchCleanTextFromPublicUrl('http://10.0.0.1/internal'),
    /blocked_private_host/
  );
  await assert.rejects(
    () => fetchCleanTextFromPublicUrl('http://192.168.1.1/router'),
    /blocked_private_host/
  );
  await assert.rejects(
    () => fetchCleanTextFromPublicUrl('http://169.254.169.254/latest/meta-data/'),
    /blocked_private_host/
  );
  await assert.rejects(
    () => fetchCleanTextFromPublicUrl('file:///etc/passwd'),
    /unsupported_protocol/
  );
  await assert.rejects(
    () => fetchCleanTextFromPublicUrl('ftp://example.com/file.txt'),
    /unsupported_protocol/
  );
  await assert.rejects(
    () => fetchCleanTextFromPublicUrl('https://example.com:8080/page'),
    /port_not_allowed/
  );
});
