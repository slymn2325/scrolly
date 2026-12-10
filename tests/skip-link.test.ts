import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function walkFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile() && /\.(tsx|jsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

test('RootHtmlShell renders SkipToContentLink as first child of body before {children}', () => {
  const source = fs.readFileSync(path.join(root, 'components/RootHtmlShell.tsx'), 'utf8');
  const bodyIdx = source.indexOf('<body');
  const skipIdx = source.indexOf('<SkipToContentLink');
  const childrenIdx = source.indexOf('{children}');

  assert.ok(bodyIdx >= 0, 'RootHtmlShell must render <body>');
  assert.ok(skipIdx > bodyIdx, 'SkipToContentLink must be inside <body>');
  assert.ok(childrenIdx > skipIdx, 'SkipToContentLink must precede {children}');
});

test('HomeClient does not render a duplicate skip link or legacy #feed-stage target', () => {
  const source = fs.readFileSync(path.join(root, 'components/HomeClient.tsx'), 'utf8');
  assert.equal(source.includes('#feed-stage'), false, 'HomeClient must not link to #feed-stage');
  assert.equal(
    source.includes('id="feed-stage"'),
    false,
    'HomeClient must not use id="feed-stage"'
  );
  assert.ok(source.includes('<MainLandmark'), 'HomeClient must use MainLandmark');
});

test('MainLandmark sets id="main-content", tabIndex={-1}, and scroll-mt-20 by default', () => {
  const source = fs.readFileSync(path.join(root, 'components/cikartma/MainLandmark.tsx'), 'utf8');
  assert.ok(source.includes("id = 'main-content'"), 'MainLandmark default id must be main-content');
  assert.ok(source.includes('tabIndex = -1'), 'MainLandmark default tabIndex must be -1');
  assert.ok(source.includes('scroll-mt-20'), 'MainLandmark must apply scroll-mt-20');
});

test('SkipToContentLink meets WCAG focus visibility, localization, and progressive enhancement requirements', () => {
  const source = fs.readFileSync(
    path.join(root, 'components/cikartma/SkipToContentLink.tsx'),
    'utf8'
  );
  assert.ok(source.includes('sr-only'), 'SkipToContentLink must be sr-only until focused');
  assert.ok(source.includes('focus:not-sr-only'), 'SkipToContentLink must reveal on focus');
  assert.ok(
    source.includes('focus:fixed'),
    'SkipToContentLink must use fixed positioning on focus'
  );
  assert.ok(
    source.includes('focus:z-toast'),
    'SkipToContentLink must sit at z-toast above sticky headers'
  );
  assert.ok(source.includes('focus:bg-cik-cta'), 'SkipToContentLink must use bg-cik-cta token');
  assert.ok(
    source.includes('focus:text-cik-on-cta'),
    'SkipToContentLink must use text-cik-on-cta token'
  );
  assert.ok(source.includes('İçeriğe geç'), 'SkipToContentLink must include Turkish label');
  assert.ok(source.includes('Skip to content'), 'SkipToContentLink must include English label');
  assert.ok(
    source.includes('MutationObserver'),
    'SkipToContentLink must observe document.documentElement.lang changes'
  );
  assert.ok(source.includes('.focus('), 'SkipToContentLink must focus #main-content on click');
  assert.equal(
    source.includes('outline-none'),
    false,
    'SkipToContentLink must not suppress focus outline'
  );
});

test('all route <main> landmarks across app/ and components/ use MainLandmark', () => {
  const files = [...walkFiles(path.join(root, 'app')), ...walkFiles(path.join(root, 'components'))];
  const rawMainFiles: string[] = [];

  for (const file of files) {
    const rel = path.relative(root, file);
    if (rel === 'components/cikartma/MainLandmark.tsx') continue;
    const content = fs.readFileSync(file, 'utf8');
    if (/<main[\s>]/.test(content)) {
      rawMainFiles.push(rel);
    }
  }

  assert.deepEqual(
    rawMainFiles,
    [],
    `Found raw <main> elements outside MainLandmark.tsx: ${rawMainFiles.join(', ')}`
  );
});
