import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire, register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import React from 'react';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const requireFromHere = createRequire(import.meta.url);
const tsModuleUrl = pathToFileURL(requireFromHere.resolve('typescript')).href;

const loaderSource = `
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import tsModule from ${JSON.stringify(tsModuleUrl)};
const ts = tsModule.default ?? tsModule;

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
    const nextServerPath = path.resolve(root, 'node_modules/next/server.js');
    if (fs.existsSync(nextServerPath)) {
      return { url: pathToFileURL(nextServerPath).href, shortCircuit: true };
    }
  }
  if (specifier === 'next/og') {
    const nextOgPath = path.resolve(root, 'node_modules/next/og.js');
    if (fs.existsSync(nextOgPath)) {
      return { url: pathToFileURL(nextOgPath).href, shortCircuit: true };
    }
  }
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

export async function load(url, context, nextLoad) {
  if (url.endsWith('.json') && url.startsWith('file:')) {
    const filePath = new URL(url).pathname.replace(/^\\/([A-Za-z]:)/, '$1');
    return {
      format: 'module',
      shortCircuit: true,
      source: 'export default ' + fs.readFileSync(filePath, 'utf8') + ';',
    };
  }
  if (url.endsWith('.tsx') && url.startsWith('file:')) {
    const source = fs.readFileSync(fileURLToPath(url), 'utf8');
    const transpiled = ts.transpileModule(source, {
      fileName: fileURLToPath(url),
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    });
    return {
      format: 'module',
      shortCircuit: true,
      source: transpiled.outputText,
    };
  }
  return nextLoad(url, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`);

const { default: robots } = await import(pathToFileURL(path.join(root, 'app/robots.ts')).href);
const { default: OpenGraphImage } = await import(
  pathToFileURL(path.join(root, 'app/opengraph-image.tsx')).href
);
const { renderSafeOgImage } = await import(
  pathToFileURL(path.join(root, 'lib/safeOgImage.tsx')).href
);
const { isSearchOrAiBot } = await import(pathToFileURL(path.join(root, 'lib/locale.ts')).href);
const { proxy, config: proxyConfig, isTurkishDefaultCanonicalPath } = await import(
  pathToFileURL(path.join(root, 'proxy.ts')).href
);
const { NextRequest } = await import('next/server');

const GOOGLE_CRAWLER_UAS = [
  'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  'AdsBot-Google (+http://www.google.com/adsbot.html)',
  'Mozilla/5.0 (Linux; Android 5.0; SM-G920A) AppleWebKit (KHTML, like Gecko) Chrome Mobile Safari (compatible; AdsBot-Google-Mobile; +http://www.google.com/mobile/adsbot.html)',
  'Mediapartners-Google',
];

test('public/ads.txt exists with exact publisher ID and no conflicting app/ads.txt route handler', () => {
  const adsTxtPath = path.join(root, 'public/ads.txt');
  assert.equal(fs.existsSync(adsTxtPath), true, 'public/ads.txt must exist');
  assert.equal(
    fs.existsSync(path.join(root, 'app/ads.txt/route.ts')),
    false,
    'app/ads.txt/route.ts should not conflict with public/ads.txt'
  );

  const body = fs.readFileSync(adsTxtPath, 'utf8');
  assert.match(body, /^google\.com,\s*pub-1368005726792126,\s*DIRECT,\s*f08c47fec0942fa0$/m);
});

test('proxy matcher excludes /ads.txt and /robots.txt, and proxy() bypasses all crawler text endpoints', async () => {
  const primaryMatcher = proxyConfig.matcher[0];
  assert.match(primaryMatcher, /ads\\\.txt/);
  assert.match(primaryMatcher, /robots\\\.txt/);
  assert.match(primaryMatcher, /txt/);

  for (const bypassPath of ['/ads.txt', '/robots.txt', '/llms.txt', '/llms-full.txt']) {
    for (const ua of GOOGLE_CRAWLER_UAS) {
      const req = new NextRequest(`https://scrolly.live${bypassPath}`, {
        headers: {
          'user-agent': ua,
          'accept-language': 'en-US,en;q=0.9',
          'cf-ipcountry': 'US',
        },
      });
      const res = await proxy(req);
      assert.equal(res.status, 200, `${bypassPath} must not redirect or block for ${ua}`);
      assert.equal(res.headers.get('location'), null);
      assert.equal(res.headers.get('set-cookie'), null);
    }
  }
});

test('robots.ts explicitly allows Googlebot, AdsBot-Google, and Mediapartners-Google on public, legal, /ads.txt, and OG routes', () => {
  const config = robots();
  type RobotRule = { userAgent?: string | string[]; allow?: string | string[]; disallow?: string | string[] };
  const rules: RobotRule[] = Array.isArray(config.rules) ? config.rules : [config.rules];

  for (const requiredAgent of ['Googlebot', 'AdsBot-Google', 'AdsBot-Google-Mobile', 'Mediapartners-Google', '*']) {
    const rule = rules.find((r) => r.userAgent === requiredAgent);
    assert.ok(rule, `robots.ts must include explicit rule for ${requiredAgent}`);

    const allowList = Array.isArray(rule.allow) ? rule.allow : rule.allow ? [rule.allow] : [];
    const disallowList = Array.isArray(rule.disallow) ? rule.disallow : rule.disallow ? [rule.disallow] : [];

    for (const requiredAllow of [
      '/',
      '/ads.txt',
      '/api/og/',
      '/gizlilik-politikasi',
      '/kullanim-kosullari',
      '/cerez-politikasi',
      '/hakkimizda',
      '/iletisim',
      '/privacy',
      '/terms',
      '/cookies',
      '/about',
      '/contact',
    ]) {
      assert.ok(
        allowList.includes(requiredAllow),
        `${requiredAgent} allow list should include ${requiredAllow}`
      );
    }

    assert.ok(disallowList.includes('/api/auth/'), `${requiredAgent} should disallow /api/auth/`);
    assert.ok(disallowList.includes('/api/profile/'), `${requiredAgent} should disallow /api/profile/`);
    assert.ok(disallowList.includes('/api/'), `${requiredAgent} should disallow non-public /api/ write endpoints`);
  }
});

test('isSearchOrAiBot and proxy allow Googlebot, AdsBot-Google, and Mediapartners-Google without redirects or 403', async () => {
  for (const ua of GOOGLE_CRAWLER_UAS) {
    assert.equal(isSearchOrAiBot(ua), true, `isSearchOrAiBot should match ${ua}`);

    for (const pathname of [
      '/',
      '/en',
      '/gizlilik-politikasi',
      '/privacy?lang=en',
      '/kullanim-kosullari',
      '/terms?lang=en',
      '/cerez-politikasi',
      '/cookies?lang=en',
      '/hakkimizda',
      '/about?lang=en',
      '/iletisim',
      '/contact?lang=en',
      '/api/og/duel',
    ]) {
      const req = new NextRequest(`https://scrolly.live${pathname}`, {
        headers: {
          'user-agent': ua,
          'accept-language': 'en-US,en;q=0.9',
          'cf-ipcountry': 'US',
        },
      });
      const res = await proxy(req);
      assert.equal(res.status, 200, `${pathname} must return 200 pass-through for ${ua}`);
      assert.equal(res.headers.get('location'), null, `${pathname} must not redirect ${ua}`);
    }
  }
});

test('proxy retains cross-origin bot protection on write/AI-generation POST endpoints', async () => {
  const req = new NextRequest('https://scrolly.live/api/ai/generate-card', {
    method: 'POST',
    headers: {
      'user-agent': 'AdsBot-Google',
      origin: 'https://evil.example.com',
      'sec-fetch-site': 'cross-site',
    },
  });
  const res = await proxy(req);
  assert.equal(res.status, 403);
});

test('proxy recognizes /cookies and /cerez-politikasi as Turkish default canonical paths', () => {
  assert.equal(isTurkishDefaultCanonicalPath('/cookies'), true);
  assert.equal(isTurkishDefaultCanonicalPath('/cerez-politikasi'), true);
});

test('OG routes materialize PNG buffers via renderSafeOgImage instead of raw lazy ImageResponse streams', () => {
  const ogFiles = [
    'app/api/og/duel/route.tsx',
    'app/api/og/daily/route.tsx',
    'app/api/og/fact/[slug]/route.tsx',
    'app/api/og/learn/[pair]/[slug]/route.tsx',
    'app/opengraph-image.tsx',
    'lib/factOpenGraphImage.tsx',
    'lib/viralOgCard.tsx',
  ];

  for (const relPath of ogFiles) {
    const src = fs.readFileSync(path.join(root, relPath), 'utf8');
    assert.match(src, /renderSafeOgImage/, `${relPath} must use renderSafeOgImage`);
    assert.doesNotMatch(src, /new ImageResponse\(/, `${relPath} must not return unbuffered new ImageResponse directly`);
  }

  const helperSrc = fs.readFileSync(path.join(root, 'lib/safeOgImage.tsx'), 'utf8');
  assert.match(helperSrc, /arrayBuffer\(\)/, 'renderSafeOgImage must materialize PNG buffer before returning');
  assert.match(helperSrc, /status:\s*200/, 'renderSafeOgImage must return HTTP 200 even on fallback');
  assert.match(
    helperSrc,
    /EMERGENCY_FALLBACK_PNG_BASE64/,
    'renderSafeOgImage must include a last-resort 1x1 PNG fallback'
  );

  const challengePageSrc = fs.readFileSync(path.join(root, 'app/challenge/[code]/page.tsx'), 'utf8');
  assert.match(
    challengePageSrc,
    /getChallengeByCode\(code\)\.catch\(\(\) => null\)/,
    'challenge generateMetadata must catch DB errors cleanly'
  );
});

test('app/opengraph-image.tsx renders HTTP 200 valid PNG via renderSafeOgImage', async () => {
  const res = await OpenGraphImage();
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  const bytes = new Uint8Array(await res.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  assert.ok(bytes.byteLength > 1000, 'root opengraph-image PNG should contain rendered card bytes');
});

test('renderSafeOgImage falls back to 1x1 emergency PNG with HTTP 200 when all Satori renders fail', async () => {
  const res = await renderSafeOgImage(
    React.createElement('div', { style: { display: 'flex' } }, 'Invalid dimensions'),
    { width: 0, height: 0 },
    { title: 'Fallback', subtitle: 'Should hit emergency 1x1 PNG' }
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  const bytes = new Uint8Array(await res.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  assert.equal(bytes.byteLength, 70, 'emergency fallback should be the 70-byte 1x1 PNG');
});

test('all TR/EN legal pages exist with real content, consistent dates, reciprocal hreflang, and footer links', () => {
  const legalPages = [
    { file: 'app/gizlilik-politikasi/page.tsx', trHref: 'https://scrolly.live/gizlilik-politikasi', enHref: 'https://scrolly.live/privacy?lang=en' },
    { file: 'app/privacy/page.tsx', trHref: 'https://scrolly.live/gizlilik-politikasi', enHref: 'https://scrolly.live/privacy?lang=en' },
    { file: 'app/kullanim-kosullari/page.tsx', trHref: 'https://scrolly.live/kullanim-kosullari', enHref: 'https://scrolly.live/terms?lang=en' },
    { file: 'app/terms/page.tsx', trHref: 'https://scrolly.live/kullanim-kosullari', enHref: 'https://scrolly.live/terms?lang=en' },
    { file: 'app/cerez-politikasi/page.tsx', trHref: 'https://scrolly.live/cerez-politikasi', enHref: 'https://scrolly.live/cookies?lang=en' },
    { file: 'app/cookies/page.tsx', trHref: 'https://scrolly.live/cerez-politikasi', enHref: 'https://scrolly.live/cookies?lang=en' },
    { file: 'app/hakkimizda/page.tsx', trHref: 'https://scrolly.live/hakkimizda', enHref: 'https://scrolly.live/about?lang=en' },
    { file: 'app/about/page.tsx', trHref: 'https://scrolly.live/hakkimizda', enHref: 'https://scrolly.live/about?lang=en' },
    { file: 'app/iletisim/page.tsx', trHref: 'https://scrolly.live/iletisim', enHref: 'https://scrolly.live/contact?lang=en' },
    { file: 'app/contact/page.tsx', trHref: 'https://scrolly.live/iletisim', enHref: 'https://scrolly.live/contact?lang=en' },
  ];

  for (const page of legalPages) {
    const fullPath = path.join(root, page.file);
    assert.equal(fs.existsSync(fullPath), true, `Missing legal page ${page.file}`);
    const src = fs.readFileSync(fullPath, 'utf8');
    assert.doesNotMatch(src, /lorem ipsum|TODO|TBD|pub-XXXX/i, `${page.file} must not contain placeholder text`);
    assert.match(src, /scrolly\.live/, `${page.file} must reference scrolly.live`);
    assert.ok(src.includes(page.enHref), `${page.file} must declare EN hreflang ${page.enHref}`);
    assert.ok(
      src.includes(page.trHref) || src.includes('CANONICAL_URL'),
      `${page.file} must declare TR hreflang ${page.trHref}`
    );
  }

  // Verify consistent December / Aralık 2026 dates (no stale November / Kasım 2026)
  for (const dateFile of [
    'components/PrivacyPolicyView.tsx',
    'app/gizlilik-politikasi/page.tsx',
    'app/terms/page.tsx',
    'app/kullanim-kosullari/page.tsx',
    'app/cookies/page.tsx',
    'app/cerez-politikasi/page.tsx',
    'app/hakkimizda/page.tsx',
  ]) {
    const src = fs.readFileSync(path.join(root, dateFile), 'utf8');
    assert.doesNotMatch(src, /November 2026|Kasım 2026/, `${dateFile} should use consistent December/Aralık 2026 date`);
    assert.match(src, /December 2026|Aralık 2026/, `${dateFile} should contain December 2026 or Aralık 2026`);
  }

  // Verify SiteTrustFooter links all four legal/trust areas in both TR and EN
  const footerSrc = fs.readFileSync(path.join(root, 'components/SiteTrustFooter.tsx'), 'utf8');
  for (const expectedLink of [
    '/hakkimizda',
    '/gizlilik-politikasi',
    '/kullanim-kosullari',
    '/cerez-politikasi',
    '/iletisim',
    '/about${langSuffix}',
    '/privacy${langSuffix}',
    '/terms${langSuffix}',
    '/cookies${langSuffix}',
    '/contact${langSuffix}',
  ]) {
    assert.ok(footerSrc.includes(expectedLink), `SiteTrustFooter must link ${expectedLink}`);
  }
});
