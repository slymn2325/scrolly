import assert from 'node:assert/strict';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  hasFactLocaleSummary,
  hasFullFactDetail,
  projectFactCardFull,
  projectFactCardSummary,
  type FactCard,
} from '../types/fact.ts';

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

const SAMPLE_FACT: FactCard = {
  id: 'fact-space-sample',
  slug: 'neutron-star-density',
  category: 'space',
  accentColor: '#3B82F6',
  iconName: 'Sparkles',
  sourceName: 'NASA',
  sourceUrl: 'https://nasa.gov',
  tr: {
    slug: 'notron-yildizi-yogunlugu',
    title: 'Bir çay kaşığı nötron yıldızı milyarlarca ton gelir',
    teaserTitle: 'Nötron yıldızı yoğunluğu',
    factText: 'Nötron yıldızları evrendeki en yoğun gök cisimlerindendir.',
    deepDiveDetail: 'Süpernova patlaması sonrası çöken çekirdek atomları sıkıştırır.',
    sourceHint: 'NASA',
    sourceName: 'NASA',
    sourceUrl: 'https://nasa.gov',
    tag: 'Astrofizik',
    quiz: {
      question: 'Nötron yıldızı nasıl oluşur?',
      options: ['Süpernova sonrası', 'Asteroit çarpışması', 'Kuyrukluyıldız erimesi'],
      correctIndex: 0,
      explanation: 'Dev yıldızların çekirdeği çöker.',
    },
    guessChallenge: {
      type: 'slider',
      prompt: 'Tipik yarıçap kaç km?',
      min: 1,
      max: 100,
      step: 1,
      unit: 'km',
      correctValue: 10,
    },
  },
  en: {
    slug: 'neutron-star-density',
    title: 'A teaspoon of neutron star weighs billions of tons',
    teaserTitle: 'Neutron star density',
    factText: 'Neutron stars are among the densest objects in the universe.',
    deepDiveDetail: 'After a supernova, core collapse crushes matter to nuclear density.',
    sourceHint: 'NASA',
    sourceName: 'NASA',
    sourceUrl: 'https://nasa.gov',
    tag: 'Astrophysics',
    quiz: {
      question: 'How does a neutron star form?',
      options: ['After a supernova', 'Asteroid collision', 'Comet melting'],
      correctIndex: 0,
      explanation: 'Massive stellar cores collapse.',
    },
    guessChallenge: {
      type: 'slider',
      prompt: 'Typical radius in km?',
      min: 1,
      max: 100,
      step: 1,
      unit: 'km',
      correctValue: 10,
    },
  },
};

test('projectFactCardSummary keeps only active-locale feed fields and omits detail, quiz, and inactive locale', () => {
  const trSummary = projectFactCardSummary(SAMPLE_FACT, 'tr');
  assert.equal(trSummary.id, SAMPLE_FACT.id);
  assert.equal(trSummary.slug, 'neutron-star-density');
  assert.ok(trSummary.tr);
  assert.equal(trSummary.en, undefined);
  assert.equal(trSummary.tr.title, SAMPLE_FACT.tr.title);
  assert.equal(trSummary.tr.factText, SAMPLE_FACT.tr.factText);
  assert.equal(trSummary.tr.guessChallenge?.correctValue, 10);
  assert.equal('deepDiveDetail' in trSummary.tr, false);
  assert.equal('quiz' in trSummary.tr, false);
  assert.equal(hasFactLocaleSummary(trSummary, 'tr'), true);
  assert.equal(hasFactLocaleSummary(trSummary, 'en'), false);
  assert.equal(hasFullFactDetail(trSummary, 'tr'), false);

  const enSummary = projectFactCardSummary(SAMPLE_FACT, 'en');
  assert.ok(enSummary.en);
  assert.equal(enSummary.tr, undefined);
  assert.equal('deepDiveDetail' in enSummary.en, false);
  assert.equal('quiz' in enSummary.en, false);
  assert.equal(hasFactLocaleSummary(enSummary, 'en'), true);
  assert.equal(hasFactLocaleSummary(enSummary, 'tr'), false);

  const enFull = projectFactCardFull(SAMPLE_FACT, 'en');
  assert.ok(enFull.en);
  assert.equal(enFull.tr, undefined);
  assert.equal(enFull.en.deepDiveDetail, SAMPLE_FACT.en.deepDiveDetail);
  assert.equal(enFull.en.quiz?.question, SAMPLE_FACT.en.quiz.question);
  assert.equal(hasFullFactDetail(enFull, 'en'), true);
});

test('GET /api/facts defaults to limit=30, fields=summary, includeVocabulary=0, lang=tr, and CDN Cache-Control', async () => {
  const { GET } = await import('../app/api/facts/route.ts');

  const res = await GET(new Request('http://localhost/api/facts'));
  assert.equal(res.status, 200);
  assert.equal(
    res.headers.get('cache-control'),
    'public, s-maxage=30, stale-while-revalidate=120'
  );

  const json = (await res.json()) as {
    facts: Array<Record<string, unknown>>;
    vocabulary?: unknown;
    limit: number;
    offset: number;
    total: number;
  };
  assert.equal(json.limit, 30);
  assert.equal(json.offset, 0);
  assert.ok(json.facts.length > 0 && json.facts.length <= 30);
  assert.equal('vocabulary' in json, false);

  const first = json.facts[0] as { tr?: Record<string, unknown>; en?: Record<string, unknown> };
  assert.ok(first.tr, 'expected tr summary on default lang=tr');
  assert.equal(first.en, undefined, 'expected inactive en locale omitted on default lang=tr');
  assert.equal('deepDiveDetail' in first.tr, false);
  assert.equal('quiz' in first.tr, false);
});

test('GET /api/facts supports category summary filtering without vocabulary, ids full hydration, and includeVocabulary=1', async () => {
  const { GET } = await import('../app/api/facts/route.ts');

  const spaceRes = await GET(
    new Request('http://localhost/api/facts?offset=0&limit=60&category=space&lang=en')
  );
  assert.equal(spaceRes.status, 200);
  const spaceJson = (await spaceRes.json()) as {
    facts: Array<{ id: string; category: string; tr?: Record<string, unknown>; en?: Record<string, unknown> }>;
    vocabulary?: unknown;
  };
  assert.equal('vocabulary' in spaceJson, false);
  assert.ok(spaceJson.facts.length > 0);
  for (const fact of spaceJson.facts) {
    assert.equal(fact.category, 'space');
    assert.ok(fact.en);
    assert.equal(fact.tr, undefined);
    assert.equal('deepDiveDetail' in fact.en, false);
    assert.equal('quiz' in fact.en, false);
  }

  const targetIds = spaceJson.facts.slice(0, 2).map((f) => f.id);
  const hydrateRes = await GET(
    new Request(`http://localhost/api/facts?ids=${targetIds.join(',')}&fields=full&lang=all`)
  );
  assert.equal(hydrateRes.status, 200);
  const hydrateJson = (await hydrateRes.json()) as {
    facts: FactCard[];
    vocabulary?: unknown;
    hasMore: boolean;
  };
  assert.equal('vocabulary' in hydrateJson, false);
  assert.equal(hydrateJson.hasMore, false);
  assert.deepEqual(
    hydrateJson.facts.map((f) => f.id),
    targetIds
  );
  for (const fact of hydrateJson.facts) {
    assert.equal(hasFullFactDetail(fact, 'all'), true);
  }

  const vocabRes = await GET(
    new Request('http://localhost/api/facts?limit=5&includeVocabulary=1')
  );
  assert.equal(vocabRes.status, 200);
  const vocabJson = (await vocabRes.json()) as {
    facts: unknown[];
    vocabulary?: unknown[];
  };
  assert.equal(vocabJson.facts.length, 5);
  assert.ok(Array.isArray(vocabJson.vocabulary));
});
