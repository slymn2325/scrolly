import assert from 'node:assert/strict';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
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
  if (specifier === 'next/server') {
    const nextServerPath = path.resolve(root, 'node_modules/next/server.js');
    if (fs.existsSync(nextServerPath)) {
      return { url: pathToFileURL(nextServerPath).href, shortCircuit: true };
    }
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

function makeFact(id: string, translatedLangs: string[] = []): FactCard {
  const translations: Record<string, { title: string; factText: string }> = {};
  for (const lang of translatedLangs) {
    translations[lang] = {
      title: `Title ${id} (${lang})`,
      factText: `Fact body ${id} (${lang})`,
    };
  }
  return {
    id,
    slug: `fact-${id}`,
    category: 'space',
    accentColor: '#4F46E5',
    iconName: 'Sparkles',
    sourceName: 'NASA',
    sourceUrl: 'https://nasa.gov',
    tr: {
      slug: `fact-tr-${id}`,
      title: `Başlık ${id}`,
      factText: `Bilgi metni ${id}`,
      deepDiveDetail: 'Detay',
      sourceHint: 'NASA',
      tag: 'Uzay',
      quiz: { question: 'S?', options: ['A', 'B', 'C'], correctIndex: 0, explanation: 'E' },
    },
    en: {
      slug: `fact-en-${id}`,
      title: `Title ${id}`,
      factText: `Fact text ${id}`,
      deepDiveDetail: 'Detail',
      sourceHint: 'NASA',
      tag: 'Space',
      quiz: { question: 'Q?', options: ['A', 'B', 'C'], correctIndex: 0, explanation: 'E' },
    },
    translations,
  } as FactCard;
}

test('proxy redirects root / for non-Turkish Accept-Language and CF-IPCountry with 307, preserves Googlebot on /', async () => {
  const { NextRequest } = await import('next/server');
  const { proxy } = await import(pathToFileURL(path.join(root, 'proxy.ts')).href);

  // Spanish Accept-Language -> 307 /es
  const esReq = new NextRequest('https://scrolly.live/', {
    headers: { 'accept-language': 'es-ES,es;q=0.9' },
  });
  const esRes = await proxy(esReq);
  assert.equal(esRes.status, 307);
  assert.equal(esRes.headers.get('location'), 'https://scrolly.live/es');
  assert.equal(esRes.headers.get('cache-control'), 'private, no-store, max-age=0');
  assert.match(esRes.headers.get('vary') || '', /Accept-Language/);
  assert.match(esRes.headers.get('set-cookie') || '', /scrolly_ui_lang=es/);

  // German CF-IPCountry -> 307 /de
  const deReq = new NextRequest('https://scrolly.live/', {
    headers: { 'cf-ipcountry': 'DE' },
  });
  const deRes = await proxy(deReq);
  assert.equal(deRes.status, 307);
  assert.equal(deRes.headers.get('location'), 'https://scrolly.live/de');
  assert.match(deRes.headers.get('set-cookie') || '', /scrolly_ui_lang=de/);

  // Googlebot on / -> 200 pass-through with Turkish locale
  const botReq = new NextRequest('https://scrolly.live/', {
    headers: {
      'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      'accept-language': 'es-ES',
    },
  });
  const botRes = await proxy(botReq);
  assert.equal(botRes.status, 200);
  assert.equal(botRes.headers.get('x-scrolly-lang'), 'tr');
  assert.equal(botRes.headers.get('content-language'), 'tr');

  // /?lang=es -> 308 /es
  const queryReq = new NextRequest('https://scrolly.live/?lang=es&tab=quiz');
  const queryRes = await proxy(queryReq);
  assert.equal(queryRes.status, 308);
  assert.equal(queryRes.headers.get('location'), 'https://scrolly.live/es?tab=quiz');

  // /?lang=tr -> stays on / without redirecting
  const trQueryReq = new NextRequest('https://scrolly.live/?lang=tr', {
    headers: { 'cf-ipcountry': 'DE' },
  });
  const trQueryRes = await proxy(trQueryReq);
  assert.equal(trQueryRes.status, 200);
  assert.equal(trQueryRes.headers.get('x-scrolly-lang'), 'tr');
});

test('home metadata provides localized titles, OG locales, and thin-content-guarded robots and hreflang', async () => {
  const { buildFeedRouteMetadata } = await import(
    pathToFileURL(path.join(root, 'lib/homeMetadata.ts')).href
  );
  const { ENABLED_LANG_CODES } = await import(
    pathToFileURL(path.join(root, 'lib/languages.ts')).href
  );

  // Without translated facts for non-TR/EN
  const emptyFacts = [makeFact('1'), makeFact('2'), makeFact('3')];
  const esMetaUntranslated = buildFeedRouteMetadata('es', {}, emptyFacts);
  assert.match(String(esMetaUntranslated.title), /Desliza/);
  assert.equal(esMetaUntranslated.openGraph?.locale, 'es_ES');
  assert.deepEqual(esMetaUntranslated.robots, { index: false, follow: true });
  assert.equal(esMetaUntranslated.alternates?.canonical, 'https://scrolly.live/en');
  assert.deepEqual(esMetaUntranslated.alternates?.languages, {
    tr: 'https://scrolly.live',
    en: 'https://scrolly.live/en',
    'x-default': 'https://scrolly.live',
  });

  // With >= 3 translated facts for ES
  const esTranslatedFacts = [
    makeFact('1', ['es']),
    makeFact('2', ['es']),
    makeFact('3', ['es']),
  ];
  const esMetaTranslated = buildFeedRouteMetadata('es', {}, esTranslatedFacts);
  assert.deepEqual(esMetaTranslated.robots, { index: true, follow: true });
  assert.equal(esMetaTranslated.alternates?.canonical, 'https://scrolly.live/es');
  assert.equal(
    (esMetaTranslated.alternates?.languages as Record<string, string>)?.es,
    'https://scrolly.live/es'
  );

  // All 12 enabled languages produce distinct non-empty titles and OG locales
  for (const code of ENABLED_LANG_CODES) {
    const meta = buildFeedRouteMetadata(code, {}, emptyFacts);
    assert.ok(typeof meta.title === 'string' && meta.title.length > 10, `title missing for ${code}`);
    assert.ok(meta.openGraph?.locale, `OG locale missing for ${code}`);
  }
});
