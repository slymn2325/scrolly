import assert from 'node:assert/strict';
import test from 'node:test';
import './helpers/register-loader.mjs';
import { GET } from '@/app/api/facts/route';

function makeFactsRequest(query = '', ip = '198.51.100.40'): Request {
  return new Request(`https://scrolly.live/api/facts${query}`, {
    method: 'GET',
    headers: {
      'x-forwarded-for': ip,
    },
  });
}

test('GET /api/facts returns seeded disk facts, vocabulary, and pagination metadata without Postgres', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const res = await GET(makeFactsRequest('?limit=10&offset=0', '198.51.100.41'));
    assert.equal(res.status, 200);
    assert.equal(
      res.headers.get('cache-control'),
      'public, s-maxage=60, stale-while-revalidate=300'
    );

    const body = (await res.json()) as {
      source: string;
      facts: Array<{ id: string; category: string; tr: unknown; en: unknown }>;
      vocabulary?: unknown[];
      total: number;
      offset: number;
      limit: number;
      hasMore: boolean;
    };

    assert.ok(Array.isArray(body.facts) && body.facts.length === 10);
    assert.equal(body.vocabulary, undefined);
    assert.ok(body.total >= 10);
    assert.equal(body.offset, 0);
    assert.equal(body.limit, 10);
    assert.equal(body.hasMore, body.total > 10);

    for (const fact of body.facts) {
      assert.equal(typeof fact.id, 'string');
      assert.ok(fact.tr && typeof fact.tr === 'object');
      assert.ok(fact.en && typeof fact.en === 'object');
    }

    const vocabRes = await GET(
      makeFactsRequest('?limit=10&offset=0&includeVocabulary=1', '198.51.100.41')
    );
    assert.equal(vocabRes.status, 200);
    assert.equal(
      vocabRes.headers.get('cache-control'),
      'public, s-maxage=60, stale-while-revalidate=300'
    );
    const vocabBody = (await vocabRes.json()) as { vocabulary?: unknown[] };
    assert.ok(Array.isArray(vocabBody.vocabulary));
  } finally {
    if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
  }
});

test('GET /api/facts supports category filtering and legacy category aliases', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const spaceRes = await GET(makeFactsRequest('?category=space&limit=5', '198.51.100.42'));
    assert.equal(spaceRes.status, 200);
    const spaceBody = (await spaceRes.json()) as {
      facts: Array<{ category: string }>;
      total: number;
    };
    assert.ok(spaceBody.total > 0);
    assert.ok(spaceBody.facts.every((f) => f.category === 'space'));

    const aliasRes = await GET(
      makeFactsRequest('?category=weird-records&limit=5', '198.51.100.42')
    );
    assert.equal(aliasRes.status, 200);
    const aliasBody = (await aliasRes.json()) as {
      facts: Array<{ category: string }>;
      total: number;
    };
    assert.ok(aliasBody.total > 0);
    assert.ok(aliasBody.facts.every((f) => f.category === 'records'));

    const trAliasRes = await GET(makeFactsRequest('?category=istatistik&limit=5', '198.51.100.42'));
    assert.equal(trAliasRes.status, 200);
    const trAliasBody = (await trAliasRes.json()) as {
      facts: Array<{ category: string }>;
      total: number;
    };
    assert.ok(trAliasBody.total > 0);
    assert.ok(trAliasBody.facts.every((f) => f.category === 'statistics'));
  } finally {
    if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
  }
});

test('GET /api/facts enforces per-IP rate limiting with 429 and Retry-After', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const ip = '198.51.100.49';
    globalThis.__scrollyRateLimitStore?.set(`facts_get:${ip}`, {
      count: 120,
      resetAt: Date.now() + 30_000,
    });

    const res = await GET(makeFactsRequest('?limit=5', ip));
    assert.equal(res.status, 429);
    assert.equal(res.headers.get('cache-control'), 'no-store, max-age=0');
    assert.ok(Number(res.headers.get('retry-after')) >= 1);
    assert.deepEqual(await res.json(), { ok: false, error: 'rate_limited' });
  } finally {
    if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
  }
});
