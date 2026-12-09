import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { getGeminiModelCandidates } from '@/lib/aiCardGenerator';
import { resolveClientFactContent } from '@/lib/factTranslationClient';
import { formatValueWithUnit } from '@/lib/formatUnit';
import type { FactCard } from '@/types/fact';
import { localizeDisplayNickname } from '@/utils/userMemory';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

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
    deepDiveDetail: 'Yüzeyde hızlanan nabız, oksijen tasarrufu için derinlerde dramatik biçimde düşer.',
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

test('resolveClientFactContent resolves TR, EN, cached ES, and API-fetched DE content cleanly', () => {
  const trContent = resolveClientFactContent(SAMPLE_FACT, 'tr');
  expect(trContent.title).toBe(SAMPLE_FACT.tr.title);
  expect(trContent.guessChallenge?.unit).toBe('atım');

  const enContent = resolveClientFactContent(SAMPLE_FACT, 'en');
  expect(enContent.title).toBe(SAMPLE_FACT.en.title);
  expect(enContent.guessChallenge?.unit).toBe('beats');

  const esContent = resolveClientFactContent(SAMPLE_FACT, 'es');
  expect(esContent.title).toBe('El corazón de la ballena azul late 8 veces por minuto');
  expect(esContent.tag).toBe('Biología marina');
  expect(esContent.guessChallenge?.prompt).toBe(
    '¿Cuántos latidos por minuto en una inmersión profunda?',
  );
  expect(esContent.guessChallenge?.unit).toBe('latidos');

  const deFetched = resolveClientFactContent(SAMPLE_FACT, 'de', {
    title: 'Das Herz des Blauwals schlägt 8 Mal pro Minute',
    factText: 'Bei tiefen Tauchgängen sinkt die Herzfrequenz des Blauwals stark ab.',
    detail: 'Eine niedrige Frequenz spart Sauerstoff während langer Tauchgänge.',
    question: 'Wie viele Schläge pro Minute bei einem tiefen Tauchgang?',
    unit: 'Schläge',
    tag: 'Meeresbiologie',
    sourceName: 'National Geographic Deutschland',
  });
  expect(deFetched.title).toBe('Das Herz des Blauwals schlägt 8 Mal pro Minute');
  expect(deFetched.deepDiveDetail).toBe(
    'Eine niedrige Frequenz spart Sauerstoff während langer Tauchgänge.',
  );
  expect(deFetched.guessChallenge?.prompt).toBe(
    'Wie viele Schläge pro Minute bei einem tiefen Tauchgang?',
  );
  expect(deFetched.guessChallenge?.unit).toBe('Schläge');
  expect(deFetched.tag).toBe('Meeresbiologie');
  expect(deFetched.sourceName).toBe('National Geographic Deutschland');
});

test('formatValueWithUnit avoids English pluralization rules on non-TR/non-EN languages', () => {
  expect(formatValueWithUnit(1, 'hearts', 'en')).toBe('1 heart');
  expect(formatValueWithUnit(3, 'hearts', 'en')).toBe('3 hearts');
  expect(formatValueWithUnit(3, 'kalpler', 'tr')).toBe('3 kalp');
  expect(formatValueWithUnit(8, 'latidos', 'es')).toBe('8 latidos');
  expect(formatValueWithUnit(8, 'Herzen', 'de')).toBe('8 Herzen');
  expect(formatValueWithUnit(1, 'latido', 'es')).toBe('1 latido');
  expect(formatValueWithUnit(7, '-mal', 'de')).toBe('7-mal');
  expect(formatValueWithUnit(1, 'veces', 'es')).toBe('1 vez');
  expect(formatValueWithUnit(12, 'veces', 'es')).toBe('12 veces');
});

test('localizeDisplayNickname translates default explorer names across enabled languages', () => {
  expect(localizeDisplayNickname('Curiosity Explorer #929', 'es')).toBe(
    'Explorador Curioso #929',
  );
  expect(localizeDisplayNickname('Curiosity Explorer #929', 'de')).toBe('Wissensentdecker #929');
  expect(localizeDisplayNickname('Explorador Curioso #929', 'tr')).toBe('Merak Kaşifi #929');
});

test('getGeminiModelCandidates prioritizes active Gemini 3.6/3.5/2.5 chain and drops deprecated 2.0-flash', () => {
  const candidates = getGeminiModelCandidates();
  expect(candidates).toContain('gemini-3.6-flash');
  expect(candidates).toContain('gemini-3.5-flash-lite');
  expect(candidates).toContain('gemini-2.5-flash-lite');
  expect(candidates.some((m: string) => /^gemini-2\.0-flash/i.test(m))).toBe(false);
});

test('translate route source wires getGeminiModelCandidates, full fields, and upsertFactTranslationsServer', () => {
  const routePath = path.join(root, 'app/api/facts/translate/route.ts');
  const source = fs.readFileSync(routePath, 'utf8');
  expect(source).toMatch(/getGeminiModelCandidates/);
  expect(source).toMatch(/isGeminiModelNotFound/);
  expect(source).toMatch(/upsertFactTranslationsServer/);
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
    expect(source, `translate route should include field ${field}`).toContain(field);
  }
});
