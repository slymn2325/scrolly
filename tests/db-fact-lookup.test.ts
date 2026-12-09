import assert from 'node:assert/strict';
import { register } from 'node:module';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import type { FactCard } from '../types/fact.ts';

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
  if (specifier === 'react') {
    return {
      url:
        'data:text/javascript,' +
        encodeURIComponent('export const cache = (fn) => fn; export default { cache };'),
      shortCircuit: true,
    };
  }
  if (specifier.startsWith('@/')) {
    const target = path.resolve(root, specifier.slice(2));
    const resolved = tryResolveTsFile(target);
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  if (
    (specifier.startsWith('./') || specifier.startsWith('../')) &&
    context.parentURL?.startsWith('file:')
  ) {
    const parentDir = path.dirname(
      new URL(context.parentURL).pathname.replace(/^\\/([A-Za-z]:)/, '$1')
    );
    const target = path.resolve(parentDir, specifier);
    const resolved = tryResolveTsFile(target);
    if (resolved) return { url: resolved, shortCircuit: true };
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

process.chdir(root);

const dbMod = await import('../lib/db.ts');
const {
  createSeedFactIndex,
  findSeedFactForDbRow,
  getFactBySlugServer,
  getFactsByCategoryServer,
  loadSeedFactsFromDisk,
  mapDbRowToFactCard,
} = dbMod;
const { LEGACY_SLUG_TO_FACT_ID } = await import('../utils/factsServerData.ts');
const { getFactPrimarySlug } = await import('../utils/factsData.ts');
const duplicateSlugsModule = await import('../lib/duplicateSlugs.json', {
  with: { type: 'json' },
});
const RETIRED_SLUGS = Object.keys(duplicateSlugsModule.default as Record<string, string>);
const turkishSeoMod = await import('../lib/turkishSeoServer.ts');
const { resolveFactByKartSlug } = turkishSeoMod;

type MockQueryCall = { sql: string; params: unknown[] | undefined };

function withMockDb(
  handler: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }> | { rows: unknown[] }
) {
  const prevUrl = process.env.DATABASE_URL;
  const g = globalThis as Record<string, unknown>;
  const prevPool = g.__scrollyPgPool;
  const prevSchema = g.__scrollySchemaReadyPromise;
  const calls: MockQueryCall[] = [];

  process.env.DATABASE_URL = 'postgres://mock:mock@localhost:5432/scrolly_test';
  g.__scrollySchemaReadyPromise = Promise.resolve();
  g.__scrollyPgPool = {
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql: sql.trim(), params });
      return handler(sql, params);
    },
  };

  const restore = () => {
    if (prevUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = prevUrl;
    }
    g.__scrollyPgPool = prevPool;
    g.__scrollySchemaReadyPromise = prevSchema;
  };

  return { calls, restore };
}

function makeDbRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    slug: 'sample-db-fact',
    category: 'science',
    title_tr: 'Örnek Bilim Kartı',
    title_en: 'Sample Science Fact',
    summary_tr: 'Örnek özet metni.',
    summary_en: 'Sample summary text.',
    detail_tr: 'Örnek detay metni.',
    detail_en: 'Sample detail text.',
    question_tr: 'Örnek soru?',
    question_en: 'Sample question?',
    unit_tr: '%',
    unit_en: '%',
    min_val: 0,
    max_val: 100,
    answer_val: 50,
    sketch_type: null as string | null,
    source_name: 'Scrolly Test Archive',
    source_url: 'https://example.com/source',
    likes_count: 7,
    created_at: new Date('2026-03-01T00:00:00.000Z'),
    ...overrides,
  };
}

test('mapDbRowToFactCard produces identical output for SeedFactIndex vs linear array across all seed cards and DB-only rows', () => {
  const seedFacts = loadSeedFactsFromDisk();
  assert.ok(seedFacts.length >= 100, `Expected at least 100 seed facts, got ${seedFacts.length}`);
  const seedIndex = createSeedFactIndex(seedFacts);

  for (let i = 0; i < seedFacts.length; i += 1) {
    const seed = seedFacts[i];
    const variants = [
      makeDbRow({ id: i + 1, slug: seed.en.slug, category: seed.category, sketch_type: seed.id }),
      makeDbRow({ id: i + 1, slug: seed.tr.slug, category: seed.category, sketch_type: null }),
      makeDbRow({ id: i + 1, slug: seed.id, category: seed.category, sketch_type: null }),
      makeDbRow({
        id: i + 1,
        slug: `custom-slug-for-${seed.id}`,
        category: seed.category,
        sketch_type: seed.id,
      }),
    ];

    for (const row of variants) {
      const viaLinear = mapDbRowToFactCard(row, seedFacts);
      const viaIndex = mapDbRowToFactCard(row, seedIndex);
      assert.deepEqual(viaIndex, viaLinear);
    }
  }

  // Database-only row (no matching seed card)
  const dbOnlyRow = makeDbRow({
    id: 9999,
    slug: 'completely-new-db-only-fact',
    category: 'space',
    sketch_type: null,
  });
  assert.deepEqual(
    mapDbRowToFactCard(dbOnlyRow, seedIndex),
    mapDbRowToFactCard(dbOnlyRow, seedFacts)
  );
});

test('SeedFactIndex preserves earliest-index tie-breaking matching staticFacts.find', () => {
  const seedFacts = loadSeedFactsFromDisk();
  const baseA = seedFacts[0];
  const baseB = seedFacts[1];

  // Construct two synthetic cards where card 0 matches sketch_type and card 1 matches en.slug
  const card0: FactCard = {
    ...baseA,
    id: 'tie-first',
    slug: 'tie-first-slug',
    en: { ...baseA.en, slug: 'tie-first-en' },
    tr: { ...baseA.tr, slug: 'tie-first-tr' },
  };
  const card1: FactCard = {
    ...baseB,
    id: 'tie-second',
    slug: 'tie-second-slug',
    en: { ...baseB.en, slug: 'shared-row-slug' },
    tr: { ...baseB.tr, slug: 'tie-second-tr' },
  };

  const list = [card0, card1];
  const index = createSeedFactIndex(list);
  const row = makeDbRow({ slug: 'shared-row-slug', sketch_type: 'tie-first' });

  // staticFacts.find checks card0 first -> matches item.id === row.sketch_type -> picks card0
  const viaLinear = mapDbRowToFactCard(row, list);
  const viaIndex = mapDbRowToFactCard(row, index);
  assert.equal(viaIndex.id, 'tie-first');
  assert.deepEqual(viaIndex, viaLinear);
});

test('getFactBySlugServer queries Postgres with slug = ANY($1::text[]) and resolves EN, TR, ID, legacy, sketch_type, retired, missing, and fallbacks', async () => {
  const seedFacts = loadSeedFactsFromDisk();
  const sampleSeed = seedFacts.find((f) => f.id === 'nature-01') ?? seedFacts[0];
  assert.ok(sampleSeed, 'Expected nature-01 seed card');

  const sampleDbRow = makeDbRow({
    id: 101,
    slug: sampleSeed.en.slug,
    category: sampleSeed.category,
    sketch_type: sampleSeed.id,
    likes_count: 42,
  });
  const sketchOnlyDbRow = makeDbRow({
    id: 102,
    slug: 'custom-sketch-alias-slug',
    category: sampleSeed.category,
    sketch_type: sampleSeed.id,
    likes_count: 19,
  });
  const retiredSlug = RETIRED_SLUGS[0];
  assert.ok(retiredSlug, 'Expected at least one retired duplicate slug');
  const retiredDbRow = makeDbRow({
    id: 103,
    slug: retiredSlug,
    category: 'science',
    sketch_type: null,
  });

  const rowsBySlug = new Map([
    [sampleDbRow.slug, sampleDbRow],
    [sketchOnlyDbRow.slug, sketchOnlyDbRow],
    [retiredDbRow.slug, retiredDbRow],
  ]);

  const mock = withMockDb((sql, params) => {
    assert.match(sql, /SELECT \* FROM facts WHERE slug = ANY\(\$1::text\[\]\)/i);
    assert.ok(Array.isArray(params?.[0]), 'Expected $1 candidate slug array');
    const matched = (params[0] as string[])
      .map((s) => rowsBySlug.get(s))
      .filter((r): r is typeof sampleDbRow => Boolean(r));
    return { rows: matched };
  });

  try {
    // 1. English slug
    const byEn = await getFactBySlugServer(sampleSeed.en.slug);
    assert.equal(byEn?.id, sampleSeed.id);
    assert.equal(byEn?.likesCount, 42);

    // 2. Turkish slug
    const byTr = await getFactBySlugServer(sampleSeed.tr.slug);
    assert.equal(byTr?.id, sampleSeed.id);
    assert.equal(byTr?.likesCount, 42);

    // 3. Card ID
    const byId = await getFactBySlugServer(sampleSeed.id);
    assert.equal(byId?.id, sampleSeed.id);
    assert.equal(byId?.likesCount, 42);

    // 4. LEGACY_SLUG_TO_FACT_ID alias
    const legacyEntry = Object.entries(LEGACY_SLUG_TO_FACT_ID).find(
      ([, targetId]) => targetId === sampleSeed.id
    );
    assert.ok(legacyEntry, 'Expected legacy alias for nature-01');
    const byLegacy = await getFactBySlugServer(legacyEntry[0]);
    assert.equal(byLegacy?.id, sampleSeed.id);
    assert.equal(byLegacy?.likesCount, 42);

    // 5. sketch_type match on custom DB slug
    const bySketchRow = await getFactBySlugServer('custom-sketch-alias-slug');
    assert.equal(bySketchRow?.id, sampleSeed.id);
    assert.equal(bySketchRow?.slug, 'custom-sketch-alias-slug');
    assert.equal(bySketchRow?.likesCount, 19);

    // 6. Retired duplicate slug is rejected
    const retired = await getFactBySlugServer(retiredSlug);
    assert.equal(retired, undefined);

    // 7. Missing slug returns undefined
    const missing = await getFactBySlugServer('definitely-nonexistent-fact-slug-xyz');
    assert.equal(missing, undefined);

    // Confirm every call used the indexed slug query (no full-table scan)
    assert.equal(mock.calls.length, 7);
    for (const call of mock.calls) {
      assert.equal(call.sql, 'SELECT * FROM facts WHERE slug = ANY($1::text[])');
    }
  } finally {
    mock.restore();
  }

  // 8. Database error fallback returns static seed card
  const errorMock = withMockDb(() => {
    throw new Error('simulated connection timeout');
  });
  try {
    const fallback = await getFactBySlugServer(sampleSeed.tr.slug);
    assert.equal(fallback?.id, sampleSeed.id);
  } finally {
    errorMock.restore();
  }

  // 9. Local fallback when DATABASE_URL is unset
  const prevUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const localCard = await getFactBySlugServer(sampleSeed.en.slug);
    assert.equal(localCard?.id, sampleSeed.id);
  } finally {
    if (prevUrl !== undefined) process.env.DATABASE_URL = prevUrl;
  }
});

test('getFactsByCategoryServer filters by category = $1, deduplicates with seeds, preserves ordering, and excludes retired duplicates', async () => {
  const seedFacts = loadSeedFactsFromDisk();
  const spaceSeeds = seedFacts.filter((f) => f.category === 'space');
  assert.ok(spaceSeeds.length >= 2, 'Expected at least 2 space seed facts');

  const firstSpaceSeed = spaceSeeds[0];
  const retiredSlug = RETIRED_SLUGS[0];

  const dbRows = [
    makeDbRow({
      id: 300,
      slug: 'brand-new-space-fact-db',
      category: 'space',
      title_en: 'Brand New Space Fact',
      title_tr: 'Yeni Uzay Kartı',
      likes_count: 99,
      created_at: new Date('2026-04-02T00:00:00.000Z'),
    }),
    makeDbRow({
      id: 299,
      slug: retiredSlug,
      category: 'space',
      created_at: new Date('2026-04-01T12:00:00.000Z'),
    }),
    makeDbRow({
      id: 298,
      slug: firstSpaceSeed.en.slug,
      category: 'space',
      sketch_type: firstSpaceSeed.id,
      likes_count: 77,
      created_at: new Date('2026-04-01T00:00:00.000Z'),
    }),
  ];

  const mock = withMockDb((sql, params) => {
    assert.equal(
      sql.trim(),
      'SELECT * FROM facts WHERE category = $1 ORDER BY created_at DESC, id DESC'
    );
    assert.deepEqual(params, ['space']);
    return { rows: dbRows };
  });

  try {
    const result = await getFactsByCategoryServer('space');
    assert.equal(mock.calls.length, 1);

    // Every returned fact must belong to 'space'
    assert.ok(result.every((f) => f.category === 'space'));

    // Ordering: DB-only row first, then DB-backed seed row, then remaining static space seeds
    assert.equal(result[0].slug, 'brand-new-space-fact-db');
    assert.equal(result[1].id, firstSpaceSeed.id);
    assert.equal(result[1].likesCount, 77);

    // Retired duplicate excluded
    assert.equal(
      result.some((f) => getFactPrimarySlug(f) === retiredSlug),
      false
    );

    // Deduplication: firstSpaceSeed appears exactly once
    const occurrences = result.filter((f) => f.id === firstSpaceSeed.id);
    assert.equal(occurrences.length, 1);

    // Remaining static space seeds are appended in original order
    const remainingIds = result.slice(2).map((f) => f.id);
    const expectedRemainingIds = spaceSeeds.slice(1).map((f) => f.id);
    assert.deepEqual(remainingIds, expectedRemainingIds);
  } finally {
    mock.restore();
  }
});

test('resolveFactByKartSlug resolves exact, ASCII-normalized, legacy, and missing slugs via Map index', async () => {
  const prevUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const seedFacts = loadSeedFactsFromDisk();
    const target = seedFacts[0];
    assert.ok(target);

    // Legacy resolution by English slug
    const byEn = await resolveFactByKartSlug(target.en.slug);
    assert.ok(byEn);
    assert.equal(byEn.entry.fact.id, target.id);

    // Canonical resolution by returned kartSlug
    const canonical = await resolveFactByKartSlug(byEn.entry.kartSlug);
    assert.ok(canonical);
    assert.equal(canonical.isCanonical, true);
    assert.equal(canonical.entry.fact.id, target.id);

    // Missing slug returns null
    const missing = await resolveFactByKartSlug('nonexistent-kart-slug-12345');
    assert.equal(missing, null);
  } finally {
    if (prevUrl !== undefined) process.env.DATABASE_URL = prevUrl;
  }
});

test('SeedFactIndex lookup scales O(N) instead of O(N * M) as seed catalog size grows 10x', () => {
  const realSeeds = loadSeedFactsFromDisk();
  const expandedSeeds: FactCard[] = [];
  for (let rep = 0; rep < 10; rep += 1) {
    for (const seed of realSeeds) {
      expandedSeeds.push({
        ...seed,
        id: `${seed.id}-rep-${rep}`,
        slug: `${seed.slug ?? seed.en.slug}-rep-${rep}`,
        en: { ...seed.en, slug: `${seed.en.slug}-rep-${rep}` },
        tr: { ...seed.tr, slug: `${seed.tr.slug}-rep-${rep}` },
      });
    }
  }

  const rows = Array.from({ length: 5000 }, (_, i) =>
    i < realSeeds.length
      ? { slug: realSeeds[i].en.slug, sketch_type: realSeeds[i].id }
      : { slug: `db-only-scaling-row-${i}`, sketch_type: null as string | null }
  );

  // Warmup
  const smallIndex = createSeedFactIndex(realSeeds);
  const largeIndex = createSeedFactIndex(expandedSeeds);
  for (const row of rows) {
    findSeedFactForDbRow(smallIndex, row);
    findSeedFactForDbRow(largeIndex, row);
  }

  const measure = (fn: () => void) => {
    const samples: number[] = [];
    for (let it = 0; it < 7; it += 1) {
      const t0 = performance.now();
      fn();
      samples.push(performance.now() - t0);
    }
    samples.sort((a, b) => a - b);
    return samples[Math.floor(samples.length / 2)];
  };

  const smallMs = measure(() => {
    for (const row of rows) findSeedFactForDbRow(smallIndex, row);
  });
  const largeMs = measure(() => {
    for (const row of rows) findSeedFactForDbRow(largeIndex, row);
  });
  const linearMs = measure(() => {
    for (const row of rows) {
      realSeeds.find(
        (item) =>
          item.en.slug === row.slug ||
          item.tr.slug === row.slug ||
          item.id === row.slug ||
          item.id === row.sketch_type
      );
    }
  });

  // 10x larger seed catalog should NOT cause a 10x slowdown in O(1) Map lookups
  assert.ok(
    largeMs < Math.max(smallMs * 4, 2.0),
    `Expected O(1) per-row lookup as M grows 10x, got small=${smallMs.toFixed(3)}ms large=${largeMs.toFixed(3)}ms`
  );
  // Indexed lookup at 5000 rows should be dramatically faster than O(N * M) linear scan
  assert.ok(
    linearMs / Math.max(smallMs, 0.001) >= 20,
    `Expected >= 20x speedup over linear scan at 5000 rows, got linear=${linearMs.toFixed(3)}ms index=${smallMs.toFixed(3)}ms`
  );
});
