import assert from 'node:assert/strict';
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
  id: 'fact-heart-1',
  slug: 'whale-heartbeats',
  category: 'human_body',
  accentColor: '#4F46E5',
  iconName: 'Heart',
  sourceName: 'National Geographic Archive',
  sourceUrl: 'https://example.com/source',
  tr: {
    slug: 'balina-kalp-atisi',
    title: 'Mavi Balinanın Kalbi Dakikada 8 Kez Atar',
    factText: 'Derin dalış sırasında mavi balinanın kalp atışı belirgin şekilde yavaşlar.',
    deepDiveDetail:
      'Yüzeyde hızlanan nabız, oksijen tasarrufu için derinlerde dramatik biçimde düşer.',
    sourceHint: 'National Geographic',
    sourceName: 'National Geographic',
    tag: 'Deniz Biyolojisi',
    quiz: {
      question: 'Dalış sırasında balinanın nabzı ne olur?',
      options: ['Yavaşlar', 'Üçe katlanır', 'Durur'],
      correctIndex: 0,
      explanation: 'Düşük nabız oksijeni daha uzun süre korur.',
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
    factText: 'During deep dives, a blue whale dramatically slows its heart rate.',
    deepDiveDetail: 'Slowing the heart conserves blood oxygen across long underwater dives.',
    sourceHint: 'National Geographic',
    sourceName: 'National Geographic',
    tag: 'Marine Biology',
    quiz: {
      question: 'What happens to the whale heart rate on deep dives?',
      options: ['It slows down', 'It triples', 'It stops permanently'],
      correctIndex: 0,
      explanation: 'Lower heart rates extend underwater dive endurance.',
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
  translations: {
    es: {
      slug: 'corazon-ballena-azul',
      title: 'El corazón de la ballena azul late 8 veces por minuto',
      factText: 'En inmersiones profundas, la ballena azul reduce drásticamente su pulso.',
      deepDiveDetail: 'Ralentizar los latidos conserva el oxígeno durante largos buceos.',
      sourceHint: 'National Geographic España',
      sourceName: 'National Geographic España',
      tag: 'Biología marina',
      quiz: {
        question: '¿Qué ocurre con el pulso de la ballena al sumergirse?',
        options: ['Se ralentiza', 'Se triplica', 'Se detiene'],
        correctIndex: 0,
        explanation: 'Un pulso más lento ahorra oxígeno.',
      },
      guessChallenge: {
        type: 'slider',
        prompt: '¿Cuántos latidos por minuto en una inmersión profunda?',
        min: 1,
        max: 60,
        step: 1,
        unit: 'latidos',
        correctValue: 8,
      },
    },
  },
};

test('resolveClientFactContent resolves TR, EN, cached ES, and API-fetched DE content cleanly', async () => {
  const { resolveClientFactContent } = await import(
    pathToFileURL(path.join(root, 'lib/factTranslationClient.ts')).href
  );

  const trContent = resolveClientFactContent(SAMPLE_FACT, 'tr');
  assert.equal(trContent.title, SAMPLE_FACT.tr.title);
  assert.equal(trContent.guessChallenge?.unit, 'atım');

  const enContent = resolveClientFactContent(SAMPLE_FACT, 'en');
  assert.equal(enContent.title, SAMPLE_FACT.en.title);
  assert.equal(enContent.guessChallenge?.unit, 'beats');

  const esContent = resolveClientFactContent(SAMPLE_FACT, 'es');
  assert.equal(esContent.title, 'El corazón de la ballena azul late 8 veces por minuto');
  assert.equal(esContent.tag, 'Biología marina');
  assert.equal(
    esContent.guessChallenge?.prompt,
    '¿Cuántos latidos por minuto en una inmersión profunda?'
  );
  assert.equal(esContent.guessChallenge?.unit, 'latidos');

  const deFetched = resolveClientFactContent(SAMPLE_FACT, 'de', {
    title: 'Das Herz des Blauwals schlägt 8 Mal pro Minute',
    factText: 'Bei tiefen Tauchgängen sinkt die Herzfrequenz des Blauwals stark ab.',
    detail: 'Eine niedrige Frequenz spart Sauerstoff während langer Tauchgänge.',
    question: 'Wie viele Schläge pro Minute bei einem tiefen Tauchgang?',
    unit: 'Schläge',
    tag: 'Meeresbiologie',
    sourceName: 'National Geographic Deutschland',
  });
  assert.equal(deFetched.title, 'Das Herz des Blauwals schlägt 8 Mal pro Minute');
  assert.equal(
    deFetched.deepDiveDetail,
    'Eine niedrige Frequenz spart Sauerstoff während langer Tauchgänge.'
  );
  assert.equal(
    deFetched.guessChallenge?.prompt,
    'Wie viele Schläge pro Minute bei einem tiefen Tauchgang?'
  );
  assert.equal(deFetched.guessChallenge?.unit, 'Schläge');
  assert.equal(deFetched.tag, 'Meeresbiologie');
  assert.equal(deFetched.sourceName, 'National Geographic Deutschland');
});

test('formatValueWithUnit avoids English pluralization rules on non-TR/non-EN languages', async () => {
  const { formatValueWithUnit } = await import(
    pathToFileURL(path.join(root, 'lib/formatUnit.ts')).href
  );

  assert.equal(formatValueWithUnit(1, 'hearts', 'en'), '1 heart');
  assert.equal(formatValueWithUnit(3, 'hearts', 'en'), '3 hearts');
  assert.equal(formatValueWithUnit(3, 'kalpler', 'tr'), '3 kalp');
  assert.equal(formatValueWithUnit(8, 'latidos', 'es'), '8 latidos');
  assert.equal(formatValueWithUnit(8, 'Herzen', 'de'), '8 Herzen');
  assert.equal(formatValueWithUnit(1, 'latido', 'es'), '1 latido');
  assert.equal(formatValueWithUnit(7, '-mal', 'de'), '7-mal');
  assert.equal(formatValueWithUnit(1, 'veces', 'es'), '1 vez');
  assert.equal(formatValueWithUnit(12, 'veces', 'es'), '12 veces');
});

test('localizeDisplayNickname translates default explorer names across enabled languages', async () => {
  const { localizeDisplayNickname } = await import(
    pathToFileURL(path.join(root, 'utils/userMemory.ts')).href
  );

  assert.equal(localizeDisplayNickname('Curiosity Explorer #929', 'es'), 'Explorador Curioso #929');
  assert.equal(localizeDisplayNickname('Curiosity Explorer #929', 'de'), 'Wissensentdecker #929');
  assert.equal(localizeDisplayNickname('Explorador Curioso #929', 'tr'), 'Merak Kaşifi #929');
});

test('getGeminiModelCandidates prioritizes active Gemini 3.6/3.5/2.5 chain and drops deprecated 2.0-flash', async () => {
  const { getGeminiModelCandidates } = await import(
    pathToFileURL(path.join(root, 'lib/aiCardGenerator.ts')).href
  );

  const candidates = getGeminiModelCandidates();
  assert.ok(candidates.includes('gemini-3.6-flash'));
  assert.ok(candidates.includes('gemini-3.5-flash-lite'));
  assert.ok(candidates.includes('gemini-2.5-flash-lite'));
  assert.ok(!candidates.some((m: string) => /^gemini-2\.0-flash/i.test(m)));
});

test('translate route source wires getGeminiModelCandidates, full fields, and upsertFactTranslationsServer', () => {
  const routePath = path.join(root, 'app/api/facts/translate/route.ts');
  const source = fs.readFileSync(routePath, 'utf8');
  assert.match(source, /getGeminiModelCandidates/);
  assert.match(source, /isGeminiModelNotFound/);
  assert.match(source, /upsertFactTranslationsServer/);
  for (const field of [
    'title',
    'factText',
    'deepDiveDetail',
    'detail',
    'question',
    'unit',
    'tag',
    'sourceName',
  ]) {
    assert.ok(source.includes(field), `translate route should include field ${field}`);
  }
});
