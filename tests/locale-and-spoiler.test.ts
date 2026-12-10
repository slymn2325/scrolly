import assert from 'node:assert/strict';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { ENABLED_LANG_CODES } from '../lib/languages.ts';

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

register(
  `data:text/javascript;base64,${Buffer.from(loaderSource).toString('base64')}`,
  import.meta.url
);

const { buildCategoryHref, buildFactHref, maskFactAnswerSpoiler } =
  await import('../utils/factsData.ts');

test('buildFactHref preserves canonical paths for tr, en, and all 10 additional enabled locales', () => {
  const slug = 'the-moon-is-slowly-drifting-away-from-earth';
  assert.equal(buildFactHref(slug, 'tr'), `/kart/${slug}`);
  assert.equal(
    buildFactHref(slug, 'tr', 'ay-dunyadan-uzaklasiyor'),
    '/kart/ay-dunyadan-uzaklasiyor'
  );
  assert.equal(buildFactHref(slug, 'en'), `/en/fact/${slug}`);

  for (const code of ENABLED_LANG_CODES) {
    if (code === 'tr' || code === 'en') continue;
    assert.equal(buildFactHref(slug, code), `/${code}/fact/${slug}`);
  }

  assert.equal(buildFactHref(slug, undefined), `/kart/${slug}`);
  assert.equal(buildFactHref(slug, 'unknown-xx'), `/kart/${slug}`);
});

test('buildCategoryHref preserves canonical paths for tr, en, and all 10 additional enabled locales', () => {
  const slug = 'space';
  assert.equal(buildCategoryHref(slug, 'tr'), '/kategori/uzay');
  assert.equal(buildCategoryHref(slug, 'en'), `/en/category/${slug}`);

  for (const code of ENABLED_LANG_CODES) {
    if (code === 'tr' || code === 'en') continue;
    assert.equal(buildCategoryHref(slug, code), `/${code}/category/${slug}`);
  }

  assert.equal(buildCategoryHref(slug, undefined), '/kategori/uzay');
  assert.equal(buildCategoryHref(slug, 'invalid'), '/kategori/uzay');
});

test('maskFactAnswerSpoiler masks numeric guess answer until revealed', () => {
  const lead =
    "Due to tidal friction in Earth's oceans, the Moon drifts roughly 3.8 centimeters farther away from us every single year.";
  const challenge = {
    type: 'slider' as const,
    prompt: 'On average, how many centimeters does the Moon drift away from Earth each year?',
    min: 1,
    max: 15,
    step: 0.1,
    unit: 'cm',
    correctValue: 3.8,
  };

  const masked = maskFactAnswerSpoiler(lead, challenge, false, 'en');
  assert.equal(masked.includes('3.8'), false);
  assert.equal(masked.includes('[ ??? ]'), true);

  const revealed = maskFactAnswerSpoiler(lead, challenge, true, 'en');
  assert.equal(revealed, lead);
});
