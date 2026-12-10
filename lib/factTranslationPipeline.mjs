/**
 * Shared pure helpers for Scrolly's fact translation pipeline.
 * Mirrors the Gemini prompt, JSON schema, and sanitizer from
 * `app/api/facts/translate/route.ts` and adds strict QA validation.
 */

export const GEMINI_FALLBACK_MODELS = [
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash-lite',
];

export const ENABLED_TRANSLATION_LANGS = [
  { code: 'es', nativeName: 'Español', englishName: 'Spanish', bcp47: 'es-ES', dir: 'ltr' },
  { code: 'de', nativeName: 'Deutsch', englishName: 'German', bcp47: 'de-DE', dir: 'ltr' },
  { code: 'fr', nativeName: 'Français', englishName: 'French', bcp47: 'fr-FR', dir: 'ltr' },
  { code: 'it', nativeName: 'Italiano', englishName: 'Italian', bcp47: 'it-IT', dir: 'ltr' },
  { code: 'pt', nativeName: 'Português', englishName: 'Portuguese', bcp47: 'pt-BR', dir: 'ltr' },
  { code: 'ja', nativeName: '日本語', englishName: 'Japanese', bcp47: 'ja-JP', dir: 'ltr' },
  { code: 'ko', nativeName: '한국어', englishName: 'Korean', bcp47: 'ko-KR', dir: 'ltr' },
  { code: 'ar', nativeName: 'العربية', englishName: 'Arabic', bcp47: 'ar-SA', dir: 'rtl' },
  { code: 'ru', nativeName: 'Русский', englishName: 'Russian', bcp47: 'ru-RU', dir: 'ltr' },
  { code: 'zh', nativeName: '中文', englishName: 'Chinese', bcp47: 'zh-CN', dir: 'ltr' },
];

export const ENABLED_TRANSLATION_LANG_MAP = new Map(
  ENABLED_TRANSLATION_LANGS.map((meta) => [meta.code, meta])
);

export function getGeminiModelCandidates() {
  const candidates = [
    process.env.GEMINI_MODEL,
    process.env.AI_MODEL_NAME,
    ...GEMINI_FALLBACK_MODELS,
  ];
  const seen = new Set();
  const out = [];
  for (const raw of candidates) {
    const clean = String(raw || '').trim();
    if (!clean || /^gemini-2\.0-flash/i.test(clean)) continue;
    if (!seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out.length > 0 ? out : [...GEMINI_FALLBACK_MODELS];
}

export function isGeminiModelNotFound(status, rawText = '') {
  if (status === 404) return true;
  if (status !== 400) return false;
  return /model.*not\s*found|not\s*supported\s*for\s*generateContent/i.test(String(rawText || ''));
}

function stripAsciiControlChars(value, replacement = ' ') {
  let out = '';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      if (replacement) out += replacement;
    } else {
      out += value[i];
    }
  }
  return out;
}

export function sanitizeDisplayText(raw, maxLen, fallback = '') {
  const withoutControls = stripAsciiControlChars(String(raw ?? ''), ' ');
  const clean = withoutControls
    .replace(/[\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
  return clean || fallback;
}

export function extractJsonObject(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return null;
  const cleaned = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {
    const first = cleaned.indexOf('{');
    const last = cleaned.lastIndexOf('}');
    if (first >= 0 && last > first) {
      try {
        const sliced = JSON.parse(cleaned.slice(first, last + 1));
        if (sliced && typeof sliced === 'object' && !Array.isArray(sliced)) {
          return sliced;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function ensureCompleteTranslationShape(payload, fact, canonicalSlug) {
  const source = fact.en;
  const title = String(payload.title || source.title).trim();
  const teaserTitle = String(payload.teaserTitle || title).trim();
  const factText = String(payload.factText || source.factText).trim();
  const deepDiveDetail = String(
    payload.deepDiveDetail || payload.detail || source.deepDiveDetail
  ).trim();
  const tag = String(payload.tag || source.tag || fact.category || '').trim();
  const sourceHint = String(payload.sourceHint || source.sourceHint).trim();
  const sourceName = String(
    payload.sourceName || source.sourceName || fact.sourceName || sourceHint || source.sourceHint
  ).trim();
  const sourceUrl = payload.sourceUrl || source.sourceUrl || fact.sourceUrl;

  const rawOptions = Array.isArray(payload.quiz?.options)
    ? payload.quiz.options
        .map((opt) => String(opt || '').trim())
        .filter(Boolean)
        .slice(0, 3)
    : [];
  const options =
    rawOptions.length === 3 ? [rawOptions[0], rawOptions[1], rawOptions[2]] : source.quiz.options;
  const rawIdx = payload.quiz?.correctIndex;
  const correctIndex =
    rawIdx === 0 || rawIdx === 1 || rawIdx === 2 ? rawIdx : source.quiz.correctIndex;

  const quiz = {
    question: String(payload.quiz?.question || source.quiz.question).trim(),
    options,
    correctIndex,
    explanation: String(payload.quiz?.explanation || source.quiz.explanation || '').trim(),
  };

  let guessChallenge = source.guessChallenge;
  if (source.guessChallenge) {
    const incomingGuess = payload.guessChallenge;
    const prompt = String(
      incomingGuess?.prompt || payload.question || source.guessChallenge.prompt
    ).trim();
    const unit =
      typeof incomingGuess?.unit === 'string'
        ? incomingGuess.unit
        : typeof payload.unit === 'string' && payload.unit.trim().length > 0
          ? payload.unit.trim()
          : source.guessChallenge.unit;
    const binaryOptions =
      source.guessChallenge.type === 'binary' && Array.isArray(incomingGuess?.options)
        ? incomingGuess.options
            .map((opt) => String(opt || '').trim())
            .filter(Boolean)
            .slice(0, 2)
        : undefined;

    guessChallenge = {
      ...source.guessChallenge,
      ...(incomingGuess ?? {}),
      type: source.guessChallenge.type,
      prompt,
      ...(source.guessChallenge.correctValue !== undefined
        ? { correctValue: source.guessChallenge.correctValue }
        : {}),
      ...(source.guessChallenge.min !== undefined ? { min: source.guessChallenge.min } : {}),
      ...(source.guessChallenge.max !== undefined ? { max: source.guessChallenge.max } : {}),
      ...(source.guessChallenge.step !== undefined ? { step: source.guessChallenge.step } : {}),
      ...(source.guessChallenge.correctOptionIndex !== undefined
        ? { correctOptionIndex: source.guessChallenge.correctOptionIndex }
        : {}),
      ...(unit !== undefined ? { unit } : {}),
      ...(binaryOptions && binaryOptions.length === 2 ? { options: binaryOptions } : {}),
    };
  }

  return {
    slug: payload.slug || canonicalSlug,
    title,
    teaserTitle,
    factText,
    deepDiveDetail,
    detail: deepDiveDetail,
    question: String(guessChallenge?.prompt || quiz.question || title).trim(),
    unit: String(guessChallenge?.unit ?? '').trim(),
    tag,
    sourceName,
    sourceHint,
    ...(sourceUrl ? { sourceUrl } : {}),
    quiz,
    ...(guessChallenge ? { guessChallenge } : {}),
  };
}

export function sanitizeTranslatedFactPayload(raw, fact, canonicalSlug) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = fact.en;
  const title = sanitizeDisplayText(raw.title, 180);
  const factText = sanitizeDisplayText(raw.factText, 900);
  if (!title || !factText) return null;

  const teaserTitle = sanitizeDisplayText(raw.teaserTitle, 180) || title;
  const deepDiveDetail =
    sanitizeDisplayText(raw.deepDiveDetail ?? raw.detail, 2400) || source.deepDiveDetail;
  const tag = sanitizeDisplayText(raw.tag, 64) || source.tag || '';
  const sourceHint = sanitizeDisplayText(raw.sourceHint, 160) || source.sourceHint;
  const sourceName =
    sanitizeDisplayText(raw.sourceName, 160) ||
    sourceHint ||
    source.sourceName ||
    fact.sourceName ||
    source.sourceHint;

  const rawQuiz =
    raw.quiz && typeof raw.quiz === 'object' && !Array.isArray(raw.quiz) ? raw.quiz : null;

  const rawOptions = Array.isArray(rawQuiz?.options)
    ? rawQuiz.options
        .map((opt) => sanitizeDisplayText(opt, 180))
        .filter(Boolean)
        .slice(0, 3)
    : [];

  const quizOptions =
    rawOptions.length === 3 ? [rawOptions[0], rawOptions[1], rawOptions[2]] : source.quiz.options;

  const rawCorrectIdx = Number(rawQuiz?.correctIndex);
  const correctIndex =
    rawCorrectIdx === 0 || rawCorrectIdx === 1 || rawCorrectIdx === 2
      ? rawCorrectIdx
      : source.quiz.correctIndex;

  const quiz = {
    question: sanitizeDisplayText(rawQuiz?.question, 260) || source.quiz.question,
    options: quizOptions,
    correctIndex,
    explanation: sanitizeDisplayText(rawQuiz?.explanation, 600) || source.quiz.explanation,
  };

  let guessChallenge = source.guessChallenge;
  if (source.guessChallenge) {
    const rawGuess =
      raw.guessChallenge &&
      typeof raw.guessChallenge === 'object' &&
      !Array.isArray(raw.guessChallenge)
        ? raw.guessChallenge
        : null;
    const translatedPrompt =
      sanitizeDisplayText(rawGuess?.prompt ?? raw.question, 240) || source.guessChallenge.prompt;
    const rawUnitCandidate =
      typeof rawGuess?.unit === 'string'
        ? rawGuess.unit
        : typeof raw.unit === 'string'
          ? raw.unit
          : undefined;
    const translatedUnit =
      typeof rawUnitCandidate === 'string'
        ? sanitizeDisplayText(rawUnitCandidate, 40)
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

  return ensureCompleteTranslationShape(
    {
      slug: canonicalSlug,
      title,
      teaserTitle,
      factText,
      deepDiveDetail,
      sourceHint,
      sourceName,
      sourceUrl: source.sourceUrl || fact.sourceUrl,
      ...(tag ? { tag } : {}),
      quiz,
      ...(guessChallenge ? { guessChallenge } : {}),
    },
    fact,
    canonicalSlug
  );
}

export function buildFactTranslationPrompt(fact, langMeta) {
  const languageLabel = langMeta
    ? `${langMeta.englishName} (${langMeta.nativeName}, BCP-47: ${langMeta.bcp47})`
    : 'target language';

  const systemPrompt = [
    `You are a native-level science & culture editor translating a verified micro-learning card into ${languageLabel}.`,
    'Preserve every scientific number, date, percentage, and entity accurately. Keep the tone crisp, engaging, and natural.',
    'Translate guessChallenge.options when present for binary challenges, and keep unit concise in the target language (preserving standard symbols like °C or % if already symbolic).',
    'Return ONLY a valid JSON object matching this exact schema:',
    '{',
    '  "title": "translated punchy headline",',
    '  "teaserTitle": "short teaser headline",',
    '  "factText": "translated 1-3 sentence micro-fact",',
    '  "deepDiveDetail": "translated deeper explanation",',
    '  "tag": "translated short topic badge (2-3 words)",',
    '  "sourceName": "translated or localized source institution/publication name",',
    '  "sourceHint": "translated source label",',
    '  "quiz": {',
    '    "question": "translated quiz question",',
    '    "options": ["option 0", "option 1", "option 2"],',
    '    "correctIndex": 0,',
    '    "explanation": "translated short quiz explanation"',
    '  },',
    '  "guessChallenge": {',
    '    "prompt": "translated numeric/binary guess prompt",',
    '    "unit": "translated measurement unit",',
    '    "options": ["option 0", "option 1"]',
    '  }',
    '}',
  ].join('\n');

  const sourcePayload = {
    title: fact.en.title,
    teaserTitle: fact.en.teaserTitle || fact.en.title,
    factText: fact.en.factText,
    deepDiveDetail: fact.en.deepDiveDetail,
    tag: fact.en.tag || fact.category,
    sourceName: fact.en.sourceName || fact.sourceName || fact.en.sourceHint,
    sourceHint: fact.en.sourceHint,
    quiz: fact.en.quiz,
    guessChallenge: fact.en.guessChallenge
      ? {
          type: fact.en.guessChallenge.type,
          prompt: fact.en.guessChallenge.prompt,
          unit: fact.en.guessChallenge.unit || '',
          ...(fact.en.guessChallenge.options ? { options: fact.en.guessChallenge.options } : {}),
        }
      : null,
  };

  const userPrompt = `Target language: ${languageLabel}\nSource English card JSON:\n${JSON.stringify(
    sourcePayload
  )}`;

  return { systemPrompt, userPrompt };
}

function normalizeDigitsToAscii(text) {
  return String(text || '')
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[\uFF10-\uFF19]/g, (ch) => String(ch.charCodeAt(0) - 0xff10));
}

function extractNumericTokens(text) {
  const normalized = normalizeDigitsToAscii(text);
  const matches = normalized.match(/\d+(?:[.,\s\u00A0]\d+)*/g) || [];
  const nums = new Set();
  for (const m of matches) {
    const compact = m.replace(/[\s\u00A0]/g, '');
    const digitsOnly = compact.replace(/[.,]/g, '');
    if (digitsOnly) nums.add(digitsOnly);
    // Also support decimal representations like 3.5 / 3,5
    const asDecimal = Number(compact.replace(',', '.'));
    if (Number.isFinite(asDecimal)) {
      nums.add(String(asDecimal));
    }
  }
  return nums;
}

/**
 * Automated QA validation gate for translated fact payloads.
 * Rejects payloads with missing required fields, altered quiz.correctIndex,
 * modified guessChallenge.correctValue, dropped sourceUrl, or numeric mismatch.
 */
export function validateTranslatedFactPayload(translated, fact, rawModelOutput = null) {
  const errors = [];
  if (!translated || typeof translated !== 'object' || Array.isArray(translated)) {
    return { valid: false, errors: ['Translated payload is not an object'] };
  }

  const source = fact?.en;
  if (!source) {
    return { valid: false, errors: ['Source English fact content is missing'] };
  }

  const requiredStringFields = ['title', 'factText', 'deepDiveDetail', 'sourceHint'];
  for (const field of requiredStringFields) {
    if (typeof translated[field] !== 'string' || translated[field].trim().length === 0) {
      errors.push(`Missing or empty required field: ${field}`);
    }
  }

  // Quiz validation
  if (!translated.quiz || typeof translated.quiz !== 'object') {
    errors.push('Missing required field: quiz');
  } else {
    if (
      typeof translated.quiz.question !== 'string' ||
      translated.quiz.question.trim().length === 0
    ) {
      errors.push('Missing or empty required field: quiz.question');
    }
    if (
      !Array.isArray(translated.quiz.options) ||
      translated.quiz.options.length !== 3 ||
      translated.quiz.options.some((opt) => typeof opt !== 'string' || opt.trim().length === 0)
    ) {
      errors.push('quiz.options must be an array of 3 non-empty strings');
    }
    if (translated.quiz.correctIndex !== source.quiz.correctIndex) {
      errors.push(
        `quiz.correctIndex mismatch: expected ${source.quiz.correctIndex}, got ${translated.quiz.correctIndex}`
      );
    }
    if (
      rawModelOutput &&
      rawModelOutput.quiz &&
      rawModelOutput.quiz.correctIndex !== undefined &&
      Number(rawModelOutput.quiz.correctIndex) !== source.quiz.correctIndex
    ) {
      errors.push(
        `Raw model output altered quiz.correctIndex: expected ${source.quiz.correctIndex}, got ${rawModelOutput.quiz.correctIndex}`
      );
    }
  }

  // GuessChallenge validation
  if (source.guessChallenge) {
    const gc = translated.guessChallenge;
    if (!gc || typeof gc !== 'object') {
      errors.push('Missing required field: guessChallenge');
    } else {
      if (gc.type !== source.guessChallenge.type) {
        errors.push(
          `guessChallenge.type mismatch: expected ${source.guessChallenge.type}, got ${gc.type}`
        );
      }
      if (typeof gc.prompt !== 'string' || gc.prompt.trim().length === 0) {
        errors.push('Missing or empty required field: guessChallenge.prompt');
      }
      if (source.guessChallenge.type === 'slider') {
        if (
          typeof source.guessChallenge.correctValue === 'number' &&
          gc.correctValue !== source.guessChallenge.correctValue
        ) {
          errors.push(
            `guessChallenge.correctValue mismatch: expected ${source.guessChallenge.correctValue}, got ${gc.correctValue}`
          );
        }
        if (
          rawModelOutput &&
          rawModelOutput.guessChallenge &&
          rawModelOutput.guessChallenge.correctValue !== undefined &&
          Number(rawModelOutput.guessChallenge.correctValue) !== source.guessChallenge.correctValue
        ) {
          errors.push(
            `Raw model output altered guessChallenge.correctValue: expected ${source.guessChallenge.correctValue}, got ${rawModelOutput.guessChallenge.correctValue}`
          );
        }
        if (
          typeof source.guessChallenge.unit === 'string' &&
          source.guessChallenge.unit.trim().length > 0 &&
          (typeof gc.unit !== 'string' || gc.unit.trim().length === 0)
        ) {
          errors.push('Missing or empty guessChallenge.unit when source defines a unit');
        }
      } else if (source.guessChallenge.type === 'binary') {
        if (
          !Array.isArray(gc.options) ||
          gc.options.length !== 2 ||
          gc.options.some((opt) => typeof opt !== 'string' || opt.trim().length === 0)
        ) {
          errors.push('Binary guessChallenge.options must contain 2 non-empty strings');
        }
        if (gc.correctOptionIndex !== source.guessChallenge.correctOptionIndex) {
          errors.push(
            `guessChallenge.correctOptionIndex mismatch: expected ${source.guessChallenge.correctOptionIndex}, got ${gc.correctOptionIndex}`
          );
        }
      }
    }
  }

  // Source URL preservation
  const expectedSourceUrl = source.sourceUrl || fact.sourceUrl;
  if (expectedSourceUrl) {
    if (
      typeof translated.sourceUrl !== 'string' ||
      translated.sourceUrl.trim() !== expectedSourceUrl.trim()
    ) {
      errors.push(`Dropped or altered sourceUrl: expected ${expectedSourceUrl}`);
    }
  }

  // Numeric parity: if a slider correctValue appears literally in source title/factText,
  // verify it is still represented in translated title/factText/deepDiveDetail.
  if (
    source.guessChallenge?.type === 'slider' &&
    typeof source.guessChallenge.correctValue === 'number'
  ) {
    const val = source.guessChallenge.correctValue;
    const valStr = String(val);
    const valDigits = valStr.replace(/[.,]/g, '');
    const sourceNums = extractNumericTokens(`${source.title} ${source.factText}`);
    if (sourceNums.has(valStr) || sourceNums.has(valDigits)) {
      const targetNums = extractNumericTokens(
        `${translated.title} ${translated.factText} ${translated.deepDiveDetail || ''}`
      );
      if (!targetNums.has(valStr) && !targetNums.has(valDigits)) {
        errors.push(
          `Numeric parity warning: key value ${valStr} from source text not found in translated copy`
        );
      }
    }
  }

  return { valid: errors.length === 0, errors };
}
