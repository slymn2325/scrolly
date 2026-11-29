import { NextResponse } from 'next/server';
import {
  getFactBySlugServer,
  getFactTranslationsServer,
  upsertFactTranslationsServer,
} from '@/lib/db';
import {
  getLanguageMeta,
  normalizeEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import { isSearchOrAiBot } from '@/lib/locale';
import { sanitizeDisplayText } from '@/lib/originPolicy';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import { enforceSameOrigin, readJsonBodyWithLimit } from '@/lib/requestSecurity';
import type { FactCard, LocalizedContent } from '@/types/fact';
import { getFactPrimarySlug } from '@/utils/factsData';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

const LLM_TIMEOUT_MS = 20_000;
const FALLBACK_MODELS = ['gemini-2.5-flash', 'gemini-4-hydrogen', 'gemini-2.5-pro'] as const;

type TranslatedFactPayload = Partial<LocalizedContent>;

declare global {
  var __scrollyFactTranslationMemoryCache: Map<string, TranslatedFactPayload> | undefined;
  var __scrollyFactTranslateInFlight: Map<string, Promise<TranslatedFactPayload | null>> | undefined;
}

function getMemoryTranslationCache(): Map<string, TranslatedFactPayload> {
  if (!globalThis.__scrollyFactTranslationMemoryCache) {
    globalThis.__scrollyFactTranslationMemoryCache = new Map<string, TranslatedFactPayload>();
  }
  return globalThis.__scrollyFactTranslationMemoryCache;
}

function getInFlightTranslateMap(): Map<string, Promise<TranslatedFactPayload | null>> {
  if (!globalThis.__scrollyFactTranslateInFlight) {
    globalThis.__scrollyFactTranslateInFlight = new Map<
      string,
      Promise<TranslatedFactPayload | null>
    >();
  }
  return globalThis.__scrollyFactTranslateInFlight;
}

function getGenerationToken(): string {
  return String(process.env.GEMINI_API_KEY || process.env.AI_API_KEY || '').trim();
}

function extractJsonObject(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  const cleaned = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const parsed = JSON.parse(cleaned) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    const first = cleaned.indexOf('{');
    const last = cleaned.lastIndexOf('}');
    if (first >= 0 && last > first) {
      try {
        const sliced = JSON.parse(cleaned.slice(first, last + 1)) as unknown;
        if (sliced && typeof sliced === 'object' && !Array.isArray(sliced)) {
          return sliced as Record<string, unknown>;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

function isValidCachedTranslation(value: unknown): value is TranslatedFactPayload {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  return (
    typeof rec.title === 'string' &&
    rec.title.trim().length > 0 &&
    typeof rec.factText === 'string' &&
    rec.factText.trim().length > 0
  );
}

function sanitizeTranslatedPayload(
  raw: Record<string, unknown>,
  fact: FactCard,
  canonicalSlug: string
): TranslatedFactPayload | null {
  const source = fact.en;
  const title = sanitizeDisplayText(raw.title, 180);
  const factText = sanitizeDisplayText(raw.factText, 900);
  if (!title || !factText) return null;

  const teaserTitle = sanitizeDisplayText(raw.teaserTitle, 180) || title;
  const deepDiveDetail =
    sanitizeDisplayText(raw.deepDiveDetail, 2400) || source.deepDiveDetail;
  const tag = sanitizeDisplayText(raw.tag, 64) || source.tag;
  const sourceHint = sanitizeDisplayText(raw.sourceHint, 160) || source.sourceHint;

  const rawQuiz =
    raw.quiz && typeof raw.quiz === 'object' && !Array.isArray(raw.quiz)
      ? (raw.quiz as Record<string, unknown>)
      : null;

  const rawOptions = Array.isArray(rawQuiz?.options)
    ? rawQuiz.options
        .map((opt) => sanitizeDisplayText(opt, 180))
        .filter(Boolean)
        .slice(0, 3)
    : [];

  const quizOptions: [string, string, string] =
    rawOptions.length === 3
      ? [rawOptions[0], rawOptions[1], rawOptions[2]]
      : source.quiz.options;

  const rawCorrectIdx = Number(rawQuiz?.correctIndex);
  const correctIndex: 0 | 1 | 2 =
    rawCorrectIdx === 0 || rawCorrectIdx === 1 || rawCorrectIdx === 2
      ? rawCorrectIdx
      : source.quiz.correctIndex;

  const quiz = {
    question: sanitizeDisplayText(rawQuiz?.question, 260) || source.quiz.question,
    options: quizOptions,
    correctIndex,
    explanation:
      sanitizeDisplayText(rawQuiz?.explanation, 600) || source.quiz.explanation,
  };

  let guessChallenge = source.guessChallenge;
  if (source.guessChallenge) {
    const rawGuess =
      raw.guessChallenge &&
      typeof raw.guessChallenge === 'object' &&
      !Array.isArray(raw.guessChallenge)
        ? (raw.guessChallenge as Record<string, unknown>)
        : null;
    const translatedPrompt =
      sanitizeDisplayText(rawGuess?.prompt, 240) || source.guessChallenge.prompt;
    const translatedUnit =
      typeof rawGuess?.unit === 'string'
        ? sanitizeDisplayText(rawGuess.unit, 40)
        : source.guessChallenge.unit;
    const translatedBinaryOptions =
      source.guessChallenge.type === 'binary' && Array.isArray(rawGuess?.options)
        ? rawGuess.options
            .map((opt) => sanitizeDisplayText(opt, 80))
            .filter(Boolean)
            .slice(0, 2)
        : undefined;

    guessChallenge = {
      ...source.guessChallenge,
      prompt: translatedPrompt,
      ...(translatedUnit !== undefined ? { unit: translatedUnit } : {}),
      ...(translatedBinaryOptions && translatedBinaryOptions.length === 2
        ? { options: translatedBinaryOptions }
        : {}),
    };
  }

  return {
    slug: canonicalSlug,
    title,
    teaserTitle,
    factText,
    deepDiveDetail,
    sourceHint,
    sourceName: source.sourceName || fact.sourceName || source.sourceHint,
    sourceUrl: source.sourceUrl || fact.sourceUrl,
    ...(tag ? { tag } : {}),
    quiz,
    ...(guessChallenge ? { guessChallenge } : {}),
  };
}

async function translateFactViaGemini(
  fact: FactCard,
  targetLang: EnabledLanguageCode,
  canonicalSlug: string,
  token: string
): Promise<TranslatedFactPayload | null> {
  const meta = getLanguageMeta(targetLang);
  const languageLabel = meta
    ? `${meta.englishName} (${meta.nativeName}, BCP-47: ${meta.bcp47})`
    : targetLang;

  const systemPrompt = [
    `You are a native-level science & culture editor translating a verified micro-learning card into ${languageLabel}.`,
    'Preserve every scientific number, date, percentage, and entity accurately. Keep the tone crisp, engaging, and natural.',
    'Return ONLY a valid JSON object matching this exact schema:',
    '{',
    '  "title": "translated punchy headline",',
    '  "teaserTitle": "short teaser headline",',
    '  "factText": "translated 1-3 sentence micro-fact",',
    '  "deepDiveDetail": "translated deeper explanation",',
    '  "tag": "translated short topic badge (2-3 words)",',
    '  "sourceHint": "translated source label",',
    '  "quiz": {',
    '    "question": "translated quiz question",',
    '    "options": ["option 0", "option 1", "option 2"],',
    '    "correctIndex": 0,',
    '    "explanation": "translated short quiz explanation"',
    '  },',
    '  "guessChallenge": {',
    '    "prompt": "translated numeric/binary guess prompt",',
    '    "unit": "translated measurement unit"',
    '  }',
    '}',
  ].join('\n');

  const sourcePayload = {
    title: fact.en.title,
    teaserTitle: fact.en.teaserTitle || fact.en.title,
    factText: fact.en.factText,
    deepDiveDetail: fact.en.deepDiveDetail,
    tag: fact.en.tag || fact.category,
    sourceHint: fact.en.sourceHint,
    quiz: fact.en.quiz,
    guessChallenge: fact.en.guessChallenge
      ? {
          type: fact.en.guessChallenge.type,
          prompt: fact.en.guessChallenge.prompt,
          unit: fact.en.guessChallenge.unit || '',
          options: fact.en.guessChallenge.options,
        }
      : null,
  };

  const userPrompt = `Target language: ${languageLabel}\nSource English card JSON:\n${JSON.stringify(
    sourcePayload
  )}`;

  const customEndpoint = String(process.env.AI_MODELS_ENDPOINT || '').trim();
  const preferredModel = String(process.env.AI_MODEL_NAME || '').trim();
  const modelCandidates = Array.from(
    new Set([preferredModel, ...FALLBACK_MODELS].filter(Boolean))
  );

  for (const modelName of modelCandidates) {
    try {
      let contentText = '';
      if (customEndpoint) {
        const res = await fetch(customEndpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
          body: JSON.stringify({
            model: modelName,
            response_format: { type: 'json_object' },
            temperature: 0.25,
            max_tokens: 2048,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
          }),
        });
        if (!res.ok) continue;
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        contentText = json?.choices?.[0]?.message?.content || '';
      } else {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          modelName
        )}:generateContent`;
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'x-goog-api-key': token,
          },
          signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
            generationConfig: {
              temperature: 0.25,
              maxOutputTokens: 2048,
              responseMimeType: 'application/json',
            },
          }),
        });
        if (!res.ok) continue;
        const json = (await res.json()) as {
          candidates?: Array<{
            content?: { parts?: Array<{ text?: string; thought?: boolean }> };
          }>;
        };
        const parts = json?.candidates?.[0]?.content?.parts ?? [];
        contentText = parts
          .filter((p) => !p.thought && typeof p.text === 'string')
          .map((p) => String(p.text))
          .join('\n')
          .trim();
      }

      const parsed = extractJsonObject(contentText);
      if (!parsed) continue;
      const sanitized = sanitizeTranslatedPayload(parsed, fact, canonicalSlug);
      if (sanitized) return sanitized;
    } catch {
      continue;
    }
  }

  return null;
}

export async function POST(request: Request) {
  if (isSearchOrAiBot(request.headers.get('user-agent'))) {
    return NextResponse.json(
      { ok: false, error: 'bot_forbidden' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const originErr = enforceSameOrigin(request);
  if (originErr) return originErr;

  const ip = extractClientIp(request);
  const rl = checkRateLimit(`facts_translate:${ip}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 16 * 1024);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status, headers: NO_STORE_HEADERS }
    );
  }

  const body = parsed.data;
  const slug = typeof body.slug === 'string' ? body.slug.trim().slice(0, 160) : '';
  if (!slug) {
    return NextResponse.json(
      { ok: false, error: 'missing_slug' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const targetLang = normalizeEnabledLanguage(body.targetLang);
  if (!targetLang) {
    return NextResponse.json(
      { ok: false, error: 'unsupported_target_lang' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const fact = await getFactBySlugServer(slug);
    if (!fact) {
      return NextResponse.json(
        { ok: false, error: 'fact_not_found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const canonicalSlug = fact.slug || getFactPrimarySlug(fact);
    if (targetLang === 'tr' || targetLang === 'en') {
      return NextResponse.json(
        {
          ok: true,
          slug: canonicalSlug,
          targetLang,
          cached: true,
          persisted: true,
          translation: fact[targetLang],
        },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    const cacheKey = `${canonicalSlug}::${targetLang}`;
    const dbTranslations =
      (await getFactTranslationsServer(canonicalSlug)) ||
      (canonicalSlug !== slug ? await getFactTranslationsServer(slug) : null);
    const dbCandidate = dbTranslations?.[targetLang];
    if (isValidCachedTranslation(dbCandidate)) {
      getMemoryTranslationCache().set(cacheKey, dbCandidate);
      return NextResponse.json(
        {
          ok: true,
          slug: canonicalSlug,
          targetLang,
          cached: true,
          persisted: true,
          translation: dbCandidate,
        },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    const inlineCandidate = fact.translations?.[targetLang];
    if (isValidCachedTranslation(inlineCandidate)) {
      getMemoryTranslationCache().set(cacheKey, inlineCandidate);
      return NextResponse.json(
        {
          ok: true,
          slug: canonicalSlug,
          targetLang,
          cached: true,
          persisted: true,
          translation: inlineCandidate,
        },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    const memCandidate = getMemoryTranslationCache().get(cacheKey);
    if (isValidCachedTranslation(memCandidate)) {
      return NextResponse.json(
        {
          ok: true,
          slug: canonicalSlug,
          targetLang,
          cached: true,
          persisted: false,
          translation: memCandidate,
        },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    const token = getGenerationToken();
    if (!token) {
      return NextResponse.json(
        {
          ok: false,
          error: 'gemini_not_configured',
          slug: canonicalSlug,
          targetLang,
          fallback: fact.en,
        },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }

    const inFlightMap = getInFlightTranslateMap();
    let pending = inFlightMap.get(cacheKey);
    if (!pending) {
      pending = translateFactViaGemini(fact, targetLang, canonicalSlug, token).finally(() => {
        inFlightMap.delete(cacheKey);
      });
      inFlightMap.set(cacheKey, pending);
    }

    const translated = await pending;
    if (!translated) {
      return NextResponse.json(
        {
          ok: false,
          error: 'translation_failed',
          slug: canonicalSlug,
          targetLang,
          fallback: fact.en,
        },
        { status: 502, headers: NO_STORE_HEADERS }
      );
    }

    getMemoryTranslationCache().set(cacheKey, translated);
    let persisted = await upsertFactTranslationsServer(canonicalSlug, {
      [targetLang]: translated,
    });
    if (!persisted && slug !== canonicalSlug) {
      persisted = await upsertFactTranslationsServer(slug, {
        [targetLang]: translated,
      });
    }

    return NextResponse.json(
      {
        ok: true,
        slug: canonicalSlug,
        targetLang,
        cached: false,
        persisted,
        translation: translated,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[POST /api/facts/translate] Error:', err);
    return NextResponse.json(
      { ok: false, error: 'translate_unavailable' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
