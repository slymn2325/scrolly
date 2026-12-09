import assert from 'node:assert/strict';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { FactCard, LocalizedContent } from '../types/fact.ts';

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

const sitemapEntriesMod = await import(
  pathToFileURL(path.resolve(root, 'lib/sitemapEntries.ts')).href
);
const sitemapXmlMod = await import(
  pathToFileURL(path.resolve(root, 'lib/sitemapXml.ts')).href
);
const collectionsMod = await import(
  pathToFileURL(path.resolve(root, 'lib/collections.ts')).href
);

const {
  SITEMAP_STATIC_UPDATED,
  buildCollectionSitemapEntries,
  buildLearnSitemapEntries,
  buildTurkishKelimeSitemapEntries,
  buildCategorySitemapEntries,
  buildTurkishCategorySitemapEntries,
  buildFactSitemapEntries,
  buildTurkishKartSitemapEntries,
  toNextSitemapEntries,
} = sitemapEntriesMod;
const { buildSitemapXmlResponse } = sitemapXmlMod;
const { THEMATIC_COLLECTIONS } = collectionsMod;

function makeFact(options: {
  id: string;
  slug: string;
  category?: FactCard['category'];
  includeTr?: boolean;
  includeEn?: boolean;
  includeDe?: boolean;
}): FactCard {
  const {
    id,
    slug,
    category = 'space',
    includeTr = true,
    includeEn = true,
    includeDe = false,
  } = options;

  const localized = (title: string, factText: string): LocalizedContent => ({
    slug,
    title,
    factText,
    deepDiveDetail: 'Detailed context.',
    sourceHint: 'NASA',
    sourceName: 'NASA',
    tag: 'Space',
    quiz: {
      question: 'Question?',
      options: ['A', 'B', 'C'],
      correctIndex: 0,
      explanation: 'Explanation.',
    },
  });

  return {
    id,
    slug,
    category,
    accentColor: '#4F46E5',
    iconName: 'Orbit',
    sourceName: 'NASA',
    sourceUrl: 'https://example.com/source',
    tr: includeTr
      ? localized(`TR ${slug}`, `Turkish fact body for ${slug}.`)
      : localized('', ''),
    en: includeEn
      ? localized(`EN ${slug}`, `English fact body for ${slug}.`)
      : localized('', ''),
    ...(includeDe
      ? {
          translations: {
            de: {
              title: `DE ${slug}`,
              factText: `German fact body for ${slug}.`,
            },
          },
        }
      : {}),
  };
}

test('buildCollectionSitemapEntries emits canonical tr, en, and x-default alternates', () => {
  const entries = buildCollectionSitemapEntries();
  assert.equal(entries.length, THEMATIC_COLLECTIONS.length);

  for (let i = 0; i < THEMATIC_COLLECTIONS.length; i += 1) {
    const collection = THEMATIC_COLLECTIONS[i];
    const entry = entries[i];
    const expectedUrl = `https://scrolly.live/collections/${collection.slug}`;

    assert.equal(entry.url, expectedUrl);
    assert.deepEqual(entry.lastModified, new Date(collection.updatedAt));
    assert.equal(entry.changeFrequency, 'weekly');
    assert.equal(entry.priority, 0.8);
    assert.deepEqual(entry.alternates, {
      tr: `${expectedUrl}?lang=tr`,
      en: `${expectedUrl}?lang=en`,
      'x-default': expectedUrl,
    });
  }

  const nextEntries = toNextSitemapEntries(entries);
  assert.deepEqual(nextEntries[0]?.alternates, {
    languages: entries[0]?.alternates,
  });
});

test('buildLearnSitemapEntries filters tr-en, applies showcase priority, and buildTurkishKelimeSitemapEntries emits /kelime/ routes', () => {
  const entries = buildLearnSitemapEntries([
    {
      pair: 'tr-en',
      wordSlug: 'serendipity',
      nativeLang: 'tr',
      isShowcase: true,
    },
    {
      pair: 'tr-es',
      wordSlug: 'sobremesa',
      nativeLang: 'tr',
      isShowcase: true,
    },
    {
      pair: 'en-de',
      wordSlug: 'fern weh',
      nativeLang: 'en',
      isShowcase: false,
    },
  ]);

  assert.deepEqual(entries, [
    {
      url: 'https://scrolly.live/learn/tr-es/sobremesa',
      lastModified: SITEMAP_STATIC_UPDATED,
      changeFrequency: 'weekly',
      priority: 0.8,
      alternates: {
        tr: 'https://scrolly.live/learn/tr-es/sobremesa',
        'x-default': 'https://scrolly.live/learn/tr-es/sobremesa',
      },
    },
    {
      url: 'https://scrolly.live/learn/en-de/fern%20weh',
      lastModified: SITEMAP_STATIC_UPDATED,
      changeFrequency: 'weekly',
      priority: 0.6,
      alternates: {
        en: 'https://scrolly.live/learn/en-de/fern%20weh',
        'x-default': 'https://scrolly.live/learn/en-de/fern%20weh',
      },
    },
  ]);

  const kelimeEntries = buildTurkishKelimeSitemapEntries([{ slug: 'serendipity' }]);
  assert.deepEqual(kelimeEntries, [
    {
      url: 'https://scrolly.live/kelime/serendipity',
      lastModified: SITEMAP_STATIC_UPDATED,
      changeFrequency: 'weekly',
      priority: 0.75,
      alternates: {
        tr: 'https://scrolly.live/kelime/serendipity',
        'x-default': 'https://scrolly.live/kelime/serendipity',
      },
    },
  ]);
});

test('buildCategorySitemapEntries and buildTurkishCategorySitemapEntries deduplicate slugs, paginate, and emit localized Turkish /kategori/ routes', async () => {
  const validDate = new Date('2026-10-15T00:00:00.000Z');
  const paginatedSpaceEntries = [
    ...Array.from({ length: 13 }, (_, index) => ({
      fact: makeFact({
        id: `space-${index}`,
        slug: `space-fact-${index}`,
        category: 'space',
      }),
      updatedAt: validDate,
    })),
    // Duplicate slug should not create a 3rd page or inflate count
    {
      fact: makeFact({
        id: 'space-dup',
        slug: 'space-fact-0',
        category: 'space',
      }),
      updatedAt: new Date('2026-12-01T00:00:00.000Z'),
    },
  ];

  const entries = buildCategorySitemapEntries(paginatedSpaceEntries);
  assert.equal(entries.length, 2); // 2 pages x en (tr is emitted via /kategori/ hubs)

  const page1En = entries.find((e: { url: string }) => e.url === 'https://scrolly.live/en/category/space');
  const page2En = entries.find((e: { url: string }) => e.url === 'https://scrolly.live/en/category/space?page=2');

  assert.ok(page1En && page2En);
  assert.equal(page1En.priority, 0.8);
  assert.equal(page2En.priority, 0.6);
  assert.deepEqual(page1En.lastModified, validDate);
  assert.deepEqual(page2En.alternates, {
    tr: 'https://scrolly.live/kategori/uzay',
    en: 'https://scrolly.live/en/category/space?page=2',
    'x-default': 'https://scrolly.live/kategori/uzay',
  });

  const trHubs = buildTurkishCategorySitemapEntries(paginatedSpaceEntries, validDate);
  const uzayHub = trHubs.find((e: { url: string }) => e.url === 'https://scrolly.live/kategori/uzay');
  assert.ok(uzayHub);
  assert.equal(uzayHub.priority, 0.8);
  assert.deepEqual(uzayHub.lastModified, validDate);
  assert.deepEqual(uzayHub.alternates, {
    tr: 'https://scrolly.live/kategori/uzay',
    en: 'https://scrolly.live/en/category/space',
    'x-default': 'https://scrolly.live/kategori/uzay',
  });

  // Fallback timestamp + omitted alternates when only 1 non-TR language has content
  const singleLangCategory = buildCategorySitemapEntries([
    {
      fact: makeFact({
        id: 'nature-only-en',
        slug: 'nature-en-only',
        category: 'nature',
        includeTr: false,
        includeEn: true,
      }),
      updatedAt: new Date('invalid'),
    },
  ]);

  assert.equal(singleLangCategory.length, 1);
  assert.equal(singleLangCategory[0].url, 'https://scrolly.live/en/category/nature');
  assert.deepEqual(singleLangCategory[0].lastModified, new Date('2026-01-01T00:00:00.000Z'));
  assert.equal('alternates' in singleLangCategory[0], false);

  const xml = await buildSitemapXmlResponse(singleLangCategory).text();
  assert.equal(xml.includes('xmlns:xhtml'), false);
});

test('buildFactSitemapEntries and buildTurkishKartSitemapEntries handle kart slugs, deduplication, priorities, and thin-guarded alternates', async () => {
  const earlier = new Date('2026-08-01T00:00:00.000Z');
  const later = new Date('2026-09-01T00:00:00.000Z');

  const sharedFact = makeFact({
    id: 'fact-1',
    slug: 'shared-fact-slug',
    includeTr: true,
    includeEn: true,
    includeDe: true,
  });
  const trOnlyFact = makeFact({
    id: 'fact-tr-only',
    slug: 'turkish-only-fact',
    includeTr: true,
    includeEn: false,
  });

  const trFactEntries = [
    {
      fact: sharedFact,
      primarySlug: 'shared-fact-slug',
      kartSlug: 'ortak-kart-slug',
      updatedAt: earlier,
    },
    {
      fact: trOnlyFact,
      primarySlug: 'turkish-only-fact',
      kartSlug: 'sadece-turkce-kart',
      updatedAt: later,
    },
  ];

  const factInputs = [
    { fact: sharedFact, updatedAt: earlier },
    // Duplicate slug should be deduplicated and keep the first entry
    {
      fact: makeFact({
        id: 'fact-1-dup',
        slug: 'shared-fact-slug',
        includeTr: true,
        includeEn: true,
        includeDe: true,
      }),
      updatedAt: later,
    },
    // Redirect-source slug must be skipped
    {
      fact: makeFact({
        id: 'fact-redirect',
        slug: 'octopuses-have-3-hearts-and-blue-blood',
        includeTr: true,
        includeEn: true,
      }),
      updatedAt: later,
    },
    // Single-language fact must omit alternates in buildFactSitemapEntries
    { fact: trOnlyFact, updatedAt: later },
  ];

  const entries = buildFactSitemapEntries(factInputs, { trFactEntries });
  assert.equal(entries.length, 4);

  const trEntry = entries.find((e: { url: string }) => e.url === 'https://scrolly.live/kart/ortak-kart-slug');
  const enEntry = entries.find((e: { url: string }) => e.url === 'https://scrolly.live/en/fact/shared-fact-slug');
  const deEntry = entries.find((e: { url: string }) => e.url === 'https://scrolly.live/de/fact/shared-fact-slug');
  const trOnlyEntry = entries.find((e: { url: string }) => e.url === 'https://scrolly.live/kart/sadece-turkce-kart');

  assert.ok(trEntry && enEntry && deEntry && trOnlyEntry);
  assert.equal(trEntry.priority, 0.8);
  assert.equal(enEntry.priority, 0.7);
  assert.equal(deEntry.priority, 0.6);
  assert.deepEqual(trEntry.lastModified, earlier);
  assert.deepEqual(trEntry.alternates, {
    tr: 'https://scrolly.live/kart/ortak-kart-slug',
    en: 'https://scrolly.live/en/fact/shared-fact-slug',
    de: 'https://scrolly.live/de/fact/shared-fact-slug',
    'x-default': 'https://scrolly.live/kart/ortak-kart-slug',
  });

  assert.equal('alternates' in trOnlyEntry, false);
  const xml = await buildSitemapXmlResponse([trOnlyEntry]).text();
  assert.equal(xml.includes('xmlns:xhtml'), false);

  // includeTurkish: false skips /kart/ entries (used by app/sitemap.ts)
  const nonTrEntries = buildFactSitemapEntries(factInputs, {
    trFactEntries,
    includeTurkish: false,
  });
  assert.equal(nonTrEntries.length, 2);
  assert.equal(nonTrEntries.some((e: { url: string }) => e.url.includes('/kart/')), false);

  // buildTurkishKartSitemapEntries emits /kart/ entries with fallback alternates
  const kartEntries = buildTurkishKartSitemapEntries(trFactEntries);
  assert.equal(kartEntries.length, 2);
  assert.deepEqual(kartEntries[1]?.alternates, {
    tr: 'https://scrolly.live/kart/sadece-turkce-kart',
    'x-default': 'https://scrolly.live/kart/sadece-turkce-kart',
  });
});

test('toNextSitemapEntries wraps alternates under languages and omits empty or absent alternates', () => {
  const mapped = toNextSitemapEntries([
    {
      url: 'https://scrolly.live/collections/space-mysteries',
      lastModified: SITEMAP_STATIC_UPDATED,
      changeFrequency: 'weekly',
      priority: 0.8,
      alternates: {
        tr: 'https://scrolly.live/collections/space-mysteries?lang=tr',
        en: 'https://scrolly.live/collections/space-mysteries?lang=en',
        'x-default': 'https://scrolly.live/collections/space-mysteries',
      },
    },
    {
      url: 'https://scrolly.live/kart/sadece-turkce-kart',
      lastModified: SITEMAP_STATIC_UPDATED,
      changeFrequency: 'weekly',
      priority: 0.8,
    },
    {
      url: 'https://scrolly.live/en/fact/empty-alternates',
      lastModified: SITEMAP_STATIC_UPDATED,
      changeFrequency: 'weekly',
      priority: 0.7,
      alternates: {},
    },
  ]);

  assert.deepEqual(mapped[0], {
    url: 'https://scrolly.live/collections/space-mysteries',
    lastModified: SITEMAP_STATIC_UPDATED,
    changeFrequency: 'weekly',
    priority: 0.8,
    alternates: {
      languages: {
        tr: 'https://scrolly.live/collections/space-mysteries?lang=tr',
        en: 'https://scrolly.live/collections/space-mysteries?lang=en',
        'x-default': 'https://scrolly.live/collections/space-mysteries',
      },
    },
  });

  assert.equal('alternates' in mapped[1], false);
  assert.equal('alternates' in mapped[2], false);
});
