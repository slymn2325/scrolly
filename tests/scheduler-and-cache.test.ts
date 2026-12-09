import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { BoundedLruCache } from '../lib/lruCache.ts';
import { registerTsAliasLoader } from '../scripts/ts-alias-loader.mjs';

registerTsAliasLoader();

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('BoundedLruCache enforces maxEntries with LRU eviction and recency refresh', () => {
  const now = 1_000;
  const cache = new BoundedLruCache<string, string>({
    maxEntries: 3,
    ttlMs: 60_000,
    now: () => now,
  });

  cache.set('a', '1');
  cache.set('b', '2');
  cache.set('c', '3');
  assert.equal(cache.size, 3);

  // Access 'a' so 'b' becomes the least-recently-used key
  assert.equal(cache.get('a'), '1');

  cache.set('d', '4');
  assert.equal(cache.size, 3);
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.get('a'), '1');
  assert.equal(cache.get('c'), '3');
  assert.equal(cache.get('d'), '4');

  // Updating an existing key refreshes value without growing beyond maxEntries
  cache.set('c', '3-updated');
  assert.equal(cache.size, 3);
  assert.equal(cache.get('c'), '3-updated');
});

test('BoundedLruCache expires entries after ttlMs and prunes expired items', () => {
  let now = 10_000;
  const cache = new BoundedLruCache<string, string>({
    maxEntries: 5,
    ttlMs: 5_000,
    now: () => now,
  });

  cache.set('first', 'v1');
  now += 2_000;
  cache.set('second', 'v2');

  // At t=14_999, both are valid
  now = 14_999;
  assert.equal(cache.get('first'), 'v1');
  assert.equal(cache.get('second'), 'v2');

  // At t=15_000, 'first' is expired, 'second' is still valid
  now = 15_000;
  assert.equal(cache.get('first'), undefined);
  assert.equal(cache.get('second'), 'v2');
  assert.equal(cache.size, 1);

  // At t=20_000, 'second' is also expired
  now = 20_000;
  assert.equal(cache.pruneExpired(), 1);
  assert.equal(cache.size, 0);
});

test('unified scheduler lock helpers enforce owner tokens and failure cooldown timestamps', async () => {
  const scheduler = await import('../lib/herokuCardScheduler.ts');

  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const mockPool = {
    async query(sql: string, params: unknown[] = []) {
      queries.push({ sql, params });
      return { rowCount: 1, rows: [{ id: 1, card_lock_owner: params[0] }] };
    },
  };

  const token = scheduler.createCardLockOwnerToken('test');
  assert.ok(typeof token === 'string' && token.includes(':test:'));

  const acquired = await scheduler.acquirePostgresCardGenerationLock(
    token,
    false,
    mockPool as never
  );
  assert.equal(acquired, true);
  assert.equal(queries.length, 1);
  assert.match(queries[0].sql, /card_lock_owner\s*=\s*\$1/i);
  assert.match(queries[0].sql, /last_card_attempt_at\s*=\s*NOW\(\)/i);
  assert.match(queries[0].sql, /last_card_failure_at/i);
  assert.equal(queries[0].params[0], token);
  assert.equal(queries[0].params[1], false);

  // Failed / zero-insert release must require matching card_lock_owner and record last_card_failure_at
  await scheduler.releasePostgresCardGenerationLock(token, false, mockPool as never);
  assert.equal(queries.length, 2);
  assert.match(queries[1].sql, /WHERE\s+id\s*=\s*1\s+AND\s+card_lock_owner\s*=\s*\$1/i);
  assert.match(queries[1].sql, /last_card_failure_at/i);
  assert.deepEqual(queries[1].params, [token, false]);

  // DB error during lock acquisition must return false (never silently proceed without lock)
  const failingPool = {
    async query() {
      throw new Error('db unavailable');
    },
  };
  assert.equal(
    await scheduler.acquirePostgresCardGenerationLock(token, false, failingPool as never),
    false
  );
});

test('web process does not start scheduler timers or traffic ticks, and dedup avoids full-table scans', () => {
  const instrumentationSrc = fs.readFileSync(path.join(root, 'instrumentation.ts'), 'utf8');
  assert.doesNotMatch(instrumentationSrc, /startHerokuCardScheduler/);

  const factsRouteSrc = fs.readFileSync(path.join(root, 'app/api/facts/route.ts'), 'utf8');
  assert.doesNotMatch(factsRouteSrc, /triggerSchedulerTickNonBlocking/);

  const translateRouteSrc = fs.readFileSync(
    path.join(root, 'app/api/facts/translate/route.ts'),
    'utf8'
  );
  assert.match(translateRouteSrc, /BoundedLruCache/);
  assert.doesNotMatch(
    translateRouteSrc,
    /__scrollyFactTranslationMemoryCache:\s*Map</
  );

  const schedulerTsSrc = fs.readFileSync(
    path.join(root, 'lib/herokuCardScheduler.ts'),
    'utf8'
  );
  assert.doesNotMatch(
    schedulerTsSrc,
    /SELECT slug, title_en, title_tr, summary_en, summary_tr FROM facts['"`]/
  );
  assert.match(schedulerTsSrc, /WHERE category = ANY\(\$1::text\[\]\)/);
  assert.match(schedulerTsSrc, /unnest\(\$1::text\[\], \$2::text\[\]\)/);
  assert.match(schedulerTsSrc, /AND card_lock_owner = \$1/);

  const gifMatcherSrc = fs.readFileSync(path.join(root, 'lib/serverGifMatcher.ts'), 'utf8');
  assert.match(gifMatcherSrc, /gif_lock_owner = \$1/);
  assert.match(gifMatcherSrc, /WHERE id = 1\s+AND gif_lock_owner = \$1/);

  const generateFactsSrc = fs.readFileSync(
    path.join(root, 'scripts/generateFacts.mjs'),
    'utf8'
  );
  assert.match(generateFactsSrc, /from '\.\/generate-facts\.mjs'/);
  assert.doesNotMatch(
    generateFactsSrc,
    /SELECT slug, title_en, title_tr, summary_en, summary_tr FROM facts['"`]/
  );
});
