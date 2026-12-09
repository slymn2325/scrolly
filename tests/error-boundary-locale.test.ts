import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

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
  if (specifier.startsWith('@/')) {
    const target = path.resolve(root, specifier.slice(2));
    const resolved = tryResolveTsFile(target);
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
    const parentDir = path.dirname(new URL(context.parentURL).pathname.replace(/^\\/([A-Za-z]:)/, '$1'));
    const target = path.resolve(parentDir, specifier);
    const resolved = tryResolveTsFile(target);
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`);

const { resolveClientErrorLocale, getErrorRecoveryContent } = await import('../lib/locale.ts');

test('resolveClientErrorLocale follows precedence: explicit lang > /en pathname > cookie > document.lang > navigator.language > tr default', () => {
  // 1. Explicit lang wins over everything else
  assert.equal(
    resolveClientErrorLocale({
      lang: 'tr',
      pathname: '/en/fact/123',
      cookie: 'scrolly_ui_lang=en',
      documentLang: 'en-US',
      navigatorLanguage: 'en-US',
    }),
    'tr'
  );
  assert.equal(
    resolveClientErrorLocale({
      lang: 'en',
      pathname: '/',
      cookie: 'scrolly_ui_lang=tr',
      documentLang: 'tr',
      navigatorLanguage: 'tr-TR',
    }),
    'en'
  );

  // 2. /en pathname prefix wins over cookie, documentLang, navigatorLanguage
  assert.equal(
    resolveClientErrorLocale({
      pathname: '/en',
      cookie: 'scrolly_ui_lang=tr',
      documentLang: 'tr',
      navigatorLanguage: 'tr-TR',
    }),
    'en'
  );
  assert.equal(
    resolveClientErrorLocale({
      pathname: '/en/category/space',
      cookie: 'scrolly_ui_lang=tr',
      documentLang: 'tr',
      navigatorLanguage: 'tr-TR',
    }),
    'en'
  );
  // Non-/en pathnames like /english or / should not match /en prefix
  assert.equal(
    resolveClientErrorLocale({
      pathname: '/english',
      cookie: 'scrolly_ui_lang=tr',
      documentLang: 'tr',
      navigatorLanguage: 'tr-TR',
    }),
    'tr'
  );

  // 3. Language cookie wins over documentLang and navigatorLanguage
  assert.equal(
    resolveClientErrorLocale({
      pathname: '/',
      cookie: 'scrolly_ui_lang=en',
      documentLang: 'tr',
      navigatorLanguage: 'tr-TR',
    }),
    'en'
  );
  assert.equal(
    resolveClientErrorLocale({
      pathname: '/',
      cookie: 'scrolly_lang=tr',
      documentLang: 'en',
      navigatorLanguage: 'en-US',
    }),
    'tr'
  );

  // 4. document.documentElement.lang wins over navigator.language
  assert.equal(
    resolveClientErrorLocale({
      pathname: '/',
      cookie: null,
      documentLang: 'en-GB',
      navigatorLanguage: 'tr-TR',
    }),
    'en'
  );
  assert.equal(
    resolveClientErrorLocale({
      pathname: '/',
      cookie: null,
      documentLang: 'tr-TR',
      navigatorLanguage: 'en-US',
    }),
    'tr'
  );

  // 5. navigator.language is used when earlier signals are missing or unsupported
  assert.equal(
    resolveClientErrorLocale({
      pathname: '/',
      cookie: null,
      documentLang: '',
      navigatorLanguage: 'en-US',
    }),
    'en'
  );
  assert.equal(
    resolveClientErrorLocale({
      pathname: '/',
      cookie: null,
      documentLang: 'de-DE',
      navigatorLanguage: 'tr-TR',
    }),
    'tr'
  );

  // 6. Defaults to 'tr' when no supported signal exists (including SSR)
  assert.equal(
    resolveClientErrorLocale({
      pathname: '/',
      cookie: null,
      documentLang: null,
      navigatorLanguage: 'de-DE',
    }),
    'tr'
  );
  assert.equal(resolveClientErrorLocale(), 'tr');
});

test('resolveClientErrorLocale guards throwing browser globals safely', () => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  try {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      get() {
        return {
          get location() {
            throw new Error('location blocked');
          },
        };
      },
    });
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      get() {
        return {
          get cookie() {
            throw new Error('cookie blocked');
          },
          get documentElement() {
            throw new Error('documentElement blocked');
          },
        };
      },
    });
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      get() {
        return {
          get language() {
            throw new Error('navigator blocked');
          },
        };
      },
    });

    assert.equal(resolveClientErrorLocale(), 'tr');
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        writable: true,
        value: originalWindow,
      });
    }
    if (originalDocument === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      Object.defineProperty(globalThis, 'document', {
        configurable: true,
        writable: true,
        value: originalDocument,
      });
    }
    if (originalNavigator) {
      Object.defineProperty(globalThis, 'navigator', originalNavigator);
    }
  }
});

test('getErrorRecoveryContent returns localized URLs and copy for English and Turkish', () => {
  const en = getErrorRecoveryContent({ lang: 'en' });
  assert.equal(en.lang, 'en');
  assert.equal(en.heading, 'Something went wrong');
  assert.equal(en.subtitle, 'Try again, or return home to keep exploring.');
  assert.equal(en.tryAgainLabel, 'Try again');
  assert.equal(en.homeLabel, 'Home');
  assert.equal(en.homeHref, '/en');
  assert.equal(en.supportHref, '/contact?lang=en');
  assert.equal(en.supportLabel, 'Need help? Contact support');
  assert.equal(en.digest, null);
  assert.equal(en.digestLabel, null);

  const tr = getErrorRecoveryContent({ lang: 'tr' });
  assert.equal(tr.lang, 'tr');
  assert.equal(tr.heading, 'Bir şeyler ters gitti');
  assert.equal(tr.tryAgainLabel, 'Tekrar dene');
  assert.equal(tr.homeLabel, 'Ana sayfa');
  assert.equal(tr.homeHref, '/');
  assert.equal(tr.supportHref, '/iletisim');
  assert.equal(tr.digest, null);
  assert.equal(tr.digestLabel, null);
});

test('getErrorRecoveryContent applies fallbackTitle override and trims whitespace', () => {
  const overridden = getErrorRecoveryContent({
    lang: 'en',
    fallbackTitle: 'Discovery feed temporarily reset',
  });
  assert.equal(overridden.heading, 'Discovery feed temporarily reset');

  const blankFallback = getErrorRecoveryContent({
    lang: 'en',
    fallbackTitle: '   ',
  });
  assert.equal(blankFallback.heading, 'Something went wrong');
});

test('getErrorRecoveryContent displays error.digest only when present and non-empty', () => {
  const withEnDigest = getErrorRecoveryContent({
    lang: 'en',
    digest: 'ERR-8F4A9C21',
  });
  assert.equal(withEnDigest.digest, 'ERR-8F4A9C21');
  assert.equal(withEnDigest.digestLabel, 'Error reference: ERR-8F4A9C21');

  const withTrDigest = getErrorRecoveryContent({
    lang: 'tr',
    digest: '  ERR-1234  ',
  });
  assert.equal(withTrDigest.digest, 'ERR-1234');
  assert.equal(withTrDigest.digestLabel, 'Hata referansı: ERR-1234');

  const withoutDigest = getErrorRecoveryContent({
    lang: 'en',
    digest: undefined,
  });
  assert.equal(withoutDigest.digest, null);
  assert.equal(withoutDigest.digestLabel, null);

  const emptyDigest = getErrorRecoveryContent({
    lang: 'en',
    digest: '   ',
  });
  assert.equal(emptyDigest.digest, null);
  assert.equal(emptyDigest.digestLabel, null);
});

test('error boundary components wire lang, fallbackTitle, and localized recovery content', () => {
  const errorBoundarySrc = fs.readFileSync(
    path.join(root, 'components/ErrorBoundary.tsx'),
    'utf8'
  );
  assert.match(errorBoundarySrc, /lang\?:\s*Language/);
  assert.match(errorBoundarySrc, /lang=\{this\.props\.lang\}/);
  assert.match(errorBoundarySrc, /fallbackTitle=\{this\.props\.fallbackTitle\}/);

  const homeClientSrc = fs.readFileSync(
    path.join(root, 'components/HomeClient.tsx'),
    'utf8'
  );
  assert.match(homeClientSrc, /<ErrorBoundary[\s\S]*?lang=\{lang\}/);

  const appErrorSrc = fs.readFileSync(path.join(root, 'app/error.tsx'), 'utf8');
  assert.match(appErrorSrc, /usePathname/);
  assert.match(appErrorSrc, /resolveClientErrorLocale\(\{\s*pathname\s*\}\)/);
  assert.match(appErrorSrc, /<ErrorFallbackView[^>]*lang=\{lang\}/);

  const globalErrorSrc = fs.readFileSync(
    path.join(root, 'app/global-error.tsx'),
    'utf8'
  );
  assert.match(globalErrorSrc, /<html lang=\{content\.lang\}>/);
  assert.match(globalErrorSrc, /href=\{content\.homeHref\}/);
  assert.match(globalErrorSrc, /href=\{content\.supportHref\}/);
  assert.match(globalErrorSrc, /content\.digestLabel/);
});
