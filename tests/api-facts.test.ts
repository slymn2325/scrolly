import assert from 'node:assert/strict';
import test from 'node:test';
import './helpers/register-loader.mjs';
import { GET } from '@/app/api/facts/route';
import { GET as GET_VOCAB } from '@/app/api/vocab/route';
import {
  isFactHydratedForLang,
  mergeFactCardPreferRicher,
  projectFactForFeed,
} from '@/lib/factProjection';
import type { FactCard } from '@/types/fact';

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
    assert.equal(res.headers.get('cache-control'), 'public, s-maxage=60, stale-while-revalidate=300');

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

    const vocabRes = await GET(makeFactsRequest('?limit=10&offset=0&includeVocabulary=1', '198.51.100.41'));
    assert.equal(vocabRes.status, 200);
    assert.equal(vocabRes.headers.get('cache-control'), 'public, s-maxage=60, stale-while-revalidate=300');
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

    const aliasRes = await GET(makeFactsRequest('?category=weird-records&limit=5', '198.51.100.42'));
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

test('GET /api/facts defaults limit to 30 while preserving explicit limits up to 500', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const defaultRes = await GET(makeFactsRequest('', '198.51.100.51'));
    assert.equal(defaultRes.status, 200);
    const defaultBody = (await defaultRes.json()) as {
      facts: FactCard[];
      limit: number;
      total: number;
      hasMore: boolean;
    };
    assert.equal(defaultBody.limit, 30);
    assert.equal(defaultBody.facts.length, Math.min(30, defaultBody.total));
    assert.equal(defaultBody.hasMore, defaultBody.total > 30);
    assert.ok(defaultBody.facts[0]?.tr && defaultBody.facts[0]?.en);

    const explicitRes = await GET(makeFactsRequest('?limit=60&offset=0', '198.51.100.51'));
    assert.equal(explicitRes.status, 200);
    const explicitBody = (await explicitRes.json()) as { facts: FactCard[]; limit: number; total: number };
    assert.equal(explicitBody.limit, 60);
    assert.equal(explicitBody.facts.length, Math.min(60, explicitBody.total));
  } finally {
    if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
  }
});

test('GET /api/facts supports opt-in view=feed projection with single locale and ids full hydration', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const trFeedRes = await GET(makeFactsRequest('?view=feed&lang=tr&offset=18&limit=24', '198.51.100.52'));
    assert.equal(trFeedRes.status, 200);
    assert.equal(trFeedRes.headers.get('cache-control'), 'public, s-maxage=60, stale-while-revalidate=300');
    const trFeedBody = (await trFeedRes.json()) as {
      facts: Array<{
        id: string;
        slug?: string;
        tr?: Record<string, unknown>;
        en?: Record<string, unknown>;
      }>;
      total: number;
      offset: number;
      limit: number;
      hasMore: boolean;
    };
    assert.equal(trFeedBody.offset, 18);
    assert.equal(trFeedBody.limit, 24);
    assert.ok(trFeedBody.facts.length > 0 && trFeedBody.facts.length <= 24);
    assert.equal(trFeedBody.hasMore, 18 + trFeedBody.facts.length < trFeedBody.total);

    for (const fact of trFeedBody.facts) {
      assert.ok(fact.tr && typeof fact.tr.title === 'string');
      assert.equal(fact.en, undefined);
      assert.equal(fact.tr.quiz, undefined);
      assert.equal(fact.tr.deepDiveDetail, undefined);
      assert.equal(typeof fact.slug, 'string');
      assert.equal(isFactHydratedForLang(fact as unknown as FactCard, 'tr'), false);
    }

    const enFeedRes = await GET(makeFactsRequest('?view=feed&lang=en&offset=0&limit=10', '198.51.100.52'));
    assert.equal(enFeedRes.status, 200);
    const enFeedBody = (await enFeedRes.json()) as {
      facts: Array<{ id: string; tr?: Record<string, unknown>; en?: Record<string, unknown> }>;
    };
    assert.equal(enFeedBody.facts.length, 10);
    for (const fact of enFeedBody.facts) {
      assert.ok(fact.en && typeof fact.en.title === 'string');
      assert.equal(fact.tr, undefined);
      assert.equal(fact.en.quiz, undefined);
      assert.equal(fact.en.deepDiveDetail, undefined);
    }

    const sampleIds = trFeedBody.facts.slice(0, 2).map((f) => f.id);
    const hydrateRes = await GET(
      makeFactsRequest(`?ids=${encodeURIComponent(sampleIds.join(','))}`, '198.51.100.52')
    );
    assert.equal(hydrateRes.status, 200);
    assert.equal(hydrateRes.headers.get('cache-control'), 'public, s-maxage=60, stale-while-revalidate=300');
    const hydrateBody = (await hydrateRes.json()) as { facts: FactCard[]; total: number };
    assert.equal(hydrateBody.facts.length, sampleIds.length);
    for (const fullFact of hydrateBody.facts) {
      assert.ok(fullFact.tr && fullFact.en);
      assert.ok(typeof fullFact.tr.deepDiveDetail === 'string' && fullFact.tr.deepDiveDetail.length > 0);
      assert.ok(fullFact.tr.quiz && typeof fullFact.tr.quiz.question === 'string');
      assert.equal(isFactHydratedForLang(fullFact, 'tr'), true);
      assert.equal(isFactHydratedForLang(fullFact, 'en'), true);
    }

    // Verify mergeFactCardPreferRicher preserves hydrated fields when slim updates arrive
    const slim = projectFactForFeed(hydrateBody.facts[0], 'tr') as unknown as FactCard;
    const merged = mergeFactCardPreferRicher(hydrateBody.facts[0], slim);
    assert.equal(isFactHydratedForLang(merged, 'tr'), true);
    assert.equal(isFactHydratedForLang(merged, 'en'), true);
  } finally {
    if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
  }
});

test('GET /api/facts?includeVocabulary=1 and GET /api/vocab support paginated vocabulary slices', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const res1 = await GET(
      makeFactsRequest('?limit=5&includeVocabulary=1', '198.51.100.53')
    );
    assert.equal(res1.status, 200);
    const body1 = (await res1.json()) as {
      vocabulary: Array<{ word: string }>;
      vocabOffset: number;
      vocabLimit: number;
      vocabTotal: number;
      vocabHasMore: boolean;
    };
    assert.equal(body1.vocabOffset, 0);
    assert.equal(body1.vocabLimit, 24);
    assert.equal(body1.vocabulary.length, Math.min(24, body1.vocabTotal));
    assert.equal(body1.vocabHasMore, body1.vocabTotal > 24);

    const res2 = await GET(
      makeFactsRequest('?limit=5&includeVocabulary=1&vocabOffset=24&vocabLimit=200', '198.51.100.53')
    );
    assert.equal(res2.status, 200);
    const body2 = (await res2.json()) as {
      vocabulary: Array<{ word: string }>;
      vocabOffset: number;
      vocabLimit: number;
      vocabTotal: number;
      vocabHasMore: boolean;
    };
    // vocabLimit is capped at 100
    assert.equal(body2.vocabOffset, 24);
    assert.equal(body2.vocabLimit, 100);
    assert.equal(body2.vocabTotal, body1.vocabTotal);
    const firstPageWords = new Set(body1.vocabulary.map((v) => v.word));
    for (const card of body2.vocabulary) {
      assert.equal(firstPageWords.has(card.word), false);
    }

    // Offset past 1000 returns clean empty page without throwing or truncating
    const past1000Res = await GET(
      makeFactsRequest('?limit=1&includeVocabulary=1&vocabOffset=1000&vocabLimit=24', '198.51.100.53')
    );
    assert.equal(past1000Res.status, 200);
    const past1000Body = (await past1000Res.json()) as {
      vocabulary: unknown[];
      vocabOffset: number;
      vocabLimit: number;
      vocabHasMore: boolean;
    };
    assert.equal(past1000Body.vocabOffset, 1000);
    assert.equal(past1000Body.vocabLimit, 24);
    assert.equal(past1000Body.vocabHasMore, false);

    // GET /api/vocab offset + hasMore pagination
    const vocabPage1Res = await GET_VOCAB(
      new Request('https://scrolly.live/api/vocab?nativeLang=tr&targetLang=en&offset=0&limit=10', {
        headers: { 'x-forwarded-for': '198.51.100.54' },
      })
    );
    assert.equal(vocabPage1Res.status, 200);
    const vocabPage1 = (await vocabPage1Res.json()) as {
      cards: Array<{ word: string }>;
      offset: number;
      limit: number;
      total: number;
      hasMore: boolean;
    };
    assert.equal(vocabPage1.offset, 0);
    assert.equal(vocabPage1.limit, 10);
    assert.equal(vocabPage1.cards.length, 10);
    assert.equal(vocabPage1.hasMore, vocabPage1.total > 10);

    const vocabPage2Res = await GET_VOCAB(
      new Request('https://scrolly.live/api/vocab?nativeLang=tr&targetLang=en&offset=10&limit=10', {
        headers: { 'x-forwarded-for': '198.51.100.54' },
      })
    );
    assert.equal(vocabPage2Res.status, 200);
    const vocabPage2 = (await vocabPage2Res.json()) as {
      cards: Array<{ word: string }>;
      offset: number;
      total: number;
      hasMore: boolean;
    };
    assert.equal(vocabPage2.offset, 10);
    assert.equal(vocabPage2.total, vocabPage1.total);
    const page1Words = new Set(vocabPage1.cards.map((c) => c.word));
    for (const card of vocabPage2.cards) {
      assert.equal(page1Words.has(card.word), false);
    }
  } finally {
    if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
  }
});
