import assert from 'node:assert/strict';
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
  if (specifier === 'next/server') {
    return nextResolve('next/server.js', context);
  }
  if (specifier.startsWith('@/')) {
    const target = path.resolve(root, specifier.slice(2));
    const resolved = tryResolveTsFile(target);
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
    const parentDir = path.dirname(new URL(context.parentURL).pathname);
    const target = path.resolve(parentDir, specifier);
    const resolved = tryResolveTsFile(target);
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url.endsWith('.json')) {
    const raw = fs.readFileSync(new URL(url), 'utf8');
    return { format: 'module', source: 'export default ' + raw + ';', shortCircuit: true };
  }
  return nextLoad(url, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`);

const { ENABLED_LANG_CODES, getLanguageMeta } = await import('@/lib/languages');
const { getDirectionForLocale, getLangDirProps, normalizeAppLocale } = await import('@/lib/locale');
const { isTurkishDefaultCanonicalPath, proxy } = await import('@/proxy');
const { NextRequest } = await import('next/server');

test('getLangDirProps returns valid BCP 47 lang and dir for all 12 enabled locales', () => {
  assert.equal(ENABLED_LANG_CODES.length, 12);
  for (const code of ENABLED_LANG_CODES) {
    const meta = getLanguageMeta(code);
    assert.ok(meta, `missing language metadata for ${code}`);
    assert.deepEqual(getLangDirProps(code), {
      lang: code,
      dir: code === 'ar' ? 'rtl' : 'ltr',
    });
    assert.equal(getDirectionForLocale(code), code === 'ar' ? 'rtl' : 'ltr');
    assert.equal(normalizeAppLocale(code), code);
  }
});

test('getLangDirProps normalizes regional tags, uses fallback, and omits invalid tags', () => {
  assert.deepEqual(getLangDirProps('en-US'), { lang: 'en', dir: 'ltr' });
  assert.deepEqual(getLangDirProps('ar-SA'), { lang: 'ar', dir: 'rtl' });
  assert.deepEqual(getLangDirProps('ja_JP'), { lang: 'ja', dir: 'ltr' });
  assert.deepEqual(getLangDirProps(undefined, 'en'), { lang: 'en', dir: 'ltr' });
  assert.deepEqual(getLangDirProps('invalid-xx', 'tr'), { lang: 'tr', dir: 'ltr' });
  assert.deepEqual(getLangDirProps('invalid-xx'), {});
  assert.deepEqual(getLangDirProps(null), {});
});

test('isTurkishDefaultCanonicalPath matches studio, legal, and Turkish canonical routes', () => {
  for (const canonical of [
    '/studio',
    '/contact',
    '/about',
    '/privacy',
    '/terms',
    '/hakkimizda',
    '/gizlilik-politikasi',
    '/kullanim-kosullari',
    '/iletisim',
    '/fact/space-1',
    '/category/space',
    '/kart/uzay-1',
    '/kategori/uzay',
    '/kelime/ubiquitous',
  ]) {
    assert.equal(isTurkishDefaultCanonicalPath(canonical), true, `expected ${canonical} to match`);
  }

  for (const nonCanonical of [
    '/en',
    '/en/category/space',
    '/es/category/space',
    '/ar/category/space',
    '/learn/tr-en/ubiquitous',
  ]) {
    assert.equal(
      isTurkishDefaultCanonicalPath(nonCanonical),
      false,
      `expected ${nonCanonical} not to match`
    );
  }
});

test('proxy emits matching x-scrolly-lang and Content-Language for localized routes', async () => {
  for (const code of ['es', 'de', 'ja', 'ar', 'fr', 'ko', 'zh'] as const) {
    const req = new NextRequest(`https://scrolly.live/${code}/category/space`, {
      headers: { 'accept-language': 'en-US,en;q=0.9' },
    });
    const res = await proxy(req);
    assert.equal(res.headers.get('x-scrolly-lang'), code);
    assert.equal(res.headers.get('content-language'), code);
  }
});

test('proxy emits tr for canonical routes without ?lang=en even with Accept-Language: en-US', async () => {
  for (const pathname of ['/studio', '/contact', '/about', '/privacy', '/terms']) {
    const trReq = new NextRequest(`https://scrolly.live${pathname}`, {
      headers: { 'accept-language': 'en-US,en;q=0.9' },
    });
    const trRes = await proxy(trReq);
    assert.equal(trRes.headers.get('x-scrolly-lang'), 'tr', `${pathname} should default to tr`);
    assert.equal(
      trRes.headers.get('content-language'),
      'tr',
      `${pathname} Content-Language should be tr`
    );

    const enReq = new NextRequest(`https://scrolly.live${pathname}?lang=en`, {
      headers: { 'accept-language': 'tr-TR,tr;q=0.9' },
    });
    const enRes = await proxy(enReq);
    assert.equal(enRes.headers.get('x-scrolly-lang'), 'en', `${pathname}?lang=en should emit en`);
    assert.equal(
      enRes.headers.get('content-language'),
      'en',
      `${pathname}?lang=en Content-Language should be en`
    );
  }
});
