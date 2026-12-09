import assert from 'node:assert/strict';
import test from 'node:test';
import {
  resolveRecoveryHomePath,
  resolveRecoveryLocale,
} from '../lib/recoveryLocale.ts';
import { hasCachedFactShards, isFactShardUrl } from '../utils/networkStatus.ts';

test('resolveRecoveryLocale prioritizes explicit query string over path and document', () => {
  assert.equal(
    resolveRecoveryLocale({
      pathname: '/en/duel',
      search: '?lang=tr',
      documentLang: 'en',
      navigatorLanguage: 'en-US',
    }),
    'tr',
  );
  assert.equal(
    resolveRecoveryLocale({
      pathname: '/',
      search: '?tab=quiz&lang=en',
      documentLang: 'tr',
      navigatorLanguage: 'tr-TR',
    }),
    'en',
  );
});

test('resolveRecoveryLocale resolves /en and /en/* paths to English', () => {
  assert.equal(
    resolveRecoveryLocale({
      pathname: '/en',
      search: '',
      documentLang: 'tr',
      navigatorLanguage: 'tr-TR',
    }),
    'en',
  );
  assert.equal(
    resolveRecoveryLocale({
      pathname: '/en/explore',
      search: '',
      documentLang: 'tr',
      navigatorLanguage: 'tr-TR',
    }),
    'en',
  );
});

test('resolveRecoveryLocale falls back to documentElement.lang then navigator.language then tr', () => {
  assert.equal(
    resolveRecoveryLocale({
      pathname: '/',
      search: '',
      documentLang: 'en-GB',
      navigatorLanguage: 'tr-TR',
    }),
    'en',
  );
  assert.equal(
    resolveRecoveryLocale({
      pathname: '/',
      search: '',
      documentLang: '',
      navigatorLanguage: 'en-US',
    }),
    'en',
  );
  assert.equal(
    resolveRecoveryLocale({
      pathname: '/',
      search: '',
      documentLang: '',
      navigatorLanguage: 'fr-FR',
    }),
    'tr',
  );
});

test('resolveRecoveryHomePath preserves locale home route', () => {
  assert.equal(resolveRecoveryHomePath('en'), '/en');
  assert.equal(resolveRecoveryHomePath('tr'), '/');
});

test('isFactShardUrl identifies /data/facts/*.json shard URLs', () => {
  assert.equal(isFactShardUrl('https://scrolly.live/data/facts/space.json'), true);
  assert.equal(isFactShardUrl('/data/facts/facts.json'), true);
  assert.equal(isFactShardUrl('https://scrolly.live/'), false);
  assert.equal(isFactShardUrl('https://scrolly.live/manifest.webmanifest'), false);
  assert.equal(isFactShardUrl('https://scrolly.live/data/facts/readme.txt'), false);
});

test('hasCachedFactShards returns true only when /data/facts/*.json exists in scrolly-v20261126', async () => {
  const makeMockStorage = (urls: string[]): CacheStorage =>
    ({
      has: async (name: string) => name === 'scrolly-v20261126',
      open: async () =>
        ({
          keys: async () => urls.map((url) => ({ url }) as Request),
        }) as unknown as Cache,
    }) as unknown as CacheStorage;

  assert.equal(
    await hasCachedFactShards(
      'scrolly-v20261126',
      makeMockStorage(['https://scrolly.live/', 'https://scrolly.live/manifest.webmanifest']),
    ),
    false,
  );
  assert.equal(
    await hasCachedFactShards(
      'scrolly-v20261126',
      makeMockStorage(['https://scrolly.live/', 'https://scrolly.live/data/facts/space.json']),
    ),
    true,
  );
});
