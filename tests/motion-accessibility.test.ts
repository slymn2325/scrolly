import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { prefersReducedMotionNow } from '../utils/usePrefersReducedMotion.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function walkFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

test('prefersReducedMotionNow returns false on server without window', () => {
  assert.equal(prefersReducedMotionNow(), false);
});

test('DocScrollFrame wraps application tree in MotionConfig reducedMotion="user"', () => {
  const docScroll = fs.readFileSync(path.join(root, 'components/DocScrollFrame.tsx'), 'utf8');
  assert.match(docScroll, /import\s+\{\s*MotionConfig\s*\}\s+from\s+['"]framer-motion['"]/);
  assert.match(docScroll, /<MotionConfig\s+reducedMotion="user">/);
});

test('globals.css disables shimmer/skeleton media placeholder animations under reduced motion', () => {
  const css = fs.readFileSync(path.join(root, 'app/globals.css'), 'utf8');
  const reducedIdx = css.indexOf('@media (prefers-reduced-motion: reduce)');
  assert.ok(reducedIdx >= 0, 'missing @media (prefers-reduced-motion: reduce)');
  const reducedSection = css.slice(reducedIdx);
  assert.match(reducedSection, /\.cik-skeleton/);
  assert.match(reducedSection, /animation:\s*none\s*!important/);
});

test('no raw <video> elements exist outside AccessibleLoopVideo', () => {
  const dirs = ['components', 'app'].map((d) => path.join(root, d));
  const violations: string[] = [];
  for (const dir of dirs) {
    for (const file of walkFiles(dir)) {
      const rel = path.relative(root, file);
      if (rel === 'components/AccessibleLoopVideo.tsx') continue;
      const src = fs.readFileSync(file, 'utf8');
      if (/<video\b/.test(src)) {
        violations.push(rel);
      }
    }
  }
  assert.deepEqual(violations, [], `Found raw <video> elements in: ${violations.join(', ')}`);
});

test('no direct canvas-confetti calls exist outside utils/confetti.ts', () => {
  const dirs = ['components', 'app', 'utils', 'lib'].map((d) => path.join(root, d));
  const violations: string[] = [];
  for (const dir of dirs) {
    for (const file of walkFiles(dir)) {
      const rel = path.relative(root, file);
      if (rel === 'utils/confetti.ts') continue;
      const src = fs.readFileSync(file, 'utf8');
      if (/from\s+['"]canvas-confetti['"]/.test(src) || /\bconfetti\s*\(/.test(src)) {
        violations.push(rel);
      }
    }
  }
  assert.deepEqual(violations, [], `Found direct confetti calls in: ${violations.join(', ')}`);
});

test('FullBleedReelsCanvas checks pause state and exposes MediaMotionToggle', () => {
  const canvasSrc = fs.readFileSync(path.join(root, 'components/FullBleedReelsCanvas.tsx'), 'utf8');
  assert.match(canvasSrc, /MediaMotionToggle/);
  assert.match(canvasSrc, /drawStaticFrame\(\)/);
  assert.match(
    canvasSrc,
    /if\s*\(shouldAnimate\)\s*\{\s*rafRef\.current\s*=\s*requestAnimationFrame\(tick\);/
  );
});

test('MediaMotionToggle reuses IconButton with aria-pressed and type="button"', () => {
  const toggleSrc = fs.readFileSync(path.join(root, 'components/MediaMotionToggle.tsx'), 'utf8');
  assert.match(
    toggleSrc,
    /import\s+IconButton\s+from\s+['"]@\/components\/cikartma\/IconButton['"]/
  );
  assert.match(toggleSrc, /type="button"/);
  assert.match(toggleSrc, /aria-pressed=\{paused\}/);
  assert.match(toggleSrc, /pointer-events-auto/);
});
