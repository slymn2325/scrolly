import assert from 'node:assert/strict';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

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

// Ensure tests run against the static fact catalog and in-memory histogram without requiring Postgres.
delete process.env.DATABASE_URL;

const routeModule = await import(
  pathToFileURL(path.resolve(root, 'app/api/facts/guess-distribution/route.ts')).href
);
const { GET, POST } = routeModule as {
  GET: (request: Request) => Promise<Response>;
  POST: (request: Request) => Promise<Response>;
};

const KNOWN_SLIDER_SLUG = 'a-day-on-venus-is-longer-than-a-year';
const EXPECTED_MIN = 50;
const EXPECTED_MAX = 400;
const EXPECTED_CORRECT = 243;

function makePostRequest(body: Record<string, unknown>, ip = '127.0.0.1'): Request {
  return new Request('http://127.0.0.1:3000/api/facts/guess-distribution', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'http://127.0.0.1:3000',
      Host: '127.0.0.1:3000',
      'x-forwarded-for': ip,
    },
    body: JSON.stringify(body),
  });
}

function makeGetRequest(params: Record<string, string>, ip = '127.0.0.1'): Request {
  const qs = new URLSearchParams(params).toString();
  return new Request(`http://127.0.0.1:3000/api/facts/guess-distribution?${qs}`, {
    method: 'GET',
    headers: {
      Host: '127.0.0.1:3000',
      'x-forwarded-for': ip,
    },
  });
}

test('POST rejects unknown slugs with HTTP 404 and does not write to memory store', async () => {
  globalThis.__scrollyMemoryGuessHistogram?.clear();

  const res = await POST(
    makePostRequest(
      {
        slug: 'nonexistent-marker-slug',
        guess: 42,
        min: 0,
        max: 100,
        correctValue: 50,
      },
      '10.0.0.1'
    )
  );

  assert.equal(res.status, 404);
  const payload = (await res.json()) as { ok: boolean; error: string };
  assert.deepEqual(payload, { ok: false, error: 'fact_not_found' });
  assert.equal(
    globalThis.__scrollyMemoryGuessHistogram?.has('nonexistent-marker-slug') ?? false,
    false
  );
  assert.equal(globalThis.__scrollyMemoryGuessHistogram?.size ?? 0, 0);
});

test('GET rejects unknown slugs with HTTP 404', async () => {
  const res = await GET(
    makeGetRequest(
      {
        slug: 'nonexistent-marker-slug',
        min: '0',
        max: '100',
        correctValue: '50',
      },
      '10.0.0.2'
    )
  );

  assert.equal(res.status, 404);
  const payload = (await res.json()) as { ok: boolean; error: string };
  assert.deepEqual(payload, { ok: false, error: 'fact_not_found' });
});

test('POST and GET persist known slugs with stored bounds and ignore caller min/max/correctValue overrides', async () => {
  globalThis.__scrollyMemoryGuessHistogram?.clear();

  const postRes = await POST(
    makePostRequest(
      {
        slug: KNOWN_SLIDER_SLUG,
        guess: 240,
        min: -999,
        max: 9999,
        correctValue: 1234,
      },
      '10.0.0.3'
    )
  );

  assert.equal(postRes.status, 200);
  const postPayload = (await postRes.json()) as {
    ok: boolean;
    slug: string;
    min: number;
    max: number;
    correctValue: number;
    realGuesses: number;
    buckets: Array<{ bucketMin: number; bucketMax: number; count: number }>;
  };

  assert.equal(postPayload.ok, true);
  assert.equal(postPayload.slug, KNOWN_SLIDER_SLUG);
  assert.equal(postPayload.min, EXPECTED_MIN);
  assert.equal(postPayload.max, EXPECTED_MAX);
  assert.equal(postPayload.correctValue, EXPECTED_CORRECT);
  assert.equal(postPayload.realGuesses, 1);
  assert.equal(postPayload.buckets[0]?.bucketMin, EXPECTED_MIN);
  assert.equal(postPayload.buckets[postPayload.buckets.length - 1]?.bucketMax, EXPECTED_MAX);

  const getRes = await GET(
    makeGetRequest(
      {
        slug: KNOWN_SLIDER_SLUG,
        min: '0',
        max: '10',
        correctValue: '5',
      },
      '10.0.0.3'
    )
  );

  assert.equal(getRes.status, 200);
  const getPayload = (await getRes.json()) as {
    ok: boolean;
    slug: string;
    min: number;
    max: number;
    correctValue: number;
    realGuesses: number;
  };

  assert.equal(getPayload.ok, true);
  assert.equal(getPayload.slug, KNOWN_SLIDER_SLUG);
  assert.equal(getPayload.min, EXPECTED_MIN);
  assert.equal(getPayload.max, EXPECTED_MAX);
  assert.equal(getPayload.correctValue, EXPECTED_CORRECT);
  assert.equal(getPayload.realGuesses, 1);
});

test('daily-guess and daily-triple prefixed keys resolve to canonical fact and stored bounds', async () => {
  globalThis.__scrollyMemoryGuessHistogram?.clear();

  const dailyPost = await POST(
    makePostRequest(
      {
        slug: `daily-guess-2026-12-09-${KNOWN_SLIDER_SLUG}`,
        guess: 250,
        min: 0,
        max: 100,
      },
      '10.0.0.4'
    )
  );

  assert.equal(dailyPost.status, 200);
  const dailyPayload = (await dailyPost.json()) as {
    slug: string;
    min: number;
    max: number;
    correctValue: number;
    realGuesses: number;
  };
  assert.equal(dailyPayload.slug, KNOWN_SLIDER_SLUG);
  assert.equal(dailyPayload.min, EXPECTED_MIN);
  assert.equal(dailyPayload.max, EXPECTED_MAX);
  assert.equal(dailyPayload.correctValue, EXPECTED_CORRECT);
  assert.equal(dailyPayload.realGuesses, 1);

  const tripleGet = await GET(
    makeGetRequest(
      {
        slug: `daily-triple-2026-12-09-${KNOWN_SLIDER_SLUG}`,
      },
      '10.0.0.4'
    )
  );

  assert.equal(tripleGet.status, 200);
  const triplePayload = (await tripleGet.json()) as {
    slug: string;
    min: number;
    max: number;
    correctValue: number;
    realGuesses: number;
  };
  assert.equal(triplePayload.slug, KNOWN_SLIDER_SLUG);
  assert.equal(triplePayload.min, EXPECTED_MIN);
  assert.equal(triplePayload.max, EXPECTED_MAX);
  assert.equal(triplePayload.correctValue, EXPECTED_CORRECT);
  assert.equal(triplePayload.realGuesses, 1);
});

test('in-memory guess histogram store is capped at 1000 entries with LRU eviction', async () => {
  const store = new Map<
    string,
    { counts: Map<number, number>; min: number; max: number; bucketCount: number }
  >();
  for (let i = 0; i < 1000; i += 1) {
    store.set(`synthetic-seed-${i}`, {
      counts: new Map([[0, 1]]),
      min: 0,
      max: 100,
      bucketCount: 12,
    });
  }
  globalThis.__scrollyMemoryGuessHistogram = store;

  const postRes = await POST(
    makePostRequest(
      {
        slug: KNOWN_SLIDER_SLUG,
        guess: 243,
      },
      '10.0.0.5'
    )
  );

  assert.equal(postRes.status, 200);
  assert.equal(globalThis.__scrollyMemoryGuessHistogram?.size, 1000);
  assert.equal(globalThis.__scrollyMemoryGuessHistogram?.has('synthetic-seed-0'), false);
  assert.equal(globalThis.__scrollyMemoryGuessHistogram?.has('synthetic-seed-1'), true);
  assert.equal(globalThis.__scrollyMemoryGuessHistogram?.has(KNOWN_SLIDER_SLUG), true);
});
