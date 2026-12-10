import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import { registerTsAliasLoader } from '../scripts/ts-alias-loader.mjs';

registerTsAliasLoader();

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FACTS_DIR = path.join(ROOT_DIR, 'public', 'data', 'facts');

const { isBannedCliche } = await import('../lib/aiCardGenerator.ts');
const { pickRelatedSlugsAndSeries } = await import('../lib/factGraphLinker.ts');
const { selectBalancedCardType, selectUnderrepresentedCardTypes, runCardGenerationDryRun } =
  await import('../lib/herokuCardScheduler.ts');
const { seedInitialFactsIfEmpty } = await import('../lib/db.ts');

test('seed catalog covers all 17 categories with >= 10 cards each, interactive quotas, graph links, and series clusters', () => {
  const files = fs
    .readdirSync(FACTS_DIR)
    .filter((file) => file.endsWith('.json') && file !== 'facts.json')
    .sort();

  assert.equal(files.length, 17, `Expected 17 category JSON shards, found ${files.length}`);

  interface SeedCatalogLocale {
    slug?: string;
    title?: string;
    sourceUrl?: string;
    guessChallenge?: { correctValue?: string | number | null };
  }

  interface SeedCatalogCard {
    id: string;
    slug?: string;
    category: string;
    cardType?: string;
    sourceUrl?: string;
    seriesSlug?: string;
    relatedSlugs?: string[];
    mythFact?: {
      claim_tr?: string;
      claim_en?: string;
      explanation_tr?: string;
      explanation_en?: string;
      verdict: string;
    };
    timelineEvents?: Array<{
      year?: string | number;
      title_tr?: string;
      title_en?: string;
      detail_tr?: string;
      detail_en?: string;
    }>;
    en?: SeedCatalogLocale;
    tr?: SeedCatalogLocale;
    [key: string]: unknown;
  }

  const allCards: SeedCatalogCard[] = [];
  const allSlugs = new Set<string>();
  const allIds = new Set<string>();
  const seriesCounts = new Map<string, number>();

  for (const file of files) {
    const category = file.replace(/\.json$/, '');
    const cards = JSON.parse(fs.readFileSync(path.join(FACTS_DIR, file), 'utf8'));
    assert.ok(Array.isArray(cards), `${file} must be a JSON array`);
    assert.ok(
      cards.length >= 10,
      `Category ${category} must have >= 10 cards, found ${cards.length}`
    );

    for (const card of cards) {
      const slug = String(card.en?.slug || card.slug || card.tr?.slug || '').trim();
      assert.ok(slug.length > 0, `Card ${card.id} is missing a canonical slug`);
      assert.ok(!allSlugs.has(slug), `Duplicate slug detected: ${slug}`);
      assert.ok(!allIds.has(card.id), `Duplicate id detected: ${card.id}`);
      allSlugs.add(slug);
      allIds.add(card.id);
      allCards.push(card);
    }
  }

  assert.ok(allCards.length >= 170, `Expected >= 170 unique seed cards, found ${allCards.length}`);

  let mythCount = 0;
  let timelineCount = 0;

  const expandedCategories = new Set([
    'art_design',
    'economics',
    'etymology',
    'everyday_physics',
    'food_science',
    'geography',
    'mythology',
    'philosophy',
    'psychology',
    'tech_ai',
  ]);

  for (const card of allCards) {
    const slug = String(card.en?.slug || card.slug || card.tr?.slug || '').trim();
    const cardType = card.cardType || 'fact';

    if (cardType === 'myth_fact') {
      mythCount += 1;
      assert.ok(card.mythFact, `myth_fact card ${slug} missing mythFact payload`);
      assert.ok(card.mythFact.claim_tr, `myth_fact card ${slug} missing claim_tr`);
      assert.ok(card.mythFact.claim_en, `myth_fact card ${slug} missing claim_en`);
      assert.ok(card.mythFact.explanation_tr, `myth_fact card ${slug} missing explanation_tr`);
      assert.ok(card.mythFact.explanation_en, `myth_fact card ${slug} missing explanation_en`);
      assert.ok(
        ['myth', 'fact', 'nuanced'].includes(card.mythFact.verdict),
        `myth_fact card ${slug} has invalid verdict: ${card.mythFact.verdict}`
      );
    } else if (cardType === 'timeline') {
      timelineCount += 1;
      assert.ok(
        Array.isArray(card.timelineEvents) && card.timelineEvents.length >= 3,
        `timeline card ${slug} must have >= 3 events`
      );
      for (const ev of card.timelineEvents) {
        assert.ok(ev.year, `timeline event on ${slug} missing year`);
        assert.ok(ev.title_tr, `timeline event on ${slug} missing title_tr`);
        assert.ok(ev.title_en, `timeline event on ${slug} missing title_en`);
        assert.ok(ev.detail_tr, `timeline event on ${slug} missing detail_tr`);
        assert.ok(ev.detail_en, `timeline event on ${slug} missing detail_en`);
      }
    }

    assert.ok(
      Array.isArray(card.relatedSlugs) && card.relatedSlugs.length === 3,
      `Card ${slug} must have 3 relatedSlugs`
    );
    for (const rel of card.relatedSlugs) {
      assert.notEqual(rel, slug, `Card ${slug} cannot link to itself`);
      assert.ok(allSlugs.has(rel), `Card ${slug} links to missing slug ${rel}`);
    }

    assert.ok(
      typeof card.seriesSlug === 'string' && card.seriesSlug.trim().length > 0,
      `Card ${slug} must belong to a seriesSlug cluster`
    );
    seriesCounts.set(card.seriesSlug, (seriesCounts.get(card.seriesSlug) || 0) + 1);

    const srcUrl = String(card.sourceUrl || card.en?.sourceUrl || card.tr?.sourceUrl || '');
    assert.ok(srcUrl.startsWith('https://'), `Card ${slug} must have https sourceUrl: ${srcUrl}`);
    const parsedUrl = new URL(srcUrl);
    assert.ok(
      parsedUrl.pathname && parsedUrl.pathname !== '/',
      `Card ${slug} must have a deep primary sourceUrl, not root homepage: ${srcUrl}`
    );

    const idNum = Number(String(card.id).split('-').pop());
    if (expandedCategories.has(card.category) && Number.isFinite(idNum) && idNum >= 4) {
      assert.equal(
        isBannedCliche(card),
        false,
        `New seed card ${card.id} triggered banned cliché detector`
      );
      const ans = card.en?.guessChallenge?.correctValue;
      if (ans != null && String(ans).length >= 2) {
        assert.ok(
          !String(card.en?.title || '').includes(String(ans)),
          `Anti-spoiler violation on ${card.id} EN title (${ans})`
        );
        assert.ok(
          !String(card.tr?.title || '').includes(String(ans)),
          `Anti-spoiler violation on ${card.id} TR title (${ans})`
        );
      }
    }
  }

  for (const [series, count] of seriesCounts.entries()) {
    assert.ok(
      count >= 5 && count <= 7,
      `Series cluster ${series} has ${count} cards (expected 5..7)`
    );
  }

  const mythPct = (mythCount / allCards.length) * 100;
  const timelinePct = (timelineCount / allCards.length) * 100;
  assert.ok(mythPct >= 15, `Expected myth_fact >= 15%, got ${mythPct.toFixed(2)}%`);
  assert.ok(timelinePct >= 10, `Expected timeline >= 10%, got ${timelinePct.toFixed(2)}%`);
});

test('selectBalancedCardType selects underrepresented interactive formats even when limit=1', () => {
  assert.equal(selectBalancedCardType({ total: 0, fact: 0, myth_fact: 0, timeline: 0 }), 'fact');

  // Myth is at 0% (deficit 0.18), timeline at 0% (deficit 0.12) -> myth_fact wins
  assert.equal(
    selectBalancedCardType({ total: 100, fact: 100, myth_fact: 0, timeline: 0 }),
    'myth_fact'
  );

  // Myth met (20%), timeline underrepresented (5% < 12%) -> timeline wins
  assert.equal(
    selectBalancedCardType({ total: 100, fact: 75, myth_fact: 20, timeline: 5 }),
    'timeline'
  );

  // Both quotas met -> standard fact
  assert.equal(
    selectBalancedCardType({ total: 100, fact: 68, myth_fact: 19, timeline: 13 }),
    'fact'
  );
});

test('selectUnderrepresentedCardTypes respects limit=1 and returns valid formats offline', async () => {
  const pickedOne = await selectUnderrepresentedCardTypes(1);
  assert.equal(pickedOne.length, 1);
  assert.ok(['fact', 'myth_fact', 'timeline'].includes(pickedOne[0]));

  const pickedThree = await selectUnderrepresentedCardTypes(3);
  assert.equal(pickedThree.length, 3);
  for (const fmt of pickedThree) {
    assert.ok(['fact', 'myth_fact', 'timeline'].includes(fmt));
  }
});

test('pickRelatedSlugsAndSeries returns up to 3 verified non-self related slugs and manages < 7 series clusters', () => {
  const peers = [
    {
      slug: 'space-a',
      category: 'space',
      title_en: 'Mars dust storms',
      summary_en: 'Mars wind',
      series_slug: 'space-series-1',
    },
    {
      slug: 'space-b',
      category: 'space',
      title_en: 'Mars volcanoes',
      summary_en: 'Olympus Mons',
      series_slug: 'space-series-1',
    },
    {
      slug: 'space-c',
      category: 'space',
      title_en: 'Saturn rings',
      summary_en: 'Ice rings',
      series_slug: 'space-series-1',
    },
    {
      slug: 'nature-a',
      category: 'nature',
      title_en: 'Deep ocean',
      summary_en: 'Trenches',
      series_slug: 'nature-series-1',
    },
  ];

  const links = pickRelatedSlugsAndSeries(
    {
      slug: 'new-mars-card',
      category: 'space',
      titleEn: 'Mars blue sunset',
      summaryEn: 'Mars dust scatters light',
    },
    peers
  );

  assert.equal(links.relatedSlugs.length, 3);
  assert.ok(!links.relatedSlugs.includes('new-mars-card'));
  assert.equal(links.relatedSlugs[0], 'space-a'); // Highest lexical + category overlap
  assert.equal(links.seriesSlug, 'space-series-1'); // Cluster size 3 < 7

  // When existing cluster already has 7 cards, opens space-series-2
  const fullClusterPeers = Array.from({ length: 7 }, (_, i) => ({
    slug: `space-full-${i}`,
    category: 'space',
    title_en: `Space fact ${i}`,
    summary_en: `Summary ${i}`,
    series_slug: 'space-series-1',
  }));
  const fullLinks = pickRelatedSlugsAndSeries(
    { slug: 'space-overflow', category: 'space', titleEn: 'Space overflow', summaryEn: 'Summary' },
    fullClusterPeers
  );
  assert.equal(fullLinks.seriesSlug, 'space-series-2');
});

test('seedInitialFactsIfEmpty skips when complete and backfills interactive/graph columns when missing', async () => {
  const skipQueries: string[] = [];
  const completePool = {
    query: async (sql: string, params?: unknown[]) => {
      skipQueries.push(sql);
      const totalSeeds = Array.isArray(params?.[0]) ? params[0].length : 176;
      return {
        rows: [
          {
            total: totalSeeds,
            stats_count: 10,
            seeded_static_count: totalSeeds,
            missing_static_fields: 0,
          },
        ],
      };
    },
  } as unknown as Pool;

  await seedInitialFactsIfEmpty(completePool);
  assert.equal(
    skipQueries.length,
    1,
    'Should exit early after skip guard when all columns are populated'
  );

  const backfillQueries: string[] = [];
  const backfillPool = {
    query: async (sql: string, params?: unknown[]) => {
      backfillQueries.push(sql);
      if (backfillQueries.length === 1) {
        const totalSeeds = Array.isArray(params?.[0]) ? params[0].length : 176;
        return {
          rows: [
            {
              total: totalSeeds,
              stats_count: 10,
              seeded_static_count: totalSeeds,
              missing_static_fields: 18,
            },
          ],
        };
      }
      return { rows: [], rowCount: 1 };
    },
  } as unknown as Pool;

  await seedInitialFactsIfEmpty(backfillPool);
  const upsertSql = backfillQueries.find((q) => q.includes('ON CONFLICT (slug) DO UPDATE'));
  assert.ok(upsertSql, 'Should run ON CONFLICT (slug) DO UPDATE when backfill columns are missing');
  assert.ok(upsertSql.includes('card_type = CASE'));
  assert.ok(upsertSql.includes('THEN EXCLUDED.card_type'));
  assert.ok(upsertSql.includes('myth_fact_payload = COALESCE'));
  assert.ok(upsertSql.includes('timeline_payload = COALESCE'));
  assert.ok(upsertSql.includes('related_slugs = CASE'));
  assert.ok(upsertSql.includes('series_slug = COALESCE'));
});

test('runCardGenerationDryRun verifies unified prompt with engagement context, anti-cliché, and 17 categories', async () => {
  const report = await runCardGenerationDryRun();
  assert.equal(report.categoryCount, 17);
  assert.ok(report.seedFactCount >= 170);
  assert.equal(report.promptIncludesEngagement, true);
  assert.equal(report.antiClicheWorking, true);
  assert.equal(report.trigramDedupWorking, true);
  assert.equal(report.rowGuardThresholdRows, Math.floor(report.maxDbRows * 0.85));
});
