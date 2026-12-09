import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = fs.readFileSync(path.join(root, 'app/globals.css'), 'utf8');
const dockSource = fs.readFileSync(path.join(root, 'components/IosFloatingIslandDock.tsx'), 'utf8');
const adSource = fs.readFileSync(path.join(root, 'components/StickyAdBanner.tsx'), 'utf8');
const cookieSource = fs.readFileSync(path.join(root, 'components/CookieBanner.tsx'), 'utf8');

test('root initializes bottom chrome scroll-padding offset tokens to 0px', () => {
  assert.match(css, /--cik-dock-offset:\s*0px;/);
  assert.match(css, /--cik-ad-offset:\s*0px;/);
  assert.match(css, /--cik-cookie-offset:\s*0px;/);
});

test('html applies token-driven scroll-padding-bottom for WCAG 2.4.11 / C43', () => {
  const htmlBlockMatch = css.match(/html\s*\{[^}]*\}/);
  assert.ok(htmlBlockMatch, 'missing html rule in app/globals.css');
  const htmlBlock = htmlBlockMatch[0];
  assert.match(htmlBlock, /scroll-padding-bottom:\s*calc\(/);
  assert.match(htmlBlock, /var\(--cik-dock-offset\)/);
  assert.match(htmlBlock, /var\(--cik-ad-offset\)/);
  assert.match(htmlBlock, /var\(--cik-cookie-offset\)/);
  assert.match(htmlBlock, /env\(safe-area-inset-bottom,\s*0px\)/);
  assert.match(htmlBlock, /var\(--cik-space-16\)/);
});

test('mobile dock offset is scoped below 1024px to match lg:hidden wrapper', () => {
  assert.match(
    css,
    /@media\s*\(max-width:\s*1023px\)\s*\{\s*html\[data-cik-dock='open'\]\s*\{\s*--cik-dock-offset:\s*calc\(var\(--cik-space-64\)\s*\+\s*var\(--cik-space-8\)\);\s*\}\s*\}/,
  );
});

test('sticky ad and cookie banner map to spacing token formulas', () => {
  assert.match(
    css,
    /html\[data-cik-sticky-ad='open'\]\s*\{\s*--cik-ad-offset:\s*calc\(var\(--cik-space-64\)\s*\+\s*var\(--cik-space-16\)\);\s*\}/,
  );
  assert.match(
    css,
    /html\[data-cik-cookie='open'\]\s*\{\s*--cik-cookie-offset:\s*calc\(var\(--cik-space-48\)\s*\+\s*var\(--cik-space-4\)\);\s*\}/,
  );
});

test('IosFloatingIslandDock publishes and cleans up data-cik-dock', () => {
  assert.match(dockSource, /document\.documentElement\.dataset\.cikDock\s*=\s*'open'/);
  assert.match(dockSource, /delete document\.documentElement\.dataset\.cikDock/);
});

test('StickyAdBanner publishes and cleans up data-cik-sticky-ad when filled and not blocked by sheet', () => {
  assert.match(adSource, /if\s*\(!isAdFilled\s*\|\|\s*sheetOpen\)/);
  assert.match(adSource, /document\.documentElement\.dataset\.cikStickyAd\s*=\s*'open'/);
  assert.match(adSource, /delete document\.documentElement\.dataset\.cikStickyAd/);
});

test('CookieBanner continues to publish data-cik-cookie', () => {
  assert.match(cookieSource, /document\.documentElement\.dataset\.cikCookie\s*=\s*'open'/);
  assert.match(cookieSource, /delete document\.documentElement\.dataset\.cikCookie/);
});
