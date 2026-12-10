import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import type { AuthUserDto } from '../types/auth.ts';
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

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`);

const { POST: generateStoryPost } = await import('../app/api/stories/generate/route.ts');
const { SESSION_COOKIE_NAME } = await import('../lib/auth.ts');
const { getStoryQuotaSummary } = await import('../lib/stories.ts');
const { attachAutoMediaToCards, callConfiguredLlm } = await import('../lib/storyGenerator.ts');

const SAMPLE_SOURCE_TEXT =
  'Deep ocean hydrothermal vents support thriving ecosystems without sunlight. ' +
  'Tube worms host chemosynthetic bacteria that convert hydrogen sulfide into energy. ' +
  'Water temperatures near black smokers exceed 350 degrees Celsius while surrounding seawater stays near 2 degrees. ' +
  'Scientists discovered these vents in 1977 along the Galapagos Rift using the submersible Alvin. ' +
  'Similar chemical energy pathways may inform the search for life on icy moons like Europa and Enceladus.';

function makeValidLlmPayload() {
  return JSON.stringify({
    title: 'Life at Deep Ocean Vents',
    cards: [
      {
        headline: 'Ecosystems Without Sunlight',
        body: 'Hydrothermal vents on the ocean floor sustain vibrant communities powered by chemical energy instead of sunlight.',
        question: 'What powers hydrothermal vent ecosystems?',
        options: ['Chemical energy', 'Direct sunlight', 'Surface winds'],
        correctIndex: 0,
        sourceLabel: 'Editorial Note',
        visualQuery: 'deep ocean vent',
      },
      {
        headline: 'Symbiotic Tube Worms',
        body: 'Giant tube worms rely on internal chemosynthetic bacteria to turn hydrogen sulfide into usable nutrients.',
        question: 'How do giant tube worms obtain nutrients?',
        options: ['Chemosynthetic bacteria', 'Photosynthesis', 'Filtering kelp'],
        correctIndex: 0,
        sourceLabel: 'Editorial Note',
        visualQuery: 'ocean tube worms',
      },
      {
        headline: 'Extreme Thermal Gradients',
        body: 'Black smoker plumes exceed 350 degrees Celsius while ambient deep-sea water remains near 2 degrees Celsius.',
        question: 'How hot can black smoker plumes get?',
        options: ['Over 350°C', 'Around 20°C', 'Below 0°C'],
        correctIndex: 0,
        sourceLabel: 'Editorial Note',
        visualQuery: 'underwater volcano smoke',
      },
    ],
  });
}

function makeSampleCards(count: number): StoryCardItem[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `card-${idx + 1}`,
    headline: `Card Headline ${idx + 1}`,
    body: `Card body content explaining scientific fact number ${idx + 1}.`,
    question: `Question ${idx + 1}?`,
    options: ['Alpha', 'Beta', 'Gamma'],
    correctIndex: 0,
    sourceLabel: 'Test Source',
    mediaUrl: '',
  }));
}

function createAuthenticatedMemorySession(userId: string): string {
  const rawToken = `test-session-token-${userId}-${'a'.repeat(24)}`;
  const pepper =
    process.env.AUTH_SECRET?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    'scrolly-dev-otp-pepper';
  const tokenHash = createHash('sha256').update(`${pepper}:session:${rawToken}`).digest('hex');

  if (!globalThis.__scrollyMemoryUsersById) {
    globalThis.__scrollyMemoryUsersById = new Map();
  }
  if (!globalThis.__scrollyMemorySessionsByHash) {
    globalThis.__scrollyMemorySessionsByHash = new Map();
  }

  const now = new Date().toISOString();
  const user: AuthUserDto = {
    id: userId,
    email: `${userId}@example.com`,
    nickname: 'Story Tester',
    xp: 0,
    weeklyXp: 0,
    dailyBestScore: 0,
    lastDailyQuizDate: '',
    streak: 0,
    lastVisitDate: '',
    seenIds: [],
    favoriteIds: [],
    likedIds: [],
    vocabNotebook: [],
    categoryWeights: {},
    categoryAccuracy: {},
    badges: [],
    linkedDeviceIds: [],
    guestMergedAt: null,
    createdAt: now,
    updatedAt: now,
  };

  globalThis.__scrollyMemoryUsersById.set(userId, user);
  globalThis.__scrollyMemorySessionsByHash.set(tokenHash, {
    id: `sess-${userId}`,
    userId,
    tokenHash,
    expiresAtMs: Date.now() + 60 * 60 * 1000,
    lastSeenAtMs: Date.now(),
    createdAtMs: Date.now(),
  });

  return rawToken;
}

function withSavedEnv(keys: string[], fn: () => Promise<void>): Promise<void> {
  const prev = new Map<string, string | undefined>();
  for (const key of keys) {
    prev.set(key, process.env[key]);
  }
  return fn().finally(() => {
    for (const [key, value] of prev.entries()) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

test('POST /api/stories/generate gates Starter AI credits on llm mode only', async () => {
  const userId = `user-credit-gate-${Date.now()}`;
  const sessionToken = createAuthenticatedMemorySession(userId);
  const originalFetch = globalThis.fetch;

  await withSavedEnv(
    [
      'DATABASE_URL',
      'GEMINI_API_KEY',
      'AI_API_KEY',
      'OPENAI_API_KEY',
      'AI_MODELS_ENDPOINT',
      'GIPHY_API_KEY',
      'TENOR_API_KEY',
    ],
    async () => {
      delete process.env.DATABASE_URL;
      delete process.env.AI_MODELS_ENDPOINT;
      delete process.env.GIPHY_API_KEY;
      delete process.env.TENOR_API_KEY;
      delete process.env.GEMINI_API_KEY;
      delete process.env.AI_API_KEY;
      delete process.env.OPENAI_API_KEY;

      try {
        // 1) Without any LLM key -> structured_fallback -> should NOT deduct AI credit.
        const fallbackReq = new Request('http://localhost:3000/api/stories/generate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'http://localhost:3000',
            Host: 'localhost:3000',
            Cookie: `${SESSION_COOKIE_NAME}=${sessionToken}`,
          },
          body: JSON.stringify({
            inputType: 'text',
            content: SAMPLE_SOURCE_TEXT,
            language: 'en',
            cardCount: 5,
          }),
        });

        const fallbackRes = await generateStoryPost(fallbackReq);
        assert.equal(fallbackRes.status, 200);
        const fallbackJson = (await fallbackRes.json()) as {
          ok: boolean;
          mode: string;
          quota: { aiMonthlyUsed: number; aiMonthlyRemaining: number; aiMonthlyLimit: number };
          draft: { cards: StoryCardItem[] };
        };

        assert.equal(fallbackJson.ok, true);
        assert.equal(fallbackJson.mode, 'structured_fallback');
        assert.equal(fallbackJson.quota.aiMonthlyUsed, 0);
        assert.equal(fallbackJson.quota.aiMonthlyRemaining, 2);
        assert.equal(fallbackJson.quota.aiMonthlyLimit, 2);
        assert.ok(fallbackJson.draft.cards.length >= 5);

        const quotaAfterFallback = await getStoryQuotaSummary(userId);
        assert.equal(quotaAfterFallback.aiMonthlyUsed, 0);
        assert.equal(quotaAfterFallback.aiMonthlyRemaining, 2);

        // 2) With Gemini LLM key returning valid JSON -> mode === 'llm' -> deducts 1 credit.
        process.env.GEMINI_API_KEY = 'secret-gemini-key-for-route-test';
        globalThis.fetch = (async (input: string | URL | Request) => {
          let hostname: string;
          try {
            const parsedUrl =
              input instanceof URL ? input : new URL(typeof input === 'string' ? input : input.url);
            hostname = parsedUrl.hostname;
          } catch {
            hostname = '';
          }
          if (hostname === 'generativelanguage.googleapis.com') {
            return new Response(
              JSON.stringify({
                candidates: [{ content: { parts: [{ text: makeValidLlmPayload() }] } }],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          return new Response(JSON.stringify({ data: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }) as typeof fetch;

        const llmReq = new Request('http://localhost:3000/api/stories/generate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'http://localhost:3000',
            Host: 'localhost:3000',
            Cookie: `${SESSION_COOKIE_NAME}=${sessionToken}`,
          },
          body: JSON.stringify({
            inputType: 'text',
            content: SAMPLE_SOURCE_TEXT,
            language: 'en',
            cardCount: 5,
          }),
        });

        const llmRes = await generateStoryPost(llmReq);
        assert.equal(llmRes.status, 200);
        const llmJson = (await llmRes.json()) as {
          ok: boolean;
          mode: string;
          quota: { aiMonthlyUsed: number; aiMonthlyRemaining: number };
          draft: { cards: StoryCardItem[] };
        };

        assert.equal(llmJson.ok, true);
        assert.equal(llmJson.mode, 'llm');
        assert.equal(llmJson.quota.aiMonthlyUsed, 1);
        assert.equal(llmJson.quota.aiMonthlyRemaining, 1);

        const quotaAfterLlm = await getStoryQuotaSummary(userId);
        assert.equal(quotaAfterLlm.aiMonthlyUsed, 1);
        assert.equal(quotaAfterLlm.aiMonthlyRemaining, 1);
      } finally {
        globalThis.fetch = originalFetch;
      }
    }
  );
});

test('callConfiguredLlm sends Gemini API key via x-goog-api-key header without ?key= query string', async () => {
  const originalFetch = globalThis.fetch;
  const secretKey = 'super-secret-gemini-api-key-12345';
  const capturedCalls: Array<{ url: string; headers: Record<string, string> }> = [];

  await withSavedEnv(
    ['GEMINI_API_KEY', 'AI_MODELS_ENDPOINT', 'GEMINI_MODEL', 'AI_MODEL_NAME'],
    async () => {
      process.env.GEMINI_API_KEY = secretKey;
      delete process.env.AI_MODELS_ENDPOINT;
      delete process.env.GEMINI_MODEL;
      delete process.env.AI_MODEL_NAME;

      globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        const headersObj: Record<string, string> = {};
        if (init?.headers) {
          const h = new Headers(init.headers);
          h.forEach((v, k) => {
            headersObj[k.toLowerCase()] = v;
          });
        }
        capturedCalls.push({ url, headers: headersObj });
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: makeValidLlmPayload() }] } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      try {
        const result = await callConfiguredLlm({
          sourceText: SAMPLE_SOURCE_TEXT,
          pageTitle: 'Ocean Vents',
          sourceLabel: 'Science News',
          language: 'en',
          cardCount: 5,
        });

        assert.ok(result);
        assert.equal(result.cards.length, 3);
        assert.equal(capturedCalls.length, 1);
        assert.ok(!capturedCalls[0].url.includes('?key='), 'URL must not contain ?key=');
        assert.ok(!capturedCalls[0].url.includes(secretKey), 'URL must not contain secret key');
        assert.equal(capturedCalls[0].headers['x-goog-api-key'], secretKey);
      } finally {
        globalThis.fetch = originalFetch;
      }
    }
  );
});

test('callConfiguredLlm stops retrying on 401 and 403 and emits secret-safe console.warn logs', async () => {
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  const secretKey = 'do-not-log-this-secret-token-999';

  await withSavedEnv(
    ['GEMINI_API_KEY', 'AI_MODELS_ENDPOINT', 'GEMINI_MODEL', 'AI_MODEL_NAME'],
    async () => {
      process.env.GEMINI_API_KEY = secretKey;
      delete process.env.AI_MODELS_ENDPOINT;
      delete process.env.GEMINI_MODEL;
      delete process.env.AI_MODEL_NAME;

      try {
        for (const status of [401, 403]) {
          let fetchCount = 0;
          const warnings: string[] = [];

          console.warn = (...args: unknown[]) => {
            warnings.push(args.map((a) => String(a)).join(' '));
          };
          globalThis.fetch = (async () => {
            fetchCount += 1;
            return new Response(JSON.stringify({ error: { message: 'Unauthorized' } }), {
              status,
              headers: { 'Content-Type': 'application/json' },
            });
          }) as typeof fetch;

          const result = await callConfiguredLlm({
            sourceText: SAMPLE_SOURCE_TEXT,
            pageTitle: 'Ocean Vents',
            sourceLabel: 'Science News',
            language: 'en',
            cardCount: 5,
          });

          assert.equal(result, null);
          assert.equal(
            fetchCount,
            1,
            `Should stop after first ${status} without trying fallback models`
          );
          assert.ok(warnings.length >= 1, `Should emit warning log on ${status}`);
          assert.ok(warnings[0].includes(`status=${status}`), 'Warning should include HTTP status');
          assert.ok(warnings[0].includes('model='), 'Warning should include model name');
          for (const w of warnings) {
            assert.ok(!w.includes(secretKey), 'Warning log must never leak API key');
          }
        }
      } finally {
        globalThis.fetch = originalFetch;
        console.warn = originalWarn;
      }
    }
  );
});

test('callConfiguredLlm enforces shared total timeout budget across candidate models and logs warnings', async () => {
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  const secretKey = 'timeout-secret-token-xyz';
  const warnings: string[] = [];
  let fetchCalls = 0;

  await withSavedEnv(
    ['GEMINI_API_KEY', 'AI_MODELS_ENDPOINT', 'GEMINI_MODEL', 'AI_MODEL_NAME'],
    async () => {
      process.env.GEMINI_API_KEY = secretKey;
      delete process.env.AI_MODELS_ENDPOINT;
      delete process.env.GEMINI_MODEL;
      delete process.env.AI_MODEL_NAME;

      console.warn = (...args: unknown[]) => {
        warnings.push(args.map((a) => String(a)).join(' '));
      };

      globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
        fetchCalls += 1;
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, 1000);
          init?.signal?.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              reject(init.signal?.reason ?? new DOMException('Timed out', 'TimeoutError'));
            },
            { once: true }
          );
        });
        return new Response('{}', { status: 500 });
      }) as typeof fetch;

      try {
        const startedAt = Date.now();
        const result = await callConfiguredLlm(
          {
            sourceText: SAMPLE_SOURCE_TEXT,
            pageTitle: 'Ocean Vents',
            sourceLabel: 'Science News',
            language: 'en',
            cardCount: 5,
          },
          {
            totalBudgetMs: 90,
            perModelTimeoutMs: 55,
          }
        );
        const elapsedMs = Date.now() - startedAt;

        assert.equal(result, null);
        assert.ok(
          fetchCalls >= 1 && fetchCalls <= 2,
          `Expected 1-2 attempts within budget, got ${fetchCalls}`
        );
        assert.ok(elapsedMs < 500, `Expected bounded exit under 500ms, took ${elapsedMs}ms`);
        assert.ok(warnings.length >= 1, 'Expected warning logs when timeout budget expires');
        for (const w of warnings) {
          assert.ok(!w.includes(secretKey), 'Timeout warning must not leak secret');
        }
      } finally {
        globalThis.fetch = originalFetch;
        console.warn = originalWarn;
      }
    }
  );
});

test('callConfiguredLlm logs secret-safe warning when custom endpoint fails or throws', async () => {
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  const secretKey = 'custom-endpoint-secret-777';
  const warnings: string[] = [];

  await withSavedEnv(['GEMINI_API_KEY', 'AI_MODELS_ENDPOINT'], async () => {
    process.env.GEMINI_API_KEY = secretKey;
    process.env.AI_MODELS_ENDPOINT = 'https://llm.example.test/v1/chat/completions';

    console.warn = (...args: unknown[]) => {
      warnings.push(args.map((a) => String(a)).join(' '));
    };

    try {
      // HTTP 502 failure
      globalThis.fetch = (async () => new Response('Bad Gateway', { status: 502 })) as typeof fetch;
      const res1 = await callConfiguredLlm({
        sourceText: SAMPLE_SOURCE_TEXT,
        pageTitle: 'Ocean Vents',
        sourceLabel: 'Science News',
        language: 'en',
        cardCount: 5,
      });
      assert.equal(res1, null);
      assert.ok(warnings.some((w) => w.includes('status=502') && w.includes('model=')));

      // Thrown error containing secret token
      globalThis.fetch = (async () => {
        throw new Error(`upstream failed for ?key=${secretKey} token=${secretKey}`);
      }) as typeof fetch;
      const res2 = await callConfiguredLlm({
        sourceText: SAMPLE_SOURCE_TEXT,
        pageTitle: 'Ocean Vents',
        sourceLabel: 'Science News',
        language: 'en',
        cardCount: 5,
      });
      assert.equal(res2, null);
      assert.ok(warnings.some((w) => w.includes('reason=')));
      for (const w of warnings) {
        assert.ok(!w.includes(secretKey), 'Custom endpoint warning must redact secret token');
      }
    } finally {
      globalThis.fetch = originalFetch;
      console.warn = originalWarn;
    }
  });
});

test('attachAutoMediaToCards resolves GIFs concurrently and skips searchStudioGifs when unique', async () => {
  const cards = makeSampleCards(4);
  const queries = ['ocean vent', 'tube worm', 'deep sea', 'europa moon'];

  let inFlight = 0;
  let maxInFlight = 0;
  let studioCalls = 0;

  const enriched = await attachAutoMediaToCards(cards, queries, 'en', {
    resolveServerGifForQuery: async (query: string) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 25));
      inFlight -= 1;
      return {
        gifUrl: `https://media.giphy.com/media/${query.replace(/\s+/g, '-')}/giphy.gif`,
        provider: 'giphy' as const,
        cached: false,
      };
    },
    searchStudioGifs: async () => {
      studioCalls += 1;
      return { gifs: [], provider: 'giphy' as const, cached: false };
    },
  });

  assert.equal(maxInFlight, 4, 'All 4 resolveServerGifForQuery calls should execute concurrently');
  assert.equal(
    studioCalls,
    0,
    'searchStudioGifs should be skipped when direct lookup returns unique URLs'
  );
  assert.equal(enriched.length, 4);

  const urls = enriched.map((c) => c.mediaUrl);
  assert.equal(new Set(urls).size, 4, 'All 4 cards must have unique mediaUrl values');
  assert.equal(urls[0], 'https://media.giphy.com/media/ocean-vent/giphy.gif');
  assert.equal(urls[3], 'https://media.giphy.com/media/europa-moon/giphy.gif');
});

test('attachAutoMediaToCards invokes searchStudioGifs for colliding and missing direct GIF results', async () => {
  const cards = makeSampleCards(4);
  const queries = ['cosmos nebula', 'planet orbit', 'solar flare', 'black hole'];
  const studioQueries: string[] = [];

  const enriched = await attachAutoMediaToCards(cards, queries, 'en', {
    resolveServerGifForQuery: async (query: string) => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      if (query === 'cosmos nebula' || query === 'planet orbit') {
        // Intentional collision between card 0 and card 1
        return {
          gifUrl: 'https://media.giphy.com/media/shared-space/giphy.gif',
          provider: 'giphy' as const,
          cached: false,
        };
      }
      if (query === 'solar flare') {
        // Missing direct match for card 2
        return { gifUrl: null, provider: 'none' as const, cached: false };
      }
      return {
        gifUrl: 'https://media.giphy.com/media/black-hole/giphy.gif',
        provider: 'giphy' as const,
        cached: false,
      };
    },
    searchStudioGifs: async (query = '') => {
      studioQueries.push(query);
      if (query === 'planet orbit') {
        return {
          gifs: [
            {
              id: '1',
              url: 'https://media.giphy.com/media/shared-space/giphy.gif',
              previewUrl: '',
              title: 'Shared',
            },
            {
              id: '2',
              url: 'https://media.giphy.com/media/orbit-unique/giphy.gif',
              previewUrl: 'https://media.giphy.com/media/orbit-unique/preview.jpg',
              title: 'Orbit',
            },
          ],
          provider: 'giphy' as const,
          cached: false,
        };
      }
      return {
        gifs: [
          {
            id: '3',
            url: 'https://media.giphy.com/media/black-hole/giphy.gif',
            previewUrl: '',
            title: 'Already Claimed',
          },
          {
            id: '4',
            url: 'https://media.giphy.com/media/solar-unique/giphy.gif',
            previewUrl: '',
            title: 'Solar',
          },
        ],
        provider: 'giphy' as const,
        cached: false,
      };
    },
  });

  // Only card 1 (colliding) and card 2 (missing) should call searchStudioGifs.
  assert.deepEqual(studioQueries, ['planet orbit', 'solar flare']);

  const urls = enriched.map((c) => c.mediaUrl);
  assert.deepEqual(urls, [
    'https://media.giphy.com/media/shared-space/giphy.gif',
    'https://media.giphy.com/media/orbit-unique/giphy.gif',
    'https://media.giphy.com/media/solar-unique/giphy.gif',
    'https://media.giphy.com/media/black-hole/giphy.gif',
  ]);
  assert.equal(new Set(urls).size, 4, 'All cards must end up with unique visuals');
});
