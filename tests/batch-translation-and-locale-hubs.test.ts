import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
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

const SAMPLE_FACT: FactCard = {
  id: 'nature-whale-1',
  slug: 'blue-whale-heartbeat',
  category: 'nature',
  accentColor: '#10B981',
  iconName: 'Heart',
  sourceName: 'PNAS',
  sourceUrl: 'https://www.pnas.org/doi/10.1073/pnas.1914273116',
  tr: {
    slug: 'mavi-balina-kalp-atisi',
    title: 'Mavi Balinanın Kalbi Dakikada 8 Kez Atar',
    factText: 'Derin dalış sırasında mavi balinanın kalp atışı dakikada 8 atıma kadar düşer.',
    deepDiveDetail: 'Yavaşlayan nabız derin sularda oksijen tasarrufu sağlar.',
    sourceHint: 'PNAS',
    sourceName: 'PNAS',
    sourceUrl: 'https://www.pnas.org/doi/10.1073/pnas.1914273116',
    tag: 'Deniz Biyolojisi',
    quiz: {
      question: 'Derin dalışta balinanın nabzı ne olur?',
      options: ['Yavaşlar', 'Hızlanır', 'Durur'],
      correctIndex: 0,
      explanation: 'Düşük nabız oksijen kullanımını azaltır.',
    },
    guessChallenge: {
      type: 'slider',
      prompt: 'Derin dalışta dakikadaki kalp atışı kaçtır?',
      min: 1,
      max: 60,
      step: 1,
      unit: 'atım',
      correctValue: 8,
    },
  },
  en: {
    slug: 'blue-whale-heartbeat',
    title: 'A Blue Whale Heart Beats 8 Times a Minute',
    factText: 'During deep dives, a blue whale slows its heart rate to 8 beats per minute.',
    deepDiveDetail: 'Slowing the heart conserves oxygen across long underwater dives.',
    sourceHint: 'PNAS',
    sourceName: 'PNAS',
    sourceUrl: 'https://www.pnas.org/doi/10.1073/pnas.1914273116',
    tag: 'Marine Biology',
    quiz: {
      question: 'What happens to a blue whale heart rate on deep dives?',
      options: ['It slows down', 'It triples', 'It stops permanently'],
      correctIndex: 0,
      explanation: 'Lower heart rates conserve blood oxygen.',
    },
    guessChallenge: {
      type: 'slider',
      prompt: 'How many beats per minute during a deep dive?',
      min: 1,
      max: 60,
      step: 1,
      unit: 'beats',
      correctValue: 8,
    },
  },
};

test('QA validation gate accepts valid translations and rejects schema/index/value/url drift', async () => {
  const { sanitizeTranslatedFactPayload, validateTranslatedFactPayload } = await import(
    pathToFileURL(path.join(root, 'lib/factTranslationPipeline.mjs')).href
  );

  const validRaw = {
    title: 'El corazón de la ballena azul late 8 veces por minuto',
    teaserTitle: '8 latidos por minuto',
    factText: 'Durante las inmersiones profundas, la ballena azul reduce su pulso a 8 latidos por minuto.',
    deepDiveDetail: 'Ralentizar el corazón ahorra oxígeno durante largas inmersiones.',
    tag: 'Biología marina',
    sourceName: 'PNAS',
    sourceHint: 'PNAS',
    quiz: {
      question: '¿Qué ocurre con el pulso de la ballena azul en inmersiones profundas?',
      options: ['Se ralentiza', 'Se triplica', 'Se detiene permanentemente'],
      correctIndex: 0,
      explanation: 'Un pulso más lento ahorra oxígeno en la sangre.',
    },
    guessChallenge: {
      prompt: '¿Cuántos latidos por minuto durante una inmersión profunda?',
      unit: 'latidos',
    },
  };

  const sanitized = sanitizeTranslatedFactPayload(validRaw, SAMPLE_FACT, 'blue-whale-heartbeat');
  assert.ok(sanitized);
  const pass = validateTranslatedFactPayload(sanitized, SAMPLE_FACT, validRaw);
  assert.equal(pass.valid, true, pass.errors.join('; '));

  // Missing required field
  const missingTitle = { ...sanitized, title: '   ' };
  const failMissing = validateTranslatedFactPayload(missingTitle, SAMPLE_FACT);
  assert.equal(failMissing.valid, false);
  assert.ok(failMissing.errors.some((e: string) => e.includes('title')));

  // Altered quiz.correctIndex
  const badQuizIdx = { ...sanitized, quiz: { ...sanitized.quiz, correctIndex: 2 } };
  const failQuizIdx = validateTranslatedFactPayload(badQuizIdx, SAMPLE_FACT);
  assert.equal(failQuizIdx.valid, false);
  assert.ok(failQuizIdx.errors.some((e: string) => e.includes('quiz.correctIndex')));

  // Altered guessChallenge.correctValue
  const badCorrectVal = {
    ...sanitized,
    guessChallenge: { ...sanitized.guessChallenge, correctValue: 12 },
  };
  const failCorrectVal = validateTranslatedFactPayload(badCorrectVal, SAMPLE_FACT);
  assert.equal(failCorrectVal.valid, false);
  assert.ok(failCorrectVal.errors.some((e: string) => e.includes('guessChallenge.correctValue')));

  // Dropped sourceUrl
  const droppedUrl = { ...sanitized, sourceUrl: '' };
  const failUrl = validateTranslatedFactPayload(droppedUrl, SAMPLE_FACT);
  assert.equal(failUrl.valid, false);
  assert.ok(failUrl.errors.some((e: string) => e.includes('sourceUrl')));

  // Arabic-Indic digit parity (٨ === 8)
  const arabicSanitized = {
    ...sanitized,
    title: 'ينبض قلب الحوت الأزرق ٨ مرات في الدقيقة',
    factText: 'أثناء الغوص العميق يبطئ الحوت الأزرق نبضه إلى ٨ نبضات في الدقيقة.',
  };
  const passArabic = validateTranslatedFactPayload(arabicSanitized, SAMPLE_FACT);
  assert.equal(passArabic.valid, true, passArabic.errors.join('; '));
});

test('countWords and buildDirectAnswerSummary handle CJK character length and localized metric fallbacks', async () => {
  const { buildDirectAnswerSummary, countWords } = await import(
    pathToFileURL(path.join(root, 'lib/factMultilingual.ts')).href
  );

  // CJK character counting without spaces
  const jaText = 'シロナガスクジラの心臓は深海への潜水中に1分間あたりわずか8回まで拍動を落とします。';
  assert.equal(countWords(jaText, 'ja'), Array.from(jaText).length);
  assert.ok(countWords(jaText, 'ja') > 30);

  const zhText = '蓝鲸在深海潜水时心跳会大幅减缓至每分钟仅八次，从而最大限度地节省血液中的氧气。';
  assert.equal(countWords(zhText, 'zh'), Array.from(zhText).length);

  // Localized metric fallback for Spanish, German, Arabic, Japanese, Chinese
  const shortEs = {
    ...SAMPLE_FACT.en,
    factText: 'La ballena azul reduce su pulso al sumergirse.',
    deepDiveDetail: '',
    quiz: { ...SAMPLE_FACT.en.quiz, explanation: '' },
    guessChallenge: { ...SAMPLE_FACT.en.guessChallenge!, unit: 'latidos' },
  };
  const esSummary = buildDirectAnswerSummary(shortEs, 'es');
  assert.match(esSummary, /Medición clave verificada: 8 latidos\./);

  const shortAr = {
    ...SAMPLE_FACT.en,
    factText: 'يبطئ الحوت الأزرق نبض قلبه أثناء الغوص العميق.',
    deepDiveDetail: '',
    quiz: { ...SAMPLE_FACT.en.quiz, explanation: '' },
    guessChallenge: { ...SAMPLE_FACT.en.guessChallenge!, unit: 'نبضة' },
  };
  const arSummary = buildDirectAnswerSummary(shortAr, 'ar');
  assert.match(arSummary, /القياس الرئيسي الموثّق: 8 نبضة\./);

  const shortJa = {
    ...SAMPLE_FACT.en,
    factText: 'シロナガスクジラは深海潜水時に心拍数を大幅に落とします。',
    deepDiveDetail: '',
    quiz: { ...SAMPLE_FACT.en.quiz, explanation: '' },
    guessChallenge: { ...SAMPLE_FACT.en.guessChallenge!, unit: '回' },
  };
  const jaSummary = buildDirectAnswerSummary(shortJa, 'ja');
  assert.match(jaSummary, /確認済みの主要な測定値：8 回。/);
});

test('locale overlay merger attaches per-language overlays and updates indexable language counts', async () => {
  const { mergeFactWithLocaleOverlays } = await import(
    pathToFileURL(path.join(root, 'utils/factsServerData.ts')).href
  );
  const { getIndexableFactLanguages, getTranslatedFactCountByLang } = await import(
    pathToFileURL(path.join(root, 'lib/factMultilingual.ts')).href
  );

  const overlays = {
    es: {
      'blue-whale-heartbeat': {
        slug: 'blue-whale-heartbeat',
        title: 'El corazón de la ballena azul late 8 veces por minuto',
        factText: 'Durante las inmersiones profundas, la ballena azul reduce su pulso a 8 latidos por minuto.',
        deepDiveDetail: 'Ralentizar el corazón ahorra oxígeno.',
        sourceHint: 'PNAS',
      },
    },
  };

  const merged = mergeFactWithLocaleOverlays(SAMPLE_FACT, overlays);
  assert.equal(
    merged.translations?.es?.title,
    'El corazón de la ballena azul late 8 veces por minuto'
  );

  const activeLangs = getIndexableFactLanguages([merged]);
  assert.deepEqual(activeLangs, ['tr', 'en', 'es']);

  const counts = getTranslatedFactCountByLang([merged]);
  assert.equal(counts.tr, 1);
  assert.equal(counts.en, 1);
  assert.equal(counts.es, 1);
  assert.equal(counts.de, 0);
});

test('buildHomeMetadata and buildFeedRouteMetadata support all 12 enabled languages', async () => {
  const { buildFeedRouteMetadata, buildHomeMetadata } = await import(
    pathToFileURL(path.join(root, 'lib/homeMetadata.ts')).href
  );
  const { ENABLED_LANG_CODES } = await import(
    pathToFileURL(path.join(root, 'lib/languages.ts')).href
  );

  for (const lang of ENABLED_LANG_CODES) {
    const meta = buildHomeMetadata(lang, ['tr', 'en', 'es']);
    assert.ok(typeof meta.title === 'string' && meta.title.length > 0);
    assert.ok(typeof meta.description === 'string' && meta.description.length > 0);
    const expectedCanonical = lang === 'tr' ? 'https://scrolly.live' : `https://scrolly.live/${lang}`;
    assert.equal(meta.alternates?.canonical, expectedCanonical);
    assert.equal((meta.alternates?.languages as Record<string, string>)?.es, 'https://scrolly.live/es');
    assert.equal((meta.alternates?.languages as Record<string, string>)?.de, undefined);
  }

  const arCatMeta = buildFeedRouteMetadata('ar', { category: 'space' }, ['tr', 'en', 'ar']);
  assert.equal(arCatMeta.alternates?.canonical, 'https://scrolly.live/ar/category/space');
  assert.deepEqual(arCatMeta.robots, { index: false, follow: true });
});

test('app/page.tsx and app/en/page.tsx emit reciprocal hreflang alternates matching /[lang] and sitemap.xml', async () => {
  const { buildFeedRouteMetadata, buildHomeHreflangMap } = await import(
    pathToFileURL(path.join(root, 'lib/homeMetadata.ts')).href
  );

  const trPageSource = fs.readFileSync(path.join(root, 'app/page.tsx'), 'utf8');
  const enPageSource = fs.readFileSync(path.join(root, 'app/en/page.tsx'), 'utf8');

  for (const [label, source, expectedLang] of [
    ['app/page.tsx', trPageSource, 'tr'],
    ['app/en/page.tsx', enPageSource, 'en'],
  ] as const) {
    assert.match(
      source,
      /getActiveFactLanguagesServer/,
      `${label} must load active languages via getActiveFactLanguagesServer`
    );
    assert.match(
      source,
      new RegExp(`buildFeedRouteMetadata\\('${expectedLang}',\\s*query,\\s*activeLangs\\)`),
      `${label} must pass activeLangs into buildFeedRouteMetadata`
    );
  }

  const activeLangs = ['tr', 'en', 'es', 'de', 'pt', 'ja', 'ko', 'ar', 'ru', 'zh'] as const;
  const expectedMap = buildHomeHreflangMap([...activeLangs]);

  const trMeta = buildFeedRouteMetadata('tr', {}, [...activeLangs]);
  const enMeta = buildFeedRouteMetadata('en', {}, [...activeLangs]);
  const esMeta = buildFeedRouteMetadata('es', {}, [...activeLangs]);

  assert.deepEqual(trMeta.alternates?.languages, expectedMap);
  assert.deepEqual(enMeta.alternates?.languages, expectedMap);
  assert.deepEqual(esMeta.alternates?.languages, expectedMap);
  assert.equal((trMeta.alternates?.languages as Record<string, string>)['x-default'], 'https://scrolly.live');

  // Resilient fallback when activeLangs is empty or undefined
  const emptyFallback = buildFeedRouteMetadata('tr', {}, []);
  const undefinedFallback = buildFeedRouteMetadata('en', {}, undefined);
  for (const meta of [emptyFallback, undefinedFallback]) {
    const langs = meta.alternates?.languages as Record<string, string>;
    assert.equal(langs.tr, 'https://scrolly.live');
    assert.equal(langs.en, 'https://scrolly.live/en');
    assert.equal(langs['x-default'], 'https://scrolly.live');
  }
});

test('scripts/translate-facts.mjs passes syntax check and --dry-run matching static corpus count', async () => {
  const { getAllFacts } = await import(
    pathToFileURL(path.join(root, 'utils/factsServerData.ts')).href
  );
  const expectedCount = getAllFacts().length;
  const out = execFileSync(
    process.execPath,
    [path.join(root, 'scripts/translate-facts.mjs'), '--langs=es,de,fr,pt', '--dry-run'],
    { cwd: root, encoding: 'utf8' }
  );
  assert.match(out, new RegExp(`Loaded ${expectedCount} canonical facts`));
  assert.match(out, /Target languages: es, de, fr, pt/);
  assert.match(out, new RegExp(`\\[es\\] pending=${expectedCount}`));
  assert.match(out, new RegExp(`\\[de\\] pending=${expectedCount}`));
  assert.match(out, new RegExp(`\\[fr\\] pending=${expectedCount}`));
  assert.match(out, new RegExp(`\\[pt\\] pending=${expectedCount}`));
});
