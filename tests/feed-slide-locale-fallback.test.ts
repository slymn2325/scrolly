import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { projectFactForFeed } from '../lib/factProjection.ts';
import { resolveClientFactContent } from '../lib/factTranslationClient.ts';
import { ENABLED_LANG_CODES, type EnabledLanguageCode } from '../lib/languages.ts';
import type { FactCard } from '../types/fact.ts';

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

const VIRTUAL_NEXT_LINK = pathToFileURL(path.join(root, '__virtual_next_link__.mjs')).href;
const VIRTUAL_NEXT_IMAGE = pathToFileURL(path.join(root, '__virtual_next_image__.mjs')).href;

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

const timelineMod = await import('../components/TimelineSlide.tsx');
const mythFactMod = await import('../components/MythFactSlide.tsx');
const relatedChainMod = await import('../components/RelatedFactChain.tsx');

const TimelineSlide = timelineMod.default;
const { buildInitialShuffledEvents } = timelineMod;
const MythFactSlide = mythFactMod.default;
const { resolveMythPayload } = mythFactMod;
const RelatedFactChain = relatedChainMod.default;

const NON_TR_EN_LOCALES: EnabledLanguageCode[] = ENABLED_LANG_CODES.filter(
  (code): code is EnabledLanguageCode => code !== 'tr' && code !== 'en'
);

assert.equal(NON_TR_EN_LOCALES.length, 10);

const BASE_FACT: FactCard = {
  id: 'fact-locale-fallback-1',
  slug: 'voyager-golden-record',
  category: 'space',
  accentColor: '#4F46E5',
  iconName: 'Rocket',
  sourceName: 'NASA JPL',
  sourceUrl: 'https://voyager.jpl.nasa.gov/golden-record/',
  relatedSlugs: ['fact-locale-fallback-2'],
  tr: {
    slug: 'voyager-altin-plak',
    title: 'Voyager Altın Plağı Yıldızlararası Uzayda',
    factText: 'Voyager 1 ve 2 uzay araçları Dünya seslerini taşıyan altın plaklar taşır.',
    deepDiveDetail: 'Plaklarda 55 dilde selamlama ve doğa sesleri yer alır.',
    sourceHint: 'NASA JPL Arşivi',
    sourceName: 'NASA JPL TR',
    sourceUrl: 'https://voyager.jpl.nasa.gov/golden-record/',
    quiz: {
      question: 'Voyager hangi yılından beri uzayda?',
      options: ['1977', '1969', '1990'],
      correctIndex: 0,
    },
  },
  en: {
    slug: 'voyager-golden-record',
    title: 'The Voyager Golden Record Travels Interstellar Space',
    factText: 'Voyager 1 and 2 carry gold-plated phonograph records with sounds from Earth.',
    deepDiveDetail: 'The records hold greetings in 55 languages and curated music from humanity.',
    sourceHint: 'NASA JPL Archive',
    sourceName: 'NASA JPL',
    sourceUrl: 'https://voyager.jpl.nasa.gov/golden-record/',
    quiz: {
      question: 'When were Voyager 1 and 2 launched?',
      options: ['1977', '1969', '1990'],
      correctIndex: 0,
    },
  },
  translations: {
    es: {
      slug: 'disco-de-oro-voyager',
      title: 'El Disco de Oro de las Voyager',
      factText: 'Las sondas Voyager llevan discos de oro con sonidos de la Tierra.',
      deepDiveDetail: 'Contienen saludos en 55 idiomas y música de todo el mundo.',
      sourceHint: 'NASA JPL',
    },
  },
};

const RELATED_PEER_FACT: FactCard = {
  ...BASE_FACT,
  id: 'fact-locale-fallback-2',
  slug: 'pale-blue-dot',
  relatedSlugs: ['voyager-golden-record'],
  tr: {
    ...BASE_FACT.tr,
    slug: 'soluk-mavi-nokta',
    title: 'Soluk Mavi Nokta Fotoğrafı',
    factText: 'Voyager 1, 6 milyar kilometre öteden Dünya fotoğrafını çekti.',
  },
  en: {
    ...BASE_FACT.en,
    slug: 'pale-blue-dot',
    title: 'The Pale Blue Dot Photograph',
    factText: 'Voyager 1 captured Earth from 6 billion kilometers away.',
  },
};

const TIMELINE_FACT_WITH_EVENTS: FactCard = {
  ...BASE_FACT,
  id: 'fact-timeline-with-events',
  cardType: 'timeline',
  timelineEvents: [
    { year: '1977', title: 'Voyager launched', title_tr: 'Voyager fırlatıldı', title_en: 'Voyager launched' },
    { year: '1990', title: 'Pale Blue Dot', title_tr: 'Soluk Mavi Nokta', title_en: 'Pale Blue Dot' },
    { year: '2012', title: 'Interstellar space', title_tr: 'Yıldızlararası uzay', title_en: 'Interstellar space' },
  ],
};

const TIMELINE_FACT_EMPTY_EVENTS: FactCard = {
  ...BASE_FACT,
  id: 'fact-timeline-empty-events',
  cardType: 'timeline',
  timelineEvents: [],
};

const MYTH_FACT_NO_OVERRIDE: FactCard = {
  ...BASE_FACT,
  id: 'fact-myth-no-override',
  cardType: 'myth_fact',
  mythFact: {
    verdict: 'myth',
  } as FactCard['mythFact'],
};

function asFactCard(projected: ReturnType<typeof projectFactForFeed>): FactCard {
  return projected as unknown as FactCard;
}

test('TimelineSlide renders projected EN feed cards across all 10 non-TR/EN locales including empty timelineEvents and stripped deepDiveDetail', () => {
  const projectedWithEvents = asFactCard(projectFactForFeed(TIMELINE_FACT_WITH_EVENTS, 'en'));
  const projectedEmptyEvents = asFactCard(projectFactForFeed(TIMELINE_FACT_EMPTY_EVENTS, 'en'));

  assert.equal(projectedWithEvents.tr, undefined);
  assert.equal(projectedEmptyEvents.tr, undefined);
  assert.equal(projectedEmptyEvents.en.deepDiveDetail, undefined);

  for (const locale of NON_TR_EN_LOCALES) {
    const htmlWithEvents = renderToStaticMarkup(
      React.createElement(TimelineSlide, { fact: projectedWithEvents, lang: locale })
    );
    assert.ok(htmlWithEvents.includes(TIMELINE_FACT_WITH_EVENTS.en.title), `missing title for ${locale}`);
    assert.ok(htmlWithEvents.includes('Voyager launched'), `expected EN event title for ${locale}`);

    const emptyBuilt = buildInitialShuffledEvents(projectedEmptyEvents, locale);
    assert.equal(emptyBuilt.sorted.length, 3);
    assert.equal(emptyBuilt.initial.length, 3);

    const htmlEmptyEvents = renderToStaticMarkup(
      React.createElement(TimelineSlide, { fact: projectedEmptyEvents, lang: locale })
    );
    assert.ok(htmlEmptyEvents.includes(TIMELINE_FACT_EMPTY_EVENTS.en.title), `missing empty-events title for ${locale}`);
  }
});

test('MythFactSlide resolves and renders projected EN feed cards across all 10 non-TR/EN locales without throwing', () => {
  const projectedMyth = asFactCard(projectFactForFeed(MYTH_FACT_NO_OVERRIDE, 'en'));
  assert.equal(projectedMyth.tr, undefined);
  assert.equal(projectedMyth.en.deepDiveDetail, undefined);

  for (const locale of NON_TR_EN_LOCALES) {
    const payload = resolveMythPayload(projectedMyth, locale);
    assert.equal(payload.claim, MYTH_FACT_NO_OVERRIDE.en.title);
    assert.equal(payload.explanation, MYTH_FACT_NO_OVERRIDE.en.factText);

    const html = renderToStaticMarkup(
      React.createElement(MythFactSlide, { fact: projectedMyth, lang: locale })
    );
    assert.ok(html.includes(MYTH_FACT_NO_OVERRIDE.en.title), `missing claim for ${locale}`);
  }
});

test('RelatedFactChain renders projected EN feed cards across all 10 non-TR/EN locales and resolves related titles safely', () => {
  const projectedFact = asFactCard(projectFactForFeed(BASE_FACT, 'en'));
  const projectedPeer = asFactCard(projectFactForFeed(RELATED_PEER_FACT, 'en'));
  assert.equal(projectedFact.tr, undefined);
  assert.equal(projectedPeer.tr, undefined);

  for (const locale of NON_TR_EN_LOCALES) {
    assert.equal(resolveClientFactContent(projectedPeer, locale).title, RELATED_PEER_FACT.en.title);

    const html = renderToStaticMarkup(
      React.createElement(RelatedFactChain, {
        fact: projectedFact,
        allFacts: [projectedFact, projectedPeer],
        lang: locale,
      })
    );
    assert.ok(html.includes('data-testid="related-fact-chain"'), `missing related chain for ${locale}`);
  }
});

test('TimelineSlide, MythFactSlide, and RelatedFactChain handle single-locale cards (TR-only or EN-only) under every enabled locale', () => {
  const trOnlyTimeline = asFactCard(projectFactForFeed(TIMELINE_FACT_EMPTY_EVENTS, 'tr'));
  const enOnlyTimeline = asFactCard(projectFactForFeed(TIMELINE_FACT_EMPTY_EVENTS, 'en'));
  const trOnlyMyth = asFactCard(projectFactForFeed(MYTH_FACT_NO_OVERRIDE, 'tr'));
  const enOnlyMyth = asFactCard(projectFactForFeed(MYTH_FACT_NO_OVERRIDE, 'en'));
  const trOnlyPeer = asFactCard(projectFactForFeed(RELATED_PEER_FACT, 'tr'));
  const enOnlyPeer = asFactCard(projectFactForFeed(RELATED_PEER_FACT, 'en'));

  assert.equal(trOnlyTimeline.en, undefined);
  assert.equal(enOnlyTimeline.tr, undefined);

  for (const locale of ENABLED_LANG_CODES) {
    // TR-only cards viewed under any locale (e.g. after client-side language switch)
    assert.doesNotThrow(() => {
      buildInitialShuffledEvents(trOnlyTimeline, locale);
      renderToStaticMarkup(React.createElement(TimelineSlide, { fact: trOnlyTimeline, lang: locale }));
      resolveMythPayload(trOnlyMyth, locale);
      renderToStaticMarkup(React.createElement(MythFactSlide, { fact: trOnlyMyth, lang: locale }));
      assert.equal(resolveClientFactContent(trOnlyPeer, locale).title, RELATED_PEER_FACT.tr.title);
      renderToStaticMarkup(
        React.createElement(RelatedFactChain, {
          fact: trOnlyTimeline,
          allFacts: [trOnlyTimeline, trOnlyPeer],
          lang: locale,
        })
      );
    }, `TR-only card threw for locale ${locale}`);

    // EN-only cards viewed under any locale (including 'tr')
    assert.doesNotThrow(() => {
      buildInitialShuffledEvents(enOnlyTimeline, locale);
      renderToStaticMarkup(React.createElement(TimelineSlide, { fact: enOnlyTimeline, lang: locale }));
      resolveMythPayload(enOnlyMyth, locale);
      renderToStaticMarkup(React.createElement(MythFactSlide, { fact: enOnlyMyth, lang: locale }));
      assert.equal(resolveClientFactContent(enOnlyPeer, locale).title, RELATED_PEER_FACT.en.title);
      renderToStaticMarkup(
        React.createElement(RelatedFactChain, {
          fact: enOnlyTimeline,
          allFacts: [enOnlyTimeline, enOnlyPeer],
          lang: locale,
        })
      );
    }, `EN-only card threw for locale ${locale}`);
  }
});

test('source contract: TimelineSlide, MythFactSlide, and RelatedFactChain never fall back to tr for non-EN locales or read unguarded fact[uiLang] / rel[uiLang]', () => {
  const files = [
    'components/TimelineSlide.tsx',
    'components/MythFactSlide.tsx',
    'components/RelatedFactChain.tsx',
  ];

  for (const relPath of files) {
    const src = fs.readFileSync(path.join(root, relPath), 'utf8');
    assert.equal(
      /langCode === 'en'\s*\?\s*'en'\s*:\s*'tr'/.test(src),
      false,
      `${relPath} must not invert uiLang fallback to tr for non-EN locales`
    );
    assert.equal(
      /\b(?:fact|rel)\[uiLang\]/.test(src),
      false,
      `${relPath} must not read unguarded fact[uiLang] or rel[uiLang]`
    );
  }
});
