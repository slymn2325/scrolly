import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';

import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const requireFromHere = createRequire(import.meta.url);
const tsModuleUrl = pathToFileURL(requireFromHere.resolve('typescript')).href;

const tsxLoaderSource = `
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import tsModule from ${JSON.stringify(tsModuleUrl)};
const ts = tsModule.default ?? tsModule;

const root = ${JSON.stringify(root)};

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'next/og') {
    const nextOgPath = path.resolve(root, 'node_modules/next/og.js');
    if (fs.existsSync(nextOgPath)) {
      return { url: pathToFileURL(nextOgPath).href, shortCircuit: true };
    }
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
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

register(`data:text/javascript,${encodeURIComponent(tsxLoaderSource)}`);

const { isAdEligiblePathname } = await import('@/lib/adsense');
const { isSearchOrAiBot } = await import('@/lib/locale');
const { hasUnsupportedOgScript, renderSafeOgImage } = await import('@/lib/safeOgImage');
const { config: proxyConfig, proxy } = await import('@/proxy');
const { default: robots } = await import('@/app/robots');
const { NextRequest } = await import('next/server');

test('public/ads.txt is clean UTF-8 LF-only with exact publisher line and no placeholder', () => {
  const adsTxtPath = path.join(root, 'public', 'ads.txt');
  const raw = fs.readFileSync(adsTxtPath, 'utf8');
  assert.equal(raw.includes('\r'), false, 'ads.txt must use LF line endings only');
  assert.equal(raw.includes('pub-XXXXXXXXXXXXXXXX'), false, 'ads.txt must not contain placeholder publisher ID');
  assert.match(raw, /^google\.com,\s*pub-1368005726792126,\s*DIRECT,\s*f08c47fec0942fa0$/m);
});

test('next.config.mjs serves /ads.txt as plain text with short cache and includes AdSense CSP origins', () => {
  const configSource = fs.readFileSync(path.join(root, 'next.config.mjs'), 'utf8');
  assert.match(configSource, /source:\s*['"]\/ads\.txt['"]/);
  assert.match(configSource, /text\/plain;\s*charset=utf-8/i);
  assert.match(configSource, /max-age=300/);
  assert.equal(configSource.includes('https://*.googlesyndication.com'), true);
  assert.equal(configSource.includes('https://fundingchoicesmessages.google.com'), true);
  assert.equal(configSource.includes('https://*.adtrafficquality.google'), true);
  assert.equal(configSource.includes('https://*.googleadservices.com'), true);
  assert.equal(configSource.includes('https://adservice.google.com'), true);
});

test('isSearchOrAiBot recognizes Google Search and AdSense crawlers', () => {
  const bots = [
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'AdsBot-Google (+http://www.google.com/adsbot.html)',
    'Mozilla/5.0 (Linux; Android 6.0.1) AdsBot-Google-Mobile',
    'Mediapartners-Google',
    'Google-Display-Ads-Bot',
  ];
  for (const ua of bots) {
    assert.equal(isSearchOrAiBot(ua), true, `expected bot match for ${ua}`);
  }
});

test('proxy passes Google and AdSense crawlers through / without redirect or Set-Cookie and skips *.txt', async () => {
  const bots = [
    'Googlebot/2.1',
    'AdsBot-Google',
    'AdsBot-Google-Mobile',
    'Mediapartners-Google',
    'Google-Display-Ads-Bot',
  ];

  for (const ua of bots) {
    const req = new NextRequest('https://scrolly.live/', {
      headers: {
        'user-agent': ua,
        'accept-language': 'en-US,en;q=0.9',
        'cf-ipcountry': 'US',
      },
    });
    const res = await proxy(req);
    assert.equal(res.status, 200, `expected 200 pass-through for ${ua}`);
    assert.equal(res.headers.get('location'), null, `unexpected redirect for ${ua}`);
    assert.equal(res.headers.get('x-scrolly-lang'), 'tr', `expected TR default for ${ua}`);
    assert.equal(res.headers.get('set-cookie'), null, `expected no Set-Cookie for ${ua}`);
  }

  const pageMatcher = new RegExp(`^${proxyConfig.matcher[0]}$`);
  assert.equal(pageMatcher.test('/ads.txt'), false, 'proxy matcher must skip /ads.txt');
  assert.equal(pageMatcher.test('/robots.txt'), false, 'proxy matcher must skip /robots.txt');
  assert.equal(pageMatcher.test('/'), true, 'proxy matcher should cover /');
});

test('robots.ts explicitly allows Google Search and AdSense crawlers on /, /ads.txt, and /api/og/', () => {
  const output = robots();
  const rules = Array.isArray(output.rules) ? output.rules : [output.rules];
  const expectedBots = [
    'Googlebot',
    'AdsBot-Google',
    'AdsBot-Google-Mobile',
    'Mediapartners-Google',
  ];

  for (const bot of expectedBots) {
    const rule = rules.find((entry) => entry.userAgent === bot);
    assert.ok(rule, `missing robots rule for ${bot}`);
    const allowList = Array.isArray(rule.allow) ? rule.allow : rule.allow ? [rule.allow] : [];
    assert.equal(allowList.includes('/'), true, `${bot} must allow /`);
    assert.equal(allowList.includes('/ads.txt'), true, `${bot} must allow /ads.txt`);
    assert.equal(allowList.includes('/api/og/'), true, `${bot} must allow /api/og/`);
  }
});

test('robots.ts advertises only canonical /sitemap.xml while sub-sitemap routes remain intact', () => {
  const output = robots();
  const sitemaps = Array.isArray(output.sitemap)
    ? output.sitemap
    : output.sitemap
      ? [output.sitemap]
      : [];
  assert.deepEqual(sitemaps, ['https://scrolly.live/sitemap.xml']);

  const subSitemapFiles = [
    'app/sitemap-facts.xml/route.ts',
    'app/sitemap-learn.xml/route.ts',
    'app/sitemap-categories.xml/route.ts',
    'app/sitemap-collections.xml/route.ts',
  ];
  for (const relPath of subSitemapFiles) {
    assert.equal(
      fs.existsSync(path.join(root, relPath)),
      true,
      `sub-sitemap endpoint ${relPath} must remain reachable`
    );
  }

  const seoAuditSource = fs.readFileSync(path.join(root, 'scripts/seoAudit.mjs'), 'utf8');
  assert.match(seoAuditSource, /const expectedSitemaps = \['\/sitemap\.xml'\];/);
  assert.match(seoAuditSource, /path:\s*'\/sitemap-facts\.xml'/);
  assert.match(seoAuditSource, /path:\s*'\/sitemap-learn\.xml'/);
  assert.match(seoAuditSource, /path:\s*'\/sitemap-categories\.xml'/);
  assert.match(seoAuditSource, /path:\s*'\/sitemap-collections\.xml'/);
});

test('isAdEligiblePathname blocks utility, embed, duel, challenge, daily-date, legal, and API routes', () => {
  const disallowed = [
    '/embed/123',
    '/studio',
    '/create',
    '/duello/ABC123',
    '/en/duel/ABC123',
    '/challenge/ABC1234',
    '/gunluk/2026-12-01',
    '/en/daily/2026-12-01',
    '/privacy',
    '/gizlilik-politikasi',
    '/cookies',
    '/cerez-politikasi',
    '/terms',
    '/kullanim-kosullari',
    '/about',
    '/hakkimizda',
    '/contact',
    '/iletisim',
    '/api/facts',
  ];
  for (const route of disallowed) {
    assert.equal(isAdEligiblePathname(route), false, `expected disallowed: ${route}`);
  }

  const allowed = [
    '/',
    '/en',
    '/kart/sample',
    '/en/fact/sample',
    '/kelime/resilient',
    '/kategori/uzay',
    '/en/category/space',
    '/daily',
  ];
  for (const route of allowed) {
    assert.equal(isAdEligiblePathname(route), true, `expected allowed: ${route}`);
  }
});

test('renderSafeOgImage always returns HTTP 200 PNG bytes for unsupported Arabic script and throwing nodes', async () => {
  assert.equal(hasUnsupportedOgScript('مرحبا بالعالم'), true);
  assert.equal(hasUnsupportedOgScript('Merhaba Dünya'), false);

  const arabicNode = React.createElement(
    'div',
    { style: { display: 'flex', width: '100%', height: '100%' } },
    'مرحبا بالعالم'
  );
  const arabicRes = await renderSafeOgImage(
    arabicNode,
    { width: 600, height: 315 },
    { title: 'Scrolly Safe Fallback', subtitle: 'Fallback PNG for crawler verification.' }
  );
  assert.equal(arabicRes.status, 200);
  assert.equal(arabicRes.headers.get('content-type'), 'image/png');
  const arabicBytes = new Uint8Array(await arabicRes.arrayBuffer());
  assert.deepEqual([...arabicBytes.slice(0, 4)], [0x89, 0x50, 0x4e, 0x47]);

  const ThrowingNode = () => {
    throw new Error('simulated satori failure');
  };
  const errRes = await renderSafeOgImage(
    React.createElement(ThrowingNode),
    { width: 600, height: 315 },
    { title: 'Scrolly Safe Fallback', subtitle: 'Fallback PNG after render error.' }
  );
  assert.equal(errRes.status, 200);
  assert.equal(errRes.headers.get('content-type'), 'image/png');
  const errBytes = new Uint8Array(await errRes.arrayBuffer());
  assert.deepEqual([...errBytes.slice(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
});

test('Cookie policy routes exist and are linked from SiteTrustFooter, DesktopLeftNav, HomeScreen, and SettingsSheet', () => {
  assert.equal(fs.existsSync(path.join(root, 'app', 'cerez-politikasi', 'page.tsx')), true);
  assert.equal(fs.existsSync(path.join(root, 'app', 'cookies', 'page.tsx')), true);

  const files = [
    'components/SiteTrustFooter.tsx',
    'components/DesktopLeftNav.tsx',
    'components/HomeScreen.tsx',
    'components/profile/SettingsSheet.tsx',
  ];
  for (const relPath of files) {
    const content = fs.readFileSync(path.join(root, relPath), 'utf8');
    assert.equal(
      content.includes('/cerez-politikasi') || content.includes('/cookies'),
      true,
      `${relPath} must link to the Cookie Policy`
    );
  }
});

test('proxy emits matching x-scrolly-lang and Content-Language for shared canonical routes', async () => {
  const routes = [
    '/daily',
    '/publishers',
    '/cookies',
    '/cerez-politikasi',
    '/collections/space-mysteries',
  ];

  for (const pathname of routes) {
    const trReq = new NextRequest(`https://scrolly.live${pathname}`, {
      headers: { 'accept-language': 'en-US,en;q=0.9' },
    });
    const trRes = await proxy(trReq);
    assert.equal(trRes.headers.get('x-scrolly-lang'), 'tr', `${pathname} should default to tr`);
    assert.equal(trRes.headers.get('content-language'), 'tr', `${pathname} Content-Language should be tr`);

    const enReq = new NextRequest(`https://scrolly.live${pathname}?lang=en`, {
      headers: { 'accept-language': 'tr-TR,tr;q=0.9' },
    });
    const enRes = await proxy(enReq);
    assert.equal(enRes.headers.get('x-scrolly-lang'), 'en', `${pathname}?lang=en should emit en`);
    assert.equal(enRes.headers.get('content-language'), 'en', `${pathname}?lang=en Content-Language should be en`);
  }
});
