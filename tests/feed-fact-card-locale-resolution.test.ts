import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { projectFactForFeed, type FeedFactCard } from '../lib/factProjection.ts';
import { resolveClientFactContent } from '../lib/factTranslationClient.ts';
import type { FactCard } from '../types/fact.ts';
import {
  getFactPrimarySlug,
  getFactUrl,
  matchesFactSlug,
} from '../utils/factsData.ts';
import { getTurkishFactHref, getTurkishFactSlug } from '../utils/turkishSeo.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const tsxLoaderSource = `
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = ${JSON.stringify(root)};
const requireFromRoot = createRequire(path.join(root, 'package.json'));
const ts = requireFromRoot('typescript');

function tryResolveFile(basePath) {
  const candidates = [
    basePath,
    basePath + '.ts',
    basePath + '.tsx',
    basePath + '.js',
    basePath + '.mjs',
    path.join(basePath, 'index.ts'),
    path.join(basePath, 'index.tsx'),
    path.join(basePath, 'index.js'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return pathToFileURL(candidate).href;
    }
  }
  return null;
}

const VIRTUAL_NEXT_LINK = pathToFileURL(path.join(root, '__virtual_next_link_fc__.mjs')).href;
const VIRTUAL_NEXT_IMAGE = pathToFileURL(path.join(root, '__virtual_next_image_fc__.mjs')).href;

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'next/link') {
    return { url: VIRTUAL_NEXT_LINK, shortCircuit: true };
  }
  if (specifier === 'next/image') {
    return { url: VIRTUAL_NEXT_IMAGE, shortCircuit: true };
  }
  if (specifier.startsWith('@/')) {
    const resolved = tryResolveFile(path.resolve(root, specifier.slice(2)));
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url === VIRTUAL_NEXT_LINK) {
    return {
      format: 'module',
      shortCircuit: true,
      source:
        "import React from 'react';" +
        "export default function Link({ href, children, ...props }) {" +
        "  return React.createElement('a', { href: typeof href === 'string' ? href : String(href), ...props }, children);" +
        "}",
    };
  }
  if (url === VIRTUAL_NEXT_IMAGE) {
    return {
      format: 'module',
      shortCircuit: true,
      source:
        "import React from 'react';" +
        "export default function Image({ src, alt, ...props }) {" +
        "  return React.createElement('img', { src: typeof src === 'string' ? src : '', alt: alt ?? '', ...props });" +
        "}",
    };
  }
  if (url.endsWith('.tsx') && url.startsWith('file:')) {
    const filePath = new URL(url).pathname.replace(/^\\/([A-Za-z]:)/, '$1');
    const raw = fs.readFileSync(filePath, 'utf8');
    const transpiled = ts.transpileModule(raw, {
      fileName: filePath,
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

register(
  `data:text/javascript;base64,${Buffer.from(tsxLoaderSource).toString('base64')}`,
  import.meta.url
);

const stickerAlbumMod = await import('../components/profile/StickerAlbum.tsx');
const savedListMod = await import('../components/profile/SavedList.tsx');
const dailyGuessMod = await import('../components/DailyGuessCard.tsx');
const storyShareMod = await import('../components/StoryShareModal.tsx');
const memoryQuizMod = await import('../components/MemoryQuizCard.tsx');
const duelModalMod = await import('../components/DuelModal.tsx');
const duelLobbyMod = await import('../utils/duelLobby.ts');

const StickerAlbum = stickerAlbumMod.default;
const SavedList = savedListMod.default;
const DailyGuessCard = dailyGuessMod.default;
const StoryShareModal = storyShareMod.default;
const MemoryQuizCard = memoryQuizMod.default;
const { factToEffectiveQuizEntry } = memoryQuizMod;
const DuelModal = duelModalMod.default;
const { resolvePlayableDuelQuiz } = duelModalMod;
const { resolveFactsByIds, resolveDuelPackItems } = duelLobbyMod;

function createFullFact(overrides?: Partial<FactCard>): FactCard {
  return {
    id: 'fact-locale-001',
    slug: 'venus-gunu-yilindan-uzun',
    category: 'space',
    emoji: '🪐',
    iconName: 'Orbit',
    accentColor: '#4F46E5',
    visualQuery: 'venus planet space',
    sourceName: 'NASA',
    tr: {
      slug: 'venus-gunu-yilindan-uzun',
      title: 'Venüs Günü Yılından Uzun',
      tag: 'Uzay',
      factText: 'Venüs kendi ekseni etrafında 243 Dünya gününde döner.',
      deepDiveDetail: 'Venüs Güneş etrafında ise 225 Dünya gününde döner.',
      sourceHint: 'NASA Gezegen Bilgi Formu',
      guessChallenge: {
        type: 'slider',
        prompt: 'Venüs kendi etrafında kaç Dünya gününde döner?',
        unit: 'gün',
        min: 100,
        max: 300,
        step: 1,
        correctValue: 243,
      },
      quiz: {
        question: 'Venüs kendi ekseni etrafında kaç günde döner?',
        options: ['243 gün', '24 saat', '365 gün'],
        correctIndex: 0,
        explanation: 'Venüs çok yavaş ve ters yönde döner.',
      },
    },
    en: {
      slug: 'venus-day-longer-than-year',
      title: 'A Day on Venus Exceeds Its Year',
      tag: 'Space',
      factText: 'Venus takes 243 Earth days to rotate once on its axis.',
      deepDiveDetail: 'Its orbit around the Sun takes only 225 Earth days.',
      sourceHint: 'NASA Planetary Fact Sheet',
      guessChallenge: {
        type: 'slider',
        prompt: 'How many Earth days is one rotation of Venus?',
        unit: 'days',
        min: 100,
        max: 300,
        step: 1,
        correctValue: 243,
      },
      quiz: {
        question: 'How long is one sidereal rotation of Venus?',
        options: ['243 Earth days', '24 hours', '365 Earth days'],
        correctIndex: 0,
        explanation: 'Venus rotates slowly in the retrograde direction.',
      },
    },
    ...overrides,
  };
}

test('projectFactForFeed strips opposite locale and quiz; helpers resolve slugs safely without crashing', () => {
  const full = createFullFact();
  const trOnly = projectFactForFeed(full, 'tr');
  const enOnly = projectFactForFeed(full, 'en');

  assert.equal(trOnly.en, undefined);
  assert.equal(trOnly.tr?.quiz, undefined);
  assert.equal(trOnly.tr?.deepDiveDetail, undefined);

  assert.equal(enOnly.tr, undefined);
  assert.equal(enOnly.en?.quiz, undefined);
  assert.equal(enOnly.en?.deepDiveDetail, undefined);

  assert.equal(matchesFactSlug(trOnly, 'venus-gunu-yilindan-uzun'), true);
  assert.equal(matchesFactSlug(trOnly, 'fact-locale-001'), true);
  assert.equal(matchesFactSlug(trOnly, 'missing-slug'), false);

  assert.equal(matchesFactSlug(enOnly, 'venus-day-longer-than-year'), true);
  assert.equal(matchesFactSlug(enOnly, 'venus-gunu-yilindan-uzun'), true); // top-level slug preserved
  assert.equal(matchesFactSlug(enOnly, 'fact-locale-001'), true);

  assert.equal(getFactPrimarySlug(trOnly), 'venus-gunu-yilindan-uzun');
  assert.equal(getFactPrimarySlug(enOnly), 'venus-gunu-yilindan-uzun');
  assert.equal(getFactUrl(trOnly, 'en'), '/en/fact/venus-gunu-yilindan-uzun');
  assert.equal(getFactUrl(enOnly, 'tr'), '/kart/venus-gunu-yilindan-uzun');
  assert.equal(getTurkishFactSlug(enOnly), 'venus-gunu-yilindan-uzun');
  assert.equal(getTurkishFactHref(enOnly), '/kart/venus-gunu-yilindan-uzun');
});

test('resolveClientFactContent falls back cleanly for single-locale FeedFactCard and 3rd-lang overrides', () => {
  const full = createFullFact();
  const trOnly = projectFactForFeed(full, 'tr');
  const enOnly = projectFactForFeed(full, 'en');

  const trAskedInEn = resolveClientFactContent(trOnly, 'en');
  assert.equal(trAskedInEn.title, full.tr.title);
  assert.equal(trAskedInEn.quiz, undefined);

  const enAskedInTr = resolveClientFactContent(enOnly, 'tr');
  assert.equal(enAskedInTr.title, full.en.title);
  assert.equal(enAskedInTr.quiz, undefined);

  const thirdLangOverride = resolveClientFactContent(trOnly, 'de', {
    title: 'Ein Tag auf der Venus',
    factText: 'Die Venus rotiert in 243 Erdtagen.',
    quiz: {
      question: 'Wie lange dauert eine Rotation?',
      options: ['243 Tage', '24 Stunden', '365 Tage'],
      correctIndex: 0,
    },
  });
  assert.equal(thirdLangOverride.title, 'Ein Tag auf der Venus');
  assert.equal(thirdLangOverride.quiz?.question, 'Wie lange dauert eine Rotation?');

  const thirdLangWithoutQuiz = resolveClientFactContent(trOnly, 'de', {
    title: 'Ein Tag auf der Venus',
    factText: 'Die Venus rotiert in 243 Erdtagen.',
  });
  assert.equal(thirdLangWithoutQuiz.quiz, undefined);
});

test('StickerAlbum renders single-locale FeedFactCards in mismatched UI languages without throwing', () => {
  const full = createFullFact();
  const trOnly = projectFactForFeed(full, 'tr');
  const enOnly = projectFactForFeed(full, 'en');

  const trInEnHtml = renderToStaticMarkup(
    React.createElement(StickerAlbum, {
      lang: 'en',
      seenIds: [trOnly.id],
      allFacts: [trOnly],
      onBackToFeed: () => {},
    })
  );
  assert.ok(trInEnHtml.includes(full.tr.title));

  const enInTrHtml = renderToStaticMarkup(
    React.createElement(StickerAlbum, {
      lang: 'tr',
      seenIds: [enOnly.id],
      allFacts: [enOnly],
      onBackToFeed: () => {},
    })
  );
  assert.ok(enInTrHtml.includes(full.en.title));
});

test('SavedList renders single-locale FeedFactCards for saved and liked lists without throwing', () => {
  const full = createFullFact();
  const trOnly = projectFactForFeed(full, 'tr');
  const enOnly = projectFactForFeed(full, 'en');

  const savedHtml = renderToStaticMarkup(
    React.createElement(SavedList, {
      lang: 'en',
      savedFacts: [trOnly],
      likedFacts: [enOnly],
      vocab: [],
      offline: false,
      onButtonPop: () => {},
      onRemoveSaved: () => {},
      onRemoveLiked: () => {},
      onRemoveVocab: () => {},
      onToast: () => {},
      onBackToFeed: () => {},
    })
  );
  assert.ok(savedHtml.includes(full.tr.title));

  const likedDefaultHtml = renderToStaticMarkup(
    React.createElement(SavedList, {
      lang: 'tr',
      savedFacts: [enOnly],
      likedFacts: [trOnly],
      vocab: [],
      offline: false,
      onButtonPop: () => {},
      onRemoveSaved: () => {},
      onRemoveLiked: () => {},
      onRemoveVocab: () => {},
      onToast: () => {},
      onBackToFeed: () => {},
    })
  );
  assert.ok(likedDefaultHtml.includes(full.en.title));
});

test('DailyGuessCard and StoryShareModal render single-locale FeedFactCards in mismatched UI languages', () => {
  const full = createFullFact();
  const trOnly = projectFactForFeed(full, 'tr');
  const enOnly = projectFactForFeed(full, 'en');

  const dailyTrInEn = renderToStaticMarkup(
    React.createElement(DailyGuessCard, {
      fact: trOnly,
      lang: 'en',
      onGuessReward: () => {},
      onButtonPop: () => {},
    })
  );
  assert.ok(dailyTrInEn.includes(full.tr.title));

  const dailyEnInTr = renderToStaticMarkup(
    React.createElement(DailyGuessCard, {
      fact: enOnly,
      lang: 'tr',
      onGuessReward: () => {},
      onButtonPop: () => {},
    })
  );
  assert.ok(dailyEnInTr.includes(full.en.title));

  assert.doesNotThrow(() => {
    renderToStaticMarkup(
      React.createElement(StoryShareModal, {
        open: true,
        fact: trOnly,
        lang: 'en',
        uiLang: 'en',
        onClose: () => {},
        onButtonPop: () => {},
      })
    );
    renderToStaticMarkup(
      React.createElement(StoryShareModal, {
        open: true,
        fact: enOnly,
        lang: 'tr',
        uiLang: 'tr',
        onClose: () => {},
        onButtonPop: () => {},
      })
    );
  });
});

test('duelLobby resolves single-locale FeedFactCards without throwing', () => {
  const full = createFullFact();
  const trOnly = projectFactForFeed(full, 'tr');
  const enOnly = projectFactForFeed(full, 'en');

  const resolvedBySlug = resolveFactsByIds(
    [trOnly],
    ['venus-gunu-yilindan-uzun']
  );
  assert.equal(resolvedBySlug.length, 1);
  assert.equal(resolvedBySlug[0]?.id, full.id);

  const resolvedEnBySlug = resolveFactsByIds(
    [enOnly],
    ['venus-day-longer-than-year']
  );
  assert.equal(resolvedEnBySlug.length, 1);
  assert.equal(resolvedEnBySlug[0]?.id, full.id);

  const packTrInEn = resolveDuelPackItems([trOnly], [trOnly.id], 'en');
  assert.equal(packTrInEn.length, 1);
  assert.equal(packTrInEn[0], full.tr.title);

  const packEnInTr = resolveDuelPackItems([enOnly], [enOnly.id], 'tr');
  assert.equal(packEnInTr.length, 1);
  assert.equal(packEnInTr[0], full.en.title);
});

test('DuelModal and MemoryQuizCard guard stripped quiz fields and allow hydrated facts', () => {
  const full = createFullFact();
  const trOnly = projectFactForFeed(full, 'tr');
  const enOnly = projectFactForFeed(full, 'en');

  // Stripped feed cards must NOT crash and must return null for quiz resolution
  assert.equal(resolvePlayableDuelQuiz(trOnly, 'en'), null);
  assert.equal(resolvePlayableDuelQuiz(enOnly, 'tr'), null);
  assert.equal(factToEffectiveQuizEntry(trOnly), null);
  assert.equal(factToEffectiveQuizEntry(enOnly), null);

  // Hydrated full card resolves playable quiz in both languages
  const hydratedTrQuiz = resolvePlayableDuelQuiz(full, 'tr');
  assert.equal(hydratedTrQuiz?.question, full.tr.quiz.question);
  const hydratedEnQuiz = resolvePlayableDuelQuiz(full, 'en');
  assert.equal(hydratedEnQuiz?.question, full.en.quiz.question);

  // Single-locale hydrated card (only TR present, with quiz) still works when requested in EN
  const trHydratedOnly: FeedFactCard = {
    ...trOnly,
    tr: full.tr,
  };
  assert.equal(resolvePlayableDuelQuiz(trHydratedOnly, 'en')?.question, full.tr.quiz.question);
  const effectiveFromTrOnly = factToEffectiveQuizEntry(trHydratedOnly);
  assert.ok(effectiveFromTrOnly !== null);
  assert.equal(effectiveFromTrOnly.en.quiz.question, full.tr.quiz.question);

  // MemoryQuizCard renders safely (returns empty markup) when all passed facts have stripped quizzes
  const emptyQuizMarkup = renderToStaticMarkup(
    React.createElement(MemoryQuizCard, {
      questions: [{ fact: trOnly }, { fact: enOnly }],
      lang: 'en',
      onComplete: () => {},
      onSkip: () => {},
      onAnswerSound: () => {},
      onTickSound: () => {},
      onButtonPop: () => {},
    })
  );
  assert.equal(emptyQuizMarkup, '');

  // MemoryQuizCard renders safely with a single-locale hydrated fact in mismatched language
  const hydratedQuizMarkup = renderToStaticMarkup(
    React.createElement(MemoryQuizCard, {
      questions: [{ fact: trHydratedOnly }],
      lang: 'en',
      onComplete: () => {},
      onSkip: () => {},
      onAnswerSound: () => {},
      onTickSound: () => {},
      onButtonPop: () => {},
    })
  );
  assert.ok(hydratedQuizMarkup.includes(full.tr.quiz.question));

  // DuelModal renders safely with single-locale FeedFactCards
  const duelMarkup = renderToStaticMarkup(
    React.createElement(DuelModal, {
      open: true,
      lang: 'en',
      seedFact: trOnly,
      allFacts: [trOnly, enOnly],
      onStartDuel: () => {},
      onClose: () => {},
      onButtonPop: () => {},
    })
  );
  assert.ok(duelMarkup.length > 0);
});

test('static contract: no unsafe FactCard casts and hydration triggers are wired in HomeClient', () => {
  const homeScreen = fs.readFileSync(path.join(root, 'components/HomeScreen.tsx'), 'utf8');
  const telemetry = fs.readFileSync(path.join(root, 'lib/telemetry.ts'), 'utf8');
  const homeClient = fs.readFileSync(path.join(root, 'components/HomeClient.tsx'), 'utf8');
  const factDetailContent = fs.readFileSync(
    path.join(root, 'components/FactDetailPageContent.tsx'),
    'utf8'
  );
  const storyCanvas = fs.readFileSync(path.join(root, 'utils/storyCanvasGenerator.ts'), 'utf8');

  assert.equal(homeScreen.includes('as unknown as FactCard'), false);
  assert.equal(telemetry.includes('as unknown as FactCard'), false);
  assert.ok(telemetry.includes('Promise<PaginatedFactsResult<FeedFactCard> | null>'));

  assert.ok(factDetailContent.includes('matchesFactSlug'));
  assert.equal(factDetailContent.includes('item.tr.slug'), false);
  assert.equal(factDetailContent.includes('item.en.slug'), false);

  assert.ok(storyCanvas.includes('resolveClientFactContent(fact, lang)'));
  assert.equal(storyCanvas.includes('fact[lang]'), false);

  // HomeClient hydration triggers:
  // 1. Initial language mismatch effect
  assert.ok(homeClient.includes('!hasFactLocaleSummary(f, activeLang)'));
  // 2. Opening DiplomaProfileModal
  assert.ok(homeClient.includes("activeTab !== 'diploma'"));
  // 3. Language change handler
  assert.ok(homeClient.includes('handleChangeUiLang'));
  assert.ok(homeClient.includes('!hasFactLocaleSummary(f, baseLang)'));
});
