import assert from 'node:assert/strict';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import type { FactCard } from '../types/fact.ts';
import type { VocabularyCard } from '../types/vocabulary.ts';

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

const INTERNATIONAL_LOCALES = [
  'es',
  'de',
  'fr',
  'it',
  'pt',
  'ja',
  'ko',
  'ar',
  'ru',
  'zh',
] as const;

const SAMPLE_FACT: FactCard = {
  id: 'fact-locale-test-1',
  slug: 'octopus-three-hearts',
  category: 'nature',
  accentColor: '#4F46E5',
  iconName: 'Heart',
  sourceName: 'Global Marine Archive',
  sourceUrl: 'https://example.com/global-source',
  tr: {
    slug: 'ahtapot-uc-kalp',
    title: 'TURKISH_TITLE_LEAK',
    factText: 'TURKISH_FACT_TEXT_LEAK',
    deepDiveDetail: 'TURKISH_DEEP_DIVE_LEAK',
    sourceHint: 'TURKISH_SOURCE_HINT_LEAK',
    sourceName: 'TURKISH_SOURCE_NAME_LEAK',
    sourceUrl: 'https://example.com/turkish-only-source',
    tag: 'TURKISH_TAG_LEAK',
    quiz: {
      question: 'TURKISH_QUIZ_QUESTION_LEAK',
      options: ['TR_OPT_1', 'TR_OPT_2', 'TR_OPT_3'],
      correctIndex: 0,
      explanation: 'TURKISH_QUIZ_EXPLANATION_LEAK',
    },
  },
  en: {
    slug: 'octopus-three-hearts',
    title: 'Octopuses Have Three Hearts',
    factText: 'Two branchial hearts pump blood to the gills while one pumps to the body.',
    deepDiveDetail: 'Copper-based hemocyanin makes octopus blood blue and efficient in cold water.',
    sourceHint: 'Marine Biology Journal',
    sourceName: 'Marine Biology Journal',
    sourceUrl: 'https://example.com/english-source',
    tag: 'Marine Biology',
    quiz: {
      question: 'How many hearts does an octopus have?',
      options: ['Three', 'Two', 'One'],
      correctIndex: 0,
      explanation: 'Two pump to the gills and one pumps to the rest of the body.',
    },
  },
  translations: {
    es: {
      title: 'Los pulpos tienen tres corazones',
      factText: 'Dos corazones bombean sangre a las branquias y uno al cuerpo.',
      deepDiveDetail: 'La hemocianina hace que la sangre del pulpo sea azul.',
      sourceName: 'Revista de Biología Marina',
      sourceUrl: 'https://example.com/spanish-source',
      tag: 'Biología Marina',
      quiz: {
        question: '¿Cuántos corazones tiene un pulpo?',
        options: ['Tres', 'Dos', 'Uno'],
        correctIndex: 0,
        explanation: 'Dos bombean a las branquias y uno al resto del cuerpo.',
      },
    },
  },
};

const SAMPLE_VOCAB: VocabularyCard = {
  id: 'vocab-test-1',
  category: 'vocabulary',
  word: 'resilient',
  phonetic: '/rɪˈzɪl.jənt/',
  partOfSpeech: 'sıfat',
  cefrLevel: 'B2',
  synonyms: ['adaptable', 'tough'],
  meaningTr: 'TURKISH_MEANING_LEAK',
  definitionEn: 'Able to recover quickly from difficulties.',
  exampleEn: 'Coastal ecosystems are remarkably resilient after storms.',
  exampleTr: 'TURKISH_EXAMPLE_LEAK',
  quizOptions: ['TURKISH_MEANING_LEAK', 'TURKISH_OPT_2', 'TURKISH_OPT_3'],
  correctIndex: 0,
};

test('resolveBaseFallbackLocale returns tr only for Turkish and en for all other 11 locales', async () => {
  const { resolveBaseFallbackLocale } = await import('@/lib/locale');
  const { ENABLED_LANG_CODES } = await import('@/lib/languages');

  assert.equal(resolveBaseFallbackLocale('tr'), 'tr');
  assert.equal(resolveBaseFallbackLocale('tr-TR'), 'tr');
  assert.equal(resolveBaseFallbackLocale(null), 'en');
  assert.equal(resolveBaseFallbackLocale(''), 'en');
  assert.equal(resolveBaseFallbackLocale('xx'), 'en');

  for (const code of ENABLED_LANG_CODES) {
    if (code === 'tr') {
      assert.equal(resolveBaseFallbackLocale(code), 'tr');
    } else {
      assert.equal(
        resolveBaseFallbackLocale(code),
        'en',
        `Expected ${code} to fall back to English`
      );
    }
  }
});

test('TimelineSlide, MythFactSlide, GuessBellCurve, RelatedFactChain, and StudioGateClient never leak Turkish for 10 international locales', async () => {
  const {
    resolveClientFactCopy,
    resolveMythSourceMeta,
    resolveRelatedFactPresentation,
    resolveStudioGateLanguage,
    resolveTimelineFallbackEvents,
  } = await import('@/lib/slideLocale');
  const { formatValueWithUnit } = await import('@/lib/formatUnit');

  for (const code of INTERNATIONAL_LOCALES) {
    // 1. TimelineSlide fallback events & title
    const timelineEvents = resolveTimelineFallbackEvents(SAMPLE_FACT, code);
    assert.equal(timelineEvents.length, 3);
    for (const ev of timelineEvents) {
      assert.ok(
        !ev.title.includes('TURKISH_'),
        `TimelineSlide leaked Turkish for ${code}: ${ev.title}`
      );
    }
    const clientCopy = resolveClientFactCopy(SAMPLE_FACT, code);
    assert.ok(!clientCopy.title.includes('TURKISH_'));
    if (code === 'es') {
      assert.equal(clientCopy.title, 'Los pulpos tienen tres corazones');
      assert.equal(timelineEvents[0].title, 'Los pulpos tienen tres corazones');
    } else {
      assert.equal(clientCopy.title, SAMPLE_FACT.en.title);
      assert.equal(timelineEvents[0].title, SAMPLE_FACT.en.title);
    }

    // 2. MythFactSlide sourceUrl and sourceName
    const mythMeta = resolveMythSourceMeta(SAMPLE_FACT, code);
    assert.ok(
      !mythMeta.sourceName.includes('TURKISH_'),
      `MythFactSlide leaked Turkish sourceName for ${code}`
    );
    assert.notEqual(mythMeta.sourceUrl, SAMPLE_FACT.tr.sourceUrl);
    if (code === 'es') {
      assert.equal(mythMeta.sourceName, 'Revista de Biología Marina');
      assert.equal(mythMeta.sourceUrl, 'https://example.com/spanish-source');
    } else {
      assert.equal(mythMeta.sourceName, SAMPLE_FACT.en.sourceName);
      assert.equal(mythMeta.sourceUrl, SAMPLE_FACT.en.sourceUrl);
    }

    // 3. GuessBellCurve unit formatting directly with EnabledLanguageCode
    assert.equal(formatValueWithUnit(2, 'segundos', code), '2 segundos');
    assert.equal(formatValueWithUnit(1, 'segundos', code), '1 segundo');

    // 4. RelatedFactChain titles and locale-aware paths
    const rel = resolveRelatedFactPresentation(SAMPLE_FACT, code, 'octopus-three-hearts');
    assert.ok(
      !rel.title.includes('TURKISH_'),
      `RelatedFactChain leaked Turkish title for ${code}`
    );
    assert.equal(rel.href, `/${code}/fact/octopus-three-hearts`);

    // 5. StudioGateClient maps all non-Turkish locales to 'en'
    assert.equal(resolveStudioGateLanguage({ cookieLang: code }), 'en');
    assert.equal(resolveStudioGateLanguage({ queryLang: code }), 'en');
    assert.equal(resolveStudioGateLanguage({ docLang: code }), 'en');
  }

  // Verify Turkish (/kart/) & English (/en/fact/) paths remain preserved
  const trRel = resolveRelatedFactPresentation(SAMPLE_FACT, 'tr', 'octopus-three-hearts');
  assert.equal(trRel.href, '/kart/turkish-title-leak');
  assert.equal(trRel.title, SAMPLE_FACT.tr.title);

  const enRel = resolveRelatedFactPresentation(SAMPLE_FACT, 'en', 'octopus-three-hearts');
  assert.equal(enRel.href, '/en/fact/octopus-three-hearts');
  assert.equal(enRel.title, SAMPLE_FACT.en.title);

  assert.equal(resolveStudioGateLanguage({ cookieLang: 'tr' }), 'tr');
  assert.equal(resolveStudioGateLanguage({}), 'en');
});

test('MemoryQuizCard localization supports all 12 enabled locales with English fallback and zero Turkish leaks', async () => {
  const { ENABLED_LANG_CODES } = await import('@/lib/languages');
  const { loadUiStrings } = await import('@/i18n/lazyLoader');
  const {
    buildVocabQuizEntry,
    factToEffectiveQuizEntry,
    QUIZ_CARD_COPY,
    resolveVocabPosLabel,
  } = await import('@/lib/quizLocalization');

  for (const code of ENABLED_LANG_CODES) {
    const uiStrings = await loadUiStrings(code);
    assert.ok(uiStrings.quizBadge.trim().length > 0, `Missing quizBadge for ${code}`);
    assert.ok(uiStrings.quizNextQ.trim().length > 0, `Missing quizNextQ for ${code}`);

    const copy = QUIZ_CARD_COPY[code];
    assert.ok(copy.scrollaDuel.trim().length > 0);
    assert.ok(copy.listen.trim().length > 0);
    assert.ok(copy.progressCounter(1, 5, 2).includes('1/5'));

    const posLabel = resolveVocabPosLabel('sıfat', code);
    assert.ok(posLabel.trim().length > 0);

    const factEntry = factToEffectiveQuizEntry(SAMPLE_FACT, code);
    const vocabEntry = buildVocabQuizEntry(SAMPLE_VOCAB, [SAMPLE_VOCAB], 0, 'seed', code);

    if (code === 'tr') {
      assert.equal(factEntry.active.title, SAMPLE_FACT.tr.title);
      assert.ok(vocabEntry.active.quiz.question.includes('kelimesi'));
    } else {
      assert.ok(
        !factEntry.active.title.includes('TURKISH_'),
        `MemoryQuizCard fact title leaked Turkish for ${code}`
      );
      assert.ok(
        !factEntry.active.quiz.question.includes('TURKISH_'),
        `MemoryQuizCard fact quiz question leaked Turkish for ${code}`
      );
      assert.ok(
        !vocabEntry.active.quiz.question.includes('TURKISH_'),
        `MemoryQuizCard vocab question leaked Turkish for ${code}`
      );
      assert.ok(
        !(vocabEntry.active.quiz.explanation ?? '').includes('TURKISH_'),
        `MemoryQuizCard vocab explanation leaked Turkish for ${code}`
      );
      assert.notEqual(posLabel, 'Sıfat', `POS label leaked Turkish for ${code}`);
      if (code === 'es') {
        assert.equal(factEntry.active.title, 'Los pulpos tienen tres corazones');
        assert.equal(factEntry.active.quiz.question, '¿Cuántos corazones tiene un pulpo?');
      }
    }
  }
});

test('Concept-pivoted starter vocabulary catalog validates all 12 languages and covers all 132 ordered pairs', async () => {
  const { ENABLED_LANG_CODES, getLanguageMeta } = await import('@/lib/languages');
  const { STARTER_VOCAB_CONCEPTS } = await import('@/data/starterVocabConcepts');
  const { getVocabularyFacts } = await import('@/data/vocabularyFacts');
  const {
    CURATED_LEARN_SHOWCASE_CARDS,
    getAllLearnPageEntries,
    getStaticLearnPageParams,
    resolveLearnPageEntry,
  } = await import('@/lib/learnPages');

  // 1. Validate canonical concept schema across all 12 languages
  assert.ok(STARTER_VOCAB_CONCEPTS.length >= 10, 'Expected at least 10 canonical starter concepts');
  const cefrLevels = new Set<string>();
  for (const concept of STARTER_VOCAB_CONCEPTS) {
    assert.ok(concept.cefrLevel === 'A1' || concept.cefrLevel === 'A2');
    cefrLevels.add(concept.cefrLevel);
    assert.ok(concept.partOfSpeech.trim().length > 0);
    assert.ok(concept.definitionEn.trim().length > 0);

    for (const code of ENABLED_LANG_CODES) {
      const entry = concept.locales[code];
      assert.ok(entry, `Missing locale ${code} in concept ${concept.conceptId}`);
      assert.ok(entry.word.trim().length > 0, `Empty word for ${concept.conceptId}/${code}`);
      assert.ok(entry.phonetic.trim().length > 0, `Empty phonetic for ${concept.conceptId}/${code}`);
      assert.ok(entry.example.trim().length > 0, `Empty example for ${concept.conceptId}/${code}`);

      const meta = getLanguageMeta(code);
      if (meta?.needsRomanization) {
        assert.ok(
          typeof entry.romanization === 'string' && entry.romanization.trim().length > 0,
          `Missing romanization for ${concept.conceptId}/${code}`
        );
      }
    }
  }
  assert.ok(cefrLevels.has('A1') && cefrLevels.has('A2'), 'Expected both A1 and A2 concepts');

  // 2. Validate all 132 ordered pairs resolve >= 10 bundled A1/A2 cards
  const allEntries = await getAllLearnPageEntries();
  const byPair = new Map<string, typeof allEntries>();
  for (const entry of allEntries) {
    const list = byPair.get(entry.pair) ?? [];
    list.push(entry);
    byPair.set(entry.pair, list);
  }

  let pairCount = 0;
  for (const nativeLang of ENABLED_LANG_CODES) {
    for (const targetLang of ENABLED_LANG_CODES) {
      if (nativeLang === targetLang) continue;
      pairCount += 1;
      const pair = `${nativeLang}-${targetLang}`;
      const pairEntries = byPair.get(pair) ?? [];
      const beginnerEntries = pairEntries.filter(
        (e) => e.card.cefrLevel === 'A1' || e.card.cefrLevel === 'A2'
      );
      assert.ok(
        beginnerEntries.length >= 10,
        `Pair ${pair} has only ${beginnerEntries.length} A1/A2 cards (expected >= 10)`
      );
    }
  }
  assert.equal(pairCount, 132);

  // 3. Verify existing showcase and tr-en cards remain intact
  for (const showcase of CURATED_LEARN_SHOWCASE_CARDS) {
    const { entry } = await resolveLearnPageEntry(showcase.pair, showcase.wordSlug);
    assert.ok(entry, `Missing showcase card ${showcase.pair}/${showcase.wordSlug}`);
    assert.equal(entry.isShowcase, true);
  }

  const trEnEntries = byPair.get('tr-en') ?? [];
  assert.ok(
    trEnEntries.length >= getVocabularyFacts().length,
    'Existing tr-en vocabulary cards should remain intact'
  );

  // 4. Verify newly projected international pairs resolve cleanly
  const esDe = await resolveLearnPageEntry('es-de', 'wasser');
  assert.ok(esDe.entry, 'Expected /learn/es-de/wasser to resolve');
  assert.equal(esDe.entry.card.word, 'Wasser');
  assert.equal(esDe.entry.card.meaningTr, 'agua');
  assert.equal(esDe.entry.card.cefrLevel, 'A1');

  const jaFr = await resolveLearnPageEntry('ja-fr', 'eau');
  assert.ok(jaFr.entry, 'Expected /learn/ja-fr/eau to resolve');
  assert.equal(jaFr.entry.card.word, 'eau');
  assert.equal(jaFr.entry.card.meaningTr, '水');

  const esJa = await resolveLearnPageEntry('es-ja', 'mizu');
  assert.ok(esJa.entry, 'Expected /learn/es-ja/mizu to resolve');
  assert.equal(esJa.entry.card.word, '水');
  assert.equal(esJa.entry.card.romanization, 'mizu');
  assert.equal(esJa.entry.card.meaningTr, 'agua');

  // 5. Verify generateStaticParams stays bounded
  const staticParams = getStaticLearnPageParams();
  assert.ok(
    staticParams.length >= CURATED_LEARN_SHOWCASE_CARDS.length + getVocabularyFacts().length,
    'Static params should include curated showcase + existing tr-en cards'
  );
  assert.ok(
    staticParams.length <= 120,
    `Static params should remain bounded (got ${staticParams.length})`
  );
});
