import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { FeedSnapshotCache } from '../lib/feedSnapshotCache.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('FeedSnapshotCache serves warm hits within TTL and reloads after expiry', async () => {
  let now = 1_000;
  let loads = 0;
  const cache = new FeedSnapshotCache<{ version: number }>({
    ttlMs: 60_000,
    now: () => now,
  });

  const first = await cache.getOrLoad(async () => {
    loads += 1;
    return { version: loads };
  });
  assert.deepEqual(first, { version: 1 });
  assert.equal(loads, 1);

  now += 59_999;
  const warm = await cache.getOrLoad(async () => {
    loads += 1;
    return { version: loads };
  });
  assert.equal(warm, first);
  assert.equal(loads, 1);

  now += 1;
  const refreshed = await cache.getOrLoad(async () => {
    loads += 1;
    return { version: loads };
  });
  assert.deepEqual(refreshed, { version: 2 });
  assert.equal(loads, 2);
});

test('FeedSnapshotCache coalesces concurrent cold requests into a single loader call', async () => {
  let loads = 0;
  let resolveLoader!: (value: string) => void;
  const cache = new FeedSnapshotCache<string>({ ttlMs: 60_000 });

  const loader = () => {
    loads += 1;
    return new Promise<string>((resolve) => {
      resolveLoader = resolve;
    });
  };

  const p1 = cache.getOrLoad(loader);
  const p2 = cache.getOrLoad(loader);
  const p3 = cache.getOrLoad(loader);

  assert.equal(loads, 1);
  resolveLoader('snapshot-v1');

  const results = await Promise.all([p1, p2, p3]);
  assert.deepEqual(results, ['snapshot-v1', 'snapshot-v1', 'snapshot-v1']);
  assert.equal(loads, 1);
});

test('FeedSnapshotCache invalidation forces reload and prevents stale in-flight write-back', async () => {
  let loads = 0;
  let resolveFirst!: (value: string) => void;
  const cache = new FeedSnapshotCache<string>({ ttlMs: 60_000 });

  const firstPromise = cache.getOrLoad(() => {
    loads += 1;
    return new Promise<string>((resolve) => {
      resolveFirst = resolve;
    });
  });

  // Invalidate while the first load is still in flight
  cache.invalidate();

  const secondResult = await cache.getOrLoad(async () => {
    loads += 1;
    return 'fresh-after-write';
  });
  assert.equal(secondResult, 'fresh-after-write');
  assert.equal(loads, 2);

  // Now finish the stale first load — it must NOT overwrite the fresh cached value
  resolveFirst('stale-before-write');
  assert.equal(await firstPromise, 'stale-before-write');
  assert.equal(cache.peek(), 'fresh-after-write');

  // Explicit invalidation clears the warm cache
  cache.invalidate();
  assert.equal(cache.peek(), null);
});

test('FeedSnapshotCache skips caching when shouldCache returns false', async () => {
  let loads = 0;
  const cache = new FeedSnapshotCache<{ source: 'postgres' | 'local' }>({
    ttlMs: 60_000,
    shouldCache: (val) => val.source === 'postgres',
  });

  const fallback = await cache.getOrLoad(async () => {
    loads += 1;
    return { source: 'local' };
  });
  assert.equal(fallback.source, 'local');
  assert.equal(cache.peek(), null);

  const live = await cache.getOrLoad(async () => {
    loads += 1;
    return { source: 'postgres' };
  });
  assert.equal(live.source, 'postgres');
  assert.equal(loads, 2);
  assert.equal(cache.peek(), live);
});

test('FeedSnapshotCache recovers cleanly after a rejected loader', async () => {
  let loads = 0;
  const cache = new FeedSnapshotCache<string>({ ttlMs: 60_000 });

  await assert.rejects(
    () =>
      cache.getOrLoad(async () => {
        loads += 1;
        throw new Error('transient_db_error');
      }),
    /transient_db_error/
  );

  const recovered = await cache.getOrLoad(async () => {
    loads += 1;
    return 'recovered';
  });
  assert.equal(recovered, 'recovered');
  assert.equal(loads, 2);
});

test('GET /api/facts route and telemetry client follow opt-in vocabulary and caching contract', () => {
  const factsRoute = fs.readFileSync(path.join(root, 'app/api/facts/route.ts'), 'utf8');
  assert.match(factsRoute, /public, s-maxage=60, stale-while-revalidate=300/);
  assert.match(factsRoute, /searchParams\.get\('includeVocabulary'\) === '1'/);
  assert.match(factsRoute, /status: 429, headers: \{ \.\.\.NO_STORE_HEADERS/);
  assert.match(factsRoute, /status: 500, headers: NO_STORE_HEADERS/);

  const telemetry = fs.readFileSync(path.join(root, 'lib/telemetry.ts'), 'utf8');
  const paginatedStart = telemetry.indexOf('export async function fetchPaginatedFactsFromApi');
  const paginatedEnd = telemetry.indexOf('export async function fetchFactsFromApiWithCache');
  assert.ok(paginatedStart >= 0 && paginatedEnd > paginatedStart);
  const paginatedBody = telemetry.slice(paginatedStart, paginatedEnd);
  assert.doesNotMatch(paginatedBody, /cache:\s*['"]no-store['"]/);
});

test('lib/db.ts removes LIMIT 1000 vocab cap, migration 008 adds composite indexes, and serves cached active languages', async () => {
  const dbSource = fs.readFileSync(path.join(root, 'lib/db.ts'), 'utf8');
  const vocabUncachedStart = dbSource.indexOf('async function loadVocabularyWithSourceUncached');
  const vocabUncachedEnd = dbSource.indexOf('export async function fetchVocabularyWithSourceServer');
  assert.ok(vocabUncachedStart >= 0 && vocabUncachedEnd > vocabUncachedStart);
  const vocabUncachedBody = dbSource.slice(vocabUncachedStart, vocabUncachedEnd);
  assert.doesNotMatch(vocabUncachedBody, /LIMIT\s+1000/i);

  const migration008 = fs.readFileSync(
    path.join(root, 'migrations/008_facts_vocab_pagination_indexes.sql'),
    'utf8'
  );
  assert.match(
    migration008,
    /CREATE INDEX IF NOT EXISTS idx_facts_created_id[\s\S]*?ON (?:public\.)?facts \(created_at DESC, id DESC\)/
  );
  assert.match(
    migration008,
    /CREATE INDEX IF NOT EXISTS idx_vocabulary_cards_created_word[\s\S]*?ON (?:public\.)?vocabulary_cards \(created_at DESC, word ASC\)/
  );

  const ensureSchemaStart = dbSource.indexOf('export async function ensureSchema()');
  const ensureSchemaEnd = dbSource.indexOf('export const initDb = ensureSchema;');
  assert.ok(ensureSchemaStart >= 0 && ensureSchemaEnd > ensureSchemaStart);
  const ensureSchemaBody = dbSource.slice(ensureSchemaStart, ensureSchemaEnd);
  assert.doesNotMatch(
    ensureSchemaBody,
    /\b(CREATE\s+(?:TABLE|INDEX)|ALTER\s+TABLE|DROP\s+(?:TABLE|INDEX)|pg_advisory_lock)\b/i
  );
  assert.match(dbSource, /export async function fetchPaginatedFactsWithSourceServer/);
  assert.match(dbSource, /export async function fetchPaginatedVocabularyWithSourceServer/);
  assert.match(dbSource, /export (?:const|async function) getActiveFactLanguagesServer/);

  const layoutSource = fs.readFileSync(path.join(root, 'app/layout.tsx'), 'utf8');
  assert.match(layoutSource, /getActiveFactLanguagesServer/);
  assert.doesNotMatch(layoutSource, /getAllFactsServer/);

  const homeScreenSource = fs.readFileSync(path.join(root, 'components/HomeScreen.tsx'), 'utf8');
  assert.match(homeScreenSource, /const INITIAL_SSR_FACTS_LIMIT = 18;/);
  assert.match(homeScreenSource, /const INITIAL_SSR_VOCAB_LIMIT = 24;/);
  assert.match(homeScreenSource, /projectFactForFeed/);
  assert.match(homeScreenSource, /fetchPaginatedFactsWithSourceServer/);

  const homeClientSource = fs.readFileSync(path.join(root, 'components/HomeClient.tsx'), 'utf8');
  assert.match(homeClientSource, /feedNextOffsetRef\.current = initialFacts\.length;/);
  assert.match(homeClientSource, /if \(initialFacts\.length === 0 && !cancelled\)/);
  assert.match(homeClientSource, /view:\s*'feed'/);
});
