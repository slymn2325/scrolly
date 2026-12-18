import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import './helpers/register-loader.mjs';
import {
  BoundedLruCache,
  DEFAULT_TRANSLATION_CACHE_MAX_ENTRIES,
  DEFAULT_TRANSLATION_CACHE_TTL_MS,
  resolveTranslationCacheConfig,
} from '@/lib/boundedLruCache';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('BoundedLruCache enforces strict maxEntries via LRU eviction and refreshes recency on get()', () => {
  let now = 1_000;
  const cache = new BoundedLruCache<string, string>({
    maxEntries: 3,
    ttlMs: 60_000,
    now: () => now,
  });

  cache.set('a', 'alpha');
  cache.set('b', 'beta');
  cache.set('c', 'gamma');
  assert.equal(cache.size, 3);

  // Access 'a' so 'b' becomes the least recently used entry
  assert.equal(cache.get('a'), 'alpha');

  // Inserting 'd' must evict 'b' while keeping 'a', 'c', 'd'
  cache.set('d', 'delta');
  assert.equal(cache.size, 3);
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.get('a'), 'alpha');
  assert.equal(cache.get('c'), 'gamma');
  assert.equal(cache.get('d'), 'delta');

  // Updating an existing key must not grow size beyond maxEntries
  cache.set('c', 'gamma-v2');
  assert.equal(cache.size, 3);
  assert.equal(cache.get('c'), 'gamma-v2');

  now += 100;
  assert.equal(cache.size, 3);
});

test('BoundedLruCache enforces TTL expiration and prunes expired entries before evicting live ones', () => {
  let now = 10_000;
  const cache = new BoundedLruCache<string, string>({
    maxEntries: 2,
    ttlMs: 5_000,
    now: () => now,
  });

  cache.set('k1', 'v1');
  now += 3_000;
  cache.set('k2', 'v2');

  // Advance so k1 is expired (elapsed 5_000ms) while k2 is still valid (elapsed 2_000ms)
  now += 2_000;
  assert.equal(cache.has('k1'), false);
  assert.equal(cache.get('k1'), undefined);
  assert.equal(cache.has('k2'), true);
  assert.equal(cache.get('k2'), 'v2');

  // Adding k3 should keep k2 and not drop it
  cache.set('k3', 'v3');
  assert.equal(cache.size, 2);
  assert.equal(cache.get('k2'), 'v2');
  assert.equal(cache.get('k3'), 'v3');

  // Advance past both k2 and k3 TTL
  now += 6_000;
  assert.equal(cache.size, 0);
  assert.equal(cache.get('k2'), undefined);
  assert.equal(cache.get('k3'), undefined);
});

test('resolveTranslationCacheConfig applies defaults and env overrides and translate route wires BoundedLruCache', () => {
  const defaults = resolveTranslationCacheConfig({});
  assert.equal(defaults.maxEntries, DEFAULT_TRANSLATION_CACHE_MAX_ENTRIES);
  assert.equal(defaults.ttlMs, DEFAULT_TRANSLATION_CACHE_TTL_MS);

  const custom = resolveTranslationCacheConfig({
    TRANSLATION_CACHE_MAX_ENTRIES: '120',
    TRANSLATION_CACHE_TTL_MS: '60000',
  });
  assert.equal(custom.maxEntries, 120);
  assert.equal(custom.ttlMs, 60_000);

  const routeSource = fs.readFileSync(
    path.join(root, 'app/api/facts/translate/route.ts'),
    'utf8'
  );
  assert.match(routeSource, /BoundedLruCache/);
  assert.match(routeSource, /resolveTranslationCacheConfig/);
  assert.doesNotMatch(
    routeSource,
    /new Map<string,\s*TranslatedFactPayload>\(\)/,
    'translate route must not use an unbounded Map for translation cache'
  );
});
