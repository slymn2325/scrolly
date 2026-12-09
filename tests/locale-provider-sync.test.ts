import assert from 'node:assert/strict';
import test from 'node:test';
import {
  alignTargetLangForUi,
  buildHomeLanguageHref,
  resolveBaseLang,
  resolveClientLocaleSelection,
} from '../contexts/localeCore.ts';

test('resolveBaseLang maps Turkish to tr and all other UI languages to en', () => {
  assert.equal(resolveBaseLang('tr'), 'tr');
  assert.equal(resolveBaseLang('en'), 'en');
  assert.equal(resolveBaseLang('de'), 'en');
  assert.equal(resolveBaseLang('ja'), 'en');
  assert.equal(resolveBaseLang('ar'), 'en');
});

test('alignTargetLangForUi picks default target language when target collides with UI language', () => {
  assert.equal(alignTargetLangForUi('tr', 'tr'), 'en');
  assert.equal(alignTargetLangForUi('en', 'en'), 'es');
  assert.equal(alignTargetLangForUi('de', 'de'), 'en');
  assert.equal(alignTargetLangForUi('tr', 'de'), 'de');
  assert.equal(alignTargetLangForUi('en', 'ja'), 'ja');
});

test('resolveClientLocaleSelection prioritizes explicit URL query lang over cookies and storage', () => {
  const result = resolveClientLocaleSelection({
    initialLang: 'tr',
    urlQueryLang: 'de',
    cookieUiLang: 'tr',
    storedPrefs: {
      uiLang: 'fr',
      nativeLang: 'fr',
      targetLang: 'de',
      cefrLevel: 'B1',
    },
    memoryLang: 'tr',
  });

  assert.equal(result.uiLang, 'de');
  assert.equal(result.lang, 'en');
  assert.equal(result.nativeLang, 'de');
  // Target collided with 'de', so it auto-aligns to 'en'
  assert.equal(result.targetLang, 'en');
  assert.equal(result.cefrLevel, 'B1');
});

test('resolveClientLocaleSelection respects initialLang=en when stored prefs default to tr', () => {
  const result = resolveClientLocaleSelection({
    initialLang: 'en',
    urlQueryLang: null,
    cookieUiLang: null,
    storedPrefs: {
      uiLang: 'tr',
      nativeLang: 'tr',
      targetLang: 'en',
      cefrLevel: 'A2',
    },
    memoryLang: 'tr',
  });

  assert.equal(result.uiLang, 'en');
  assert.equal(result.lang, 'en');
  assert.equal(result.nativeLang, 'en');
  // Target collided with 'en', so it auto-aligns to default target for 'en' ('es')
  assert.equal(result.targetLang, 'es');
  assert.equal(result.cefrLevel, 'A2');
});

test('resolveClientLocaleSelection falls back to cookie then stored prefs', () => {
  const fromCookie = resolveClientLocaleSelection({
    initialLang: 'tr',
    urlQueryLang: null,
    cookieUiLang: 'ja',
    storedPrefs: {
      uiLang: 'tr',
      nativeLang: 'tr',
      targetLang: 'ko',
      cefrLevel: 'ALL',
    },
    memoryLang: 'tr',
  });

  assert.equal(fromCookie.uiLang, 'ja');
  assert.equal(fromCookie.lang, 'en');
  assert.equal(fromCookie.targetLang, 'ko');

  const fromStored = resolveClientLocaleSelection({
    initialLang: 'tr',
    urlQueryLang: null,
    cookieUiLang: null,
    storedPrefs: {
      uiLang: 'es',
      nativeLang: 'es',
      targetLang: 'fr',
      cefrLevel: 'B2',
    },
    memoryLang: 'tr',
  });

  assert.equal(fromStored.uiLang, 'es');
  assert.equal(fromStored.lang, 'en');
  assert.equal(fromStored.targetLang, 'fr');
  assert.equal(fromStored.cefrLevel, 'B2');
});

test('buildHomeLanguageHref constructs canonical paths for TR, EN, and non-TR/EN UI languages', () => {
  assert.equal(
    buildHomeLanguageHref('http://localhost:3000/en?category=science', 'tr'),
    '/?category=science'
  );
  assert.equal(
    buildHomeLanguageHref('http://localhost:3000/?category=science', 'en'),
    '/en?category=science'
  );
  assert.equal(
    buildHomeLanguageHref('http://localhost:3000/en?category=science', 'ja'),
    '/?category=science&lang=ja'
  );
  assert.equal(
    buildHomeLanguageHref('http://localhost:3000/?category=vocabulary&vocab=old-id', 'en', {
      activeVocabCardId: 'card-42',
    }),
    '/en?category=vocabulary&vocab=card-42'
  );
  // Non-home routes return null so caller does not rewrite unrelated pages
  assert.equal(buildHomeLanguageHref('http://localhost:3000/stories/demo', 'en'), null);
});
