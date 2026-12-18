import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import './helpers/register-loader.mjs';
import { GET } from '@/app/api/facts/route';
import { GET as GET_VOCAB } from '@/app/api/vocab/route';
import {
  fetchPaginatedFactsWithSourceServer,
  fetchPaginatedVocabularyWithSourceServer,
} from '@/lib/db';
import {
  isFactHydratedForLang,
  mergeFactCardPreferRicher,
  projectFactForFeed,
} from '@/lib/factProjection';
import type { FactCard } from '@/types/fact';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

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

test('GET /api/facts and GET /api/vocab maintain accurate total counts and exact last-page / offset >= total boundaries', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    // Walk all pages of /api/facts and verify sum of unique IDs === total
    const seenFactIds = new Set<string>();
    let offset = 0;
    const pageSize = 50;
    let expectedTotal = -1;
    let pages = 0;

    while (pages < 50) {
      const res = await GET(
        makeFactsRequest(`?limit=${pageSize}&offset=${offset}`, '198.51.100.61')
      );
      assert.equal(res.status, 200);
      const body = (await res.json()) as {
        facts: Array<{ id: string }>;
        total: number;
        offset: number;
        limit: number;
        hasMore: boolean;
      };
      if (expectedTotal === -1) expectedTotal = body.total;
      assert.equal(body.total, expectedTotal);
      assert.equal(body.offset, offset);
      assert.equal(body.limit, pageSize);

      for (const fact of body.facts) {
        assert.equal(seenFactIds.has(fact.id), false, `Duplicate fact ID ${fact.id}`);
        seenFactIds.add(fact.id);
      }

      offset += body.facts.length;
      pages += 1;
      if (!body.hasMore) {
        assert.equal(offset, expectedTotal);
        break;
      }
      assert.ok(body.facts.length > 0);
    }
    assert.equal(seenFactIds.size, expectedTotal);

    // Exact last-page multiple: offset + limit === total => hasMore === false
    const exactLimit = Math.min(10, expectedTotal);
    const exactLastOffset = expectedTotal - exactLimit;
    const exactLastRes = await GET(
      makeFactsRequest(`?limit=${exactLimit}&offset=${exactLastOffset}`, '198.51.100.61')
    );
    assert.equal(exactLastRes.status, 200);
    const exactLastBody = (await exactLastRes.json()) as {
      facts: FactCard[];
      total: number;
      hasMore: boolean;
    };
    assert.equal(exactLastBody.facts.length, exactLimit);
    assert.equal(exactLastBody.total, expectedTotal);
    assert.equal(exactLastBody.hasMore, false);

    // offset === total and offset > total => empty list, hasMore === false, total preserved
    for (const boundaryOffset of [expectedTotal, expectedTotal + 50]) {
      const oobRes = await GET(
        makeFactsRequest(`?limit=10&offset=${boundaryOffset}`, '198.51.100.61')
      );
      assert.equal(oobRes.status, 200);
      const oobBody = (await oobRes.json()) as {
        facts: FactCard[];
        total: number;
        offset: number;
        hasMore: boolean;
      };
      assert.equal(oobBody.facts.length, 0);
      assert.equal(oobBody.total, expectedTotal);
      assert.equal(oobBody.offset, boundaryOffset);
      assert.equal(oobBody.hasMore, false);
    }

    // Same exact-multiple and offset >= total checks for /api/vocab (local seed tr->en)
    const vocabFirstRes = await GET_VOCAB(
      new Request('https://scrolly.live/api/vocab?nativeLang=tr&targetLang=en&offset=0&limit=10', {
        headers: { 'x-forwarded-for': '198.51.100.62' },
      })
    );
    assert.equal(vocabFirstRes.status, 200);
    const vocabFirst = (await vocabFirstRes.json()) as { total: number };
    const vocabExactLimit = Math.min(10, vocabFirst.total);
    const vocabExactOffset = vocabFirst.total - vocabExactLimit;

    const vocabExactRes = await GET_VOCAB(
      new Request(
        `https://scrolly.live/api/vocab?nativeLang=tr&targetLang=en&offset=${vocabExactOffset}&limit=${vocabExactLimit}`,
        { headers: { 'x-forwarded-for': '198.51.100.62' } }
      )
    );
    assert.equal(vocabExactRes.status, 200);
    const vocabExact = (await vocabExactRes.json()) as {
      cards: unknown[];
      total: number;
      hasMore: boolean;
    };
    assert.equal(vocabExact.cards.length, vocabExactLimit);
    assert.equal(vocabExact.total, vocabFirst.total);
    assert.equal(vocabExact.hasMore, false);

    const vocabOobRes = await GET_VOCAB(
      new Request(
        `https://scrolly.live/api/vocab?nativeLang=tr&targetLang=en&offset=${vocabFirst.total}&limit=10`,
        { headers: { 'x-forwarded-for': '198.51.100.62' } }
      )
    );
    assert.equal(vocabOobRes.status, 200);
    const vocabOob = (await vocabOobRes.json()) as {
      cards: unknown[];
      total: number;
      hasMore: boolean;
    };
    assert.equal(vocabOob.cards.length, 0);
    assert.equal(vocabOob.total, vocabFirst.total);
    assert.equal(vocabOob.hasMore, false);
  } finally {
    if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
  }
});

test('Empty list handling: 0 facts, 0 vocabulary, and empty category return clean 200 responses with hasMore: false', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  const g = globalThis as typeof globalThis & {
    __scrollySeedFactsCache?: {
      facts: FactCard[];
      byKey: Map<string, FactCard>;
      byId: Map<string, FactCard>;
    };
  };
  const prevSeedCache = g.__scrollySeedFactsCache;
  delete process.env.DATABASE_URL;

  try {
    // 0 matching facts via ids
    const missingIdsRes = await GET(
      makeFactsRequest('?ids=nonexistent-fact-id-999999', '198.51.100.63')
    );
    assert.equal(missingIdsRes.status, 200);
    const missingIdsBody = (await missingIdsRes.json()) as {
      facts: unknown[];
      total: number;
      hasMore: boolean;
    };
    assert.deepEqual(missingIdsBody.facts, []);
    assert.equal(missingIdsBody.total, 0);
    assert.equal(missingIdsBody.hasMore, false);

    // 0 vocabulary for a language pair without local seed cards (en -> es)
    const emptyVocabRes = await GET_VOCAB(
      new Request('https://scrolly.live/api/vocab?nativeLang=en&targetLang=es&offset=0&limit=24', {
        headers: { 'x-forwarded-for': '198.51.100.63' },
      })
    );
    assert.equal(emptyVocabRes.status, 200);
    const emptyVocabBody = (await emptyVocabRes.json()) as {
      cards: unknown[];
      total: number;
      hasMore: boolean;
    };
    assert.deepEqual(emptyVocabBody.cards, []);
    assert.equal(emptyVocabBody.total, 0);
    assert.equal(emptyVocabBody.hasMore, false);

    const directEmptyVocab = await fetchPaginatedVocabularyWithSourceServer({
      nativeLang: 'en',
      targetLang: 'es',
      offset: 0,
      limit: 24,
    });
    assert.deepEqual(directEmptyVocab.vocabulary, []);
    assert.equal(directEmptyVocab.total, 0);
    assert.equal(directEmptyVocab.hasMore, false);

    // 0 facts overall and empty category when seed store is empty
    g.__scrollySeedFactsCache = {
      facts: [],
      byKey: new Map<string, FactCard>(),
      byId: new Map<string, FactCard>(),
    };

    const zeroFactsRes = await GET(makeFactsRequest('?limit=18&offset=0', '198.51.100.63'));
    assert.equal(zeroFactsRes.status, 200);
    const zeroFactsBody = (await zeroFactsRes.json()) as {
      facts: unknown[];
      total: number;
      hasMore: boolean;
    };
    assert.deepEqual(zeroFactsBody.facts, []);
    assert.equal(zeroFactsBody.total, 0);
    assert.equal(zeroFactsBody.hasMore, false);

    const emptyCategoryRes = await GET(
      makeFactsRequest('?category=mythology&limit=18&offset=0', '198.51.100.63')
    );
    assert.equal(emptyCategoryRes.status, 200);
    const emptyCategoryBody = (await emptyCategoryRes.json()) as {
      facts: unknown[];
      total: number;
      hasMore: boolean;
    };
    assert.deepEqual(emptyCategoryBody.facts, []);
    assert.equal(emptyCategoryBody.total, 0);
    assert.equal(emptyCategoryBody.hasMore, false);

    const directEmptyCategory = await fetchPaginatedFactsWithSourceServer({
      category: 'mythology',
      offset: 0,
      limit: 18,
    });
    assert.deepEqual(directEmptyCategory.facts, []);
    assert.equal(directEmptyCategory.total, 0);
    assert.equal(directEmptyCategory.hasMore, false);
  } finally {
    g.__scrollySeedFactsCache = prevSeedCache;
    if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
  }
});

test('Postgres SQL pagination enforces exact-multiple boundaries and vocabulary pagination past 1000 rows', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  const g = globalThis as typeof globalThis & {
    __scrollyPgPool?: unknown;
    __scrollySchemaReadyPromise?: Promise<void>;
  };
  const prevPool = g.__scrollyPgPool;
  const prevSchemaPromise = g.__scrollySchemaReadyPromise;

  const TOTAL_FACTS = 60;
  const TOTAL_VOCAB = 1250;
  const executedSql: string[] = [];

  const mockFactRows = Array.from({ length: TOTAL_FACTS }, (_, idx) => {
    const n = idx + 1;
    return {
      id: n,
      slug: `mock-fact-${n}`,
      category: n % 2 === 0 ? 'space' : 'science',
      title_tr: `TR Baslik ${n}`,
      title_en: `EN Title ${n}`,
      summary_tr: `TR ozet ${n}`,
      summary_en: `EN summary ${n}`,
      detail_tr: `TR detay ${n}`,
      detail_en: `EN detail ${n}`,
      emoji: '🔬',
      tag_tr: 'Bilim',
      tag_en: 'Science',
      source_name: 'Scrolly Test',
      source_hint_tr: 'Test',
      source_hint_en: 'Test',
      quiz_question_tr: `TR soru ${n}?`,
      quiz_question_en: `EN question ${n}?`,
      quiz_options_tr: ['A', 'B', 'C', 'D'],
      quiz_options_en: ['A', 'B', 'C', 'D'],
      quiz_correct_index: 0,
      created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, TOTAL_FACTS - idx)).toISOString(),
    };
  });

  const mockVocabRows = Array.from({ length: TOTAL_VOCAB }, (_, idx) => {
    const n = idx + 1;
    return {
      id: `vocab-mock-${n}`,
      word: `word_${String(n).padStart(4, '0')}`,
      phonetic: `/wɜːrd${n}/`,
      part_of_speech: 'noun',
      cefr_level: 'B2',
      synonyms: ['term'],
      meaning_tr: `Anlam ${n}`,
      definition_en: `Definition ${n}`,
      example_en: `Example ${n}`,
      example_tr: `Ornek ${n}`,
      quiz_options: [`Anlam ${n}`, 'Yanlis 1', 'Yanlis 2', 'Yanlis 3'],
      correct_index: 0,
      target_lang: 'en',
      native_lang: 'tr',
      created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, TOTAL_VOCAB - idx)).toISOString(),
    };
  });

  const mockPool = {
    query: async (sql: string, params: unknown[] = []) => {
      executedSql.push(sql);
      if (sql.includes('COUNT(*)::text AS total FROM facts')) {
        return { rows: [{ total: String(TOTAL_FACTS) }] };
      }
      if (sql.includes('SELECT * FROM facts')) {
        const limit = Number(params[params.length - 2] ?? 30);
        const offset = Number(params[params.length - 1] ?? 0);
        return { rows: mockFactRows.slice(offset, offset + limit) };
      }
      if (sql.includes('COUNT(*)::text AS total FROM vocabulary_cards')) {
        return { rows: [{ total: String(TOTAL_VOCAB) }] };
      }
      if (sql.includes('FROM vocabulary_cards')) {
        const limit = Number(params[params.length - 2] ?? 24);
        const offset = Number(params[params.length - 1] ?? 0);
        return { rows: mockVocabRows.slice(offset, offset + limit) };
      }
      return { rows: [] };
    },
  };

  process.env.DATABASE_URL = 'postgres://mock-user:mock-pass@127.0.0.1:5432/scrolly_test';
  g.__scrollyPgPool = mockPool as unknown as typeof g.__scrollyPgPool;
  g.__scrollySchemaReadyPromise = Promise.resolve();

  try {
    // Facts exact multiple of limit (60 total, limit 20): page 2 (offset=40) => 20 items, hasMore=false
    const factsExactLast = await GET(makeFactsRequest('?offset=40&limit=20', '198.51.100.64'));
    assert.equal(factsExactLast.status, 200);
    const factsExactBody = (await factsExactLast.json()) as {
      source: string;
      facts: FactCard[];
      total: number;
      hasMore: boolean;
    };
    assert.equal(factsExactBody.source, 'postgres');
    assert.equal(factsExactBody.total, TOTAL_FACTS);
    assert.equal(factsExactBody.facts.length, 20);
    assert.equal(factsExactBody.hasMore, false);

    // Facts offset >= total (offset=60 and offset=80) => 0 items, hasMore=false
    const factsOob = await GET(makeFactsRequest('?offset=60&limit=20', '198.51.100.64'));
    assert.equal(factsOob.status, 200);
    const factsOobBody = (await factsOob.json()) as {
      facts: FactCard[];
      total: number;
      hasMore: boolean;
    };
    assert.equal(factsOobBody.facts.length, 0);
    assert.equal(factsOobBody.total, TOTAL_FACTS);
    assert.equal(factsOobBody.hasMore, false);

    // Vocabulary pagination past 1000 rows via /api/facts?includeVocabulary=1
    const vocabPast1000Res = await GET(
      makeFactsRequest('?limit=5&includeVocabulary=1&vocabOffset=1000&vocabLimit=24', '198.51.100.64')
    );
    assert.equal(vocabPast1000Res.status, 200);
    const vocabPast1000 = (await vocabPast1000Res.json()) as {
      vocabulary: Array<{ word: string }>;
      vocabOffset: number;
      vocabLimit: number;
      vocabTotal: number;
      vocabHasMore: boolean;
    };
    assert.equal(vocabPast1000.vocabOffset, 1000);
    assert.equal(vocabPast1000.vocabLimit, 24);
    assert.equal(vocabPast1000.vocabTotal, TOTAL_VOCAB);
    assert.equal(vocabPast1000.vocabulary.length, 24);
    assert.equal(vocabPast1000.vocabulary[0]?.word, 'word_1001');
    assert.equal(vocabPast1000.vocabulary[23]?.word, 'word_1024');
    assert.equal(vocabPast1000.vocabHasMore, true);

    // Exact last vocabulary page past 1000 rows (1226 + 24 === 1250) => hasMore=false
    const vocabExactLastRes = await GET(
      makeFactsRequest('?limit=5&includeVocabulary=1&vocabOffset=1226&vocabLimit=24', '198.51.100.64')
    );
    assert.equal(vocabExactLastRes.status, 200);
    const vocabExactLast = (await vocabExactLastRes.json()) as {
      vocabulary: Array<{ word: string }>;
      vocabTotal: number;
      vocabHasMore: boolean;
    };
    assert.equal(vocabExactLast.vocabTotal, TOTAL_VOCAB);
    assert.equal(vocabExactLast.vocabulary.length, 24);
    assert.equal(vocabExactLast.vocabulary[0]?.word, 'word_1227');
    assert.equal(vocabExactLast.vocabulary[23]?.word, 'word_1250');
    assert.equal(vocabExactLast.vocabHasMore, false);

    // Vocabulary offset === total (1250) => empty list, hasMore=false
    const vocabOobRes = await GET(
      makeFactsRequest('?limit=5&includeVocabulary=1&vocabOffset=1250&vocabLimit=24', '198.51.100.64')
    );
    assert.equal(vocabOobRes.status, 200);
    const vocabOob = (await vocabOobRes.json()) as {
      vocabulary: unknown[];
      vocabTotal: number;
      vocabHasMore: boolean;
    };
    assert.equal(vocabOob.vocabulary.length, 0);
    assert.equal(vocabOob.vocabTotal, TOTAL_VOCAB);
    assert.equal(vocabOob.vocabHasMore, false);

    // GET /api/vocab past 1000 rows + exact last page + offset >= total
    const apiVocabPast1000 = await GET_VOCAB(
      new Request('https://scrolly.live/api/vocab?nativeLang=tr&targetLang=en&offset=1000&limit=24', {
        headers: { 'x-forwarded-for': '198.51.100.65' },
      })
    );
    assert.equal(apiVocabPast1000.status, 200);
    const apiVocabBody = (await apiVocabPast1000.json()) as {
      cards: Array<{ word: string }>;
      total: number;
      hasMore: boolean;
    };
    assert.equal(apiVocabBody.total, TOTAL_VOCAB);
    assert.equal(apiVocabBody.cards.length, 24);
    assert.equal(apiVocabBody.cards[0]?.word, 'word_1001');
    assert.equal(apiVocabBody.hasMore, true);

    const apiVocabExactLast = await GET_VOCAB(
      new Request('https://scrolly.live/api/vocab?nativeLang=tr&targetLang=en&offset=1226&limit=24', {
        headers: { 'x-forwarded-for': '198.51.100.65' },
      })
    );
    assert.equal(apiVocabExactLast.status, 200);
    const apiVocabLastBody = (await apiVocabExactLast.json()) as {
      cards: Array<{ word: string }>;
      total: number;
      hasMore: boolean;
    };
    assert.equal(apiVocabLastBody.cards.length, 24);
    assert.equal(apiVocabLastBody.total, TOTAL_VOCAB);
    assert.equal(apiVocabLastBody.hasMore, false);

    // Ensure no hardcoded LIMIT 1000 cap exists in executed SQL
    for (const sql of executedSql) {
      assert.equal(/LIMIT\s+1000\b/i.test(sql), false, `Unexpected LIMIT 1000 in SQL: ${sql}`);
    }
  } finally {
    g.__scrollyPgPool = prevPool;
    g.__scrollySchemaReadyPromise = prevSchemaPromise;
    if (prevDbUrl !== undefined) {
      process.env.DATABASE_URL = prevDbUrl;
    } else {
      delete process.env.DATABASE_URL;
    }
  }
});

test('Homepage SSR bounds initial payloads to 18 facts / 24 vocab and preserves SEO sr-only directory links', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const homeScreenSource = fs.readFileSync(
      path.join(repoRoot, 'components/HomeScreen.tsx'),
      'utf8'
    );
    assert.ok(homeScreenSource.includes('const INITIAL_SSR_FACTS_LIMIT = 18;'));
    assert.ok(homeScreenSource.includes('const INITIAL_SSR_VOCAB_LIMIT = 24;'));
    assert.ok(homeScreenSource.includes('fetchPaginatedFactsWithSourceServer({ offset: 0, limit: INITIAL_SSR_FACTS_LIMIT })'));
    assert.ok(homeScreenSource.includes('initialFactsTotal={factsPage.total}'));
    assert.ok(homeScreenSource.includes('initialFactsHasMore={factsPage.hasMore}'));
    assert.ok(homeScreenSource.includes('aria-label="Scrolly Overview" className="sr-only"'));
    assert.ok(homeScreenSource.includes('aria-label="Site Directory" className="sr-only"'));
    assert.ok(homeScreenSource.includes('TRUST_LINKS'));
    assert.ok(homeScreenSource.includes('CATEGORY_ROUTE_SLUGS'));
    assert.ok(homeScreenSource.includes('Word Lab Kelimeleri'));

    const ssrPage = await fetchPaginatedFactsWithSourceServer({ offset: 0, limit: 18 });
    assert.equal(ssrPage.facts.length, Math.min(18, ssrPage.total));
    assert.equal(ssrPage.hasMore, ssrPage.total > 18);
  } finally {
    if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
  }
});
