import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const {
  getFactBySlugServerMock,
  getFactTranslationsServerMock,
  upsertFactTranslationsServerMock,
} = vi.hoisted(() => ({
  getFactBySlugServerMock: vi.fn(),
  getFactTranslationsServerMock: vi.fn(),
  upsertFactTranslationsServerMock: vi.fn(),
}));

vi.mock('pg', () => ({
  Pool: vi.fn(() => ({
    query: vi.fn(() => {
      throw new Error('pg Pool.query must not be called in offline unit tests');
    }),
  })),
}));

vi.mock('@/lib/db', () => ({
  getFactBySlugServer: getFactBySlugServerMock,
  getFactTranslationsServer: getFactTranslationsServerMock,
  hasDatabaseUrl: () => false,
  upsertFactTranslationsServer: upsertFactTranslationsServerMock,
}));

import { POST as translateFactPost } from '@/app/api/facts/translate/route';
import {
  DEFAULT_GEMINI_MODEL,
  GEMINI_FALLBACK_MODELS,
  getDefaultGeminiModel,
  getGeminiModelCandidates,
  isGeminiModelNotFound,
} from '@/lib/aiCardGenerator';
import type { FactCard } from '@/types/fact';

const ORIGINAL_ENV = {
  AUTH_SECRET: process.env.AUTH_SECRET,
  GEMINI_MODEL: process.env.GEMINI_MODEL,
  AI_MODEL_NAME: process.env.AI_MODEL_NAME,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  AI_API_KEY: process.env.AI_API_KEY,
};

const SAMPLE_FACT: FactCard = {
  id: 'fact-ai-1',
  slug: 'jupiter-great-red-spot',
  category: 'space',
  accentColor: '#7C3AED',
  iconName: 'Orbit',
  sourceName: 'NASA',
  sourceUrl: 'https://example.com/nasa',
  tr: {
    slug: 'jupiter-buyuk-kirmizi-leke',
    title: 'Jüpiter’in Büyük Kırmızı Lekesi Yüzyıllardır Sürüyor',
    factText: 'Jüpiter üzerindeki dev fırtına Dünya’dan daha geniştir.',
    deepDiveDetail: 'Yüksek basınçlı bu antisiklon 300 yılı aşkın süredir gözlemleniyor.',
    sourceHint: 'NASA',
    sourceName: 'NASA',
    tag: 'Uzay',
    quiz: {
      question: 'Büyük Kırmızı Leke hangi gezegendedir?',
      options: ['Jüpiter', 'Mars', 'Venüs'],
      correctIndex: 0,
      explanation: 'Jüpiter atmosferindeki dev bir fırtınadır.',
    },
  },
  en: {
    slug: 'jupiter-great-red-spot',
    title: 'Jupiter Great Red Spot Has Raged for Centuries',
    factText: 'This massive storm on Jupiter is wider than Earth.',
    deepDiveDetail: 'The high-pressure anticyclone has been observed for over 300 years.',
    sourceHint: 'NASA',
    sourceName: 'NASA',
    tag: 'Space',
    quiz: {
      question: 'Which planet hosts the Great Red Spot?',
      options: ['Jupiter', 'Mars', 'Venus'],
      correctIndex: 0,
      explanation: 'It is a giant storm in Jupiter atmosphere.',
    },
  },
};

function restoreEnv() {
  for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

beforeEach(() => {
  restoreEnv();
  delete process.env.AUTH_SECRET;
  delete process.env.GEMINI_MODEL;
  delete process.env.AI_MODEL_NAME;
  delete process.env.GEMINI_API_KEY;
  delete process.env.AI_API_KEY;
  globalThis.__scrollyRateLimitStore?.clear();
  globalThis.__scrollyFactTranslationMemoryCache?.clear();
  globalThis.__scrollyFactTranslateInFlight?.clear();
  getFactBySlugServerMock.mockReset();
  getFactTranslationsServerMock.mockReset();
  upsertFactTranslationsServerMock.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
  restoreEnv();
});

describe('Gemini model selection and fallback chain', () => {
  test('returns default active chain when no env overrides are set', () => {
    expect(getDefaultGeminiModel()).toBe(DEFAULT_GEMINI_MODEL);
    expect(getGeminiModelCandidates()).toEqual([...GEMINI_FALLBACK_MODELS]);
  });

  test('drops retired gemini-2.0-flash and non-Gemini IDE model names', () => {
    process.env.GEMINI_MODEL = 'gemini-2.0-flash-exp';
    process.env.AI_MODEL_NAME = 'composer-2';

    expect(getDefaultGeminiModel()).toBe(DEFAULT_GEMINI_MODEL);
    const candidates = getGeminiModelCandidates();
    expect(candidates).toEqual([...GEMINI_FALLBACK_MODELS]);
    expect(candidates.some((m) => /2\.0-flash|composer/i.test(m))).toBe(false);
  });

  test('prepends valid custom GEMINI_MODEL and deduplicates fallbacks', () => {
    process.env.GEMINI_MODEL = 'gemini-3.7-pro';
    process.env.AI_MODEL_NAME = 'gemini-3.5-flash-lite';

    expect(getDefaultGeminiModel()).toBe('gemini-3.7-pro');
    expect(getGeminiModelCandidates()).toEqual([
      'gemini-3.7-pro',
      'gemini-3.5-flash-lite',
      'gemini-3.6-flash',
      'gemini-2.5-flash-lite',
    ]);
  });

  test('isGeminiModelNotFound detects 404 and deprecated model messages without matching transient 500s', () => {
    expect(isGeminiModelNotFound(404, '')).toBe(true);
    expect(isGeminiModelNotFound(400, '{"error":{"status":"NOT_FOUND"}}')).toBe(true);
    expect(isGeminiModelNotFound(400, 'models/gemini-2.0-flash is not found')).toBe(true);
    expect(isGeminiModelNotFound(400, 'This model is deprecated')).toBe(true);
    expect(isGeminiModelNotFound(429, 'RESOURCE_EXHAUSTED')).toBe(false);
    expect(isGeminiModelNotFound(500, 'INTERNAL')).toBe(false);
  });
});

describe('POST /api/facts/translate fallback API contract', () => {
  test('falls back to next Gemini candidate when primary model returns 404', async () => {
    process.env.AUTH_SECRET = 'test-offline-translate-auth-secret';
    process.env.GEMINI_API_KEY = 'test-offline-gemini-key';
    getFactBySlugServerMock.mockResolvedValue(SAMPLE_FACT);
    getFactTranslationsServerMock.mockResolvedValue(null);
    upsertFactTranslationsServerMock.mockResolvedValue(true);

    const calledUrls: string[] = [];
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      calledUrls.push(url);
      if (calledUrls.length === 1) {
        return new Response(JSON.stringify({ error: { status: 'NOT_FOUND' } }), {
          status: 404,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      title: 'La Gran Mancha Roja de Júpiter lleva siglos activa',
                      factText: 'Esta enorme tormenta en Júpiter es más ancha que la Tierra.',
                      deepDiveDetail: 'El anticiclón de alta presión se observa desde hace más de 300 años.',
                      tag: 'Espacio',
                      sourceName: 'NASA',
                      quiz: {
                        question: '¿Qué planeta alberga la Gran Mancha Roja?',
                        options: ['Júpiter', 'Marte', 'Venus'],
                        correctIndex: 0,
                        explanation: 'Es una tormenta gigante en la atmósfera de Júpiter.',
                      },
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await translateFactPost(
      new Request('http://localhost:3000/api/facts/translate', {
        method: 'POST',
        headers: {
          authorization: 'Bearer test-offline-translate-auth-secret',
          'content-type': 'application/json',
          host: 'localhost:3000',
          origin: 'http://localhost:3000',
          'x-forwarded-for': '203.0.113.55',
        },
        body: JSON.stringify({ slug: SAMPLE_FACT.slug, targetLang: 'es' }),
      }),
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.targetLang).toBe('es');
    expect(body.translation?.title).toBe('La Gran Mancha Roja de Júpiter lleva siglos activa');
    expect(calledUrls).toHaveLength(2);
    expect(calledUrls[0]).toContain(GEMINI_FALLBACK_MODELS[0]);
    expect(calledUrls[1]).toContain(GEMINI_FALLBACK_MODELS[1]);
    expect(upsertFactTranslationsServerMock).toHaveBeenCalledTimes(1);
  });
});
