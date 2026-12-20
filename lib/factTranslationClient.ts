import type { Language } from '@/i18n/translations';
import type { FeedFactCard, FeedLocalizedContent } from '@/lib/factProjection';
import { normalizeEnabledLanguage, type EnabledLanguageCode } from '@/lib/languages';
import type { FactCard, FactQuizContent, LocalizedContent } from '@/types/fact';

export type TranslatedFactFields = Partial<LocalizedContent> & {
  detail?: string;
  question?: string;
  unit?: string;
};

/**
 * Checks whether a cached or fetched translation payload contains at least a
 * non-empty title and fact summary so partial/corrupted entries are ignored.
 */
export function isValidFactTranslation(value: unknown): value is TranslatedFactFields {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  return (
    typeof rec.title === 'string' &&
    rec.title.trim().length > 0 &&
    typeof rec.factText === 'string' &&
    rec.factText.trim().length > 0
  );
}

/**
 * Client-safe resolver for localized fact card content across all 12 enabled
 * languages without pulling server `node:fs` helpers into client bundles.
 */
export function resolveClientFactContent(
  fact: FeedFactCard | FactCard,
  uiLang: EnabledLanguageCode | Language | string,
  translatedContent?: TranslatedFactFields | null
): FeedLocalizedContent {
  const fallbackBase: FeedLocalizedContent =
    fact.en ??
    fact.tr ?? {
      slug: fact.slug || fact.id,
      title: '',
      factText: '',
      sourceHint: fact.sourceName || '',
    };
  const code = normalizeEnabledLanguage(uiLang) ?? (uiLang === 'en' ? 'en' : 'tr');
  if (code === 'tr' || code === 'en') {
    return fact[code] ?? fallbackBase;
  }

  const base = fallbackBase;
  const inlineCandidate = fact.translations?.[code] as TranslatedFactFields | undefined;
  const override = isValidFactTranslation(translatedContent)
    ? translatedContent
    : isValidFactTranslation(inlineCandidate)
      ? inlineCandidate
      : null;

  if (!override) {
    return base;
  }

  const title = override.title!.trim();
  const teaserTitle = override.teaserTitle?.trim() || title || base.teaserTitle || base.title;
  const factText = override.factText!.trim();
  const deepDiveDetail =
    override.deepDiveDetail?.trim() || override.detail?.trim() || base.deepDiveDetail;
  const tag = override.tag?.trim() || base.tag;
  const sourceHint = override.sourceHint?.trim() || base.sourceHint;
  const sourceName =
    override.sourceName?.trim() ||
    override.sourceHint?.trim() ||
    base.sourceName ||
    fact.sourceName ||
    base.sourceHint;
  const sourceUrl = override.sourceUrl?.trim() || base.sourceUrl || fact.sourceUrl;

  const rawOptions = Array.isArray(override.quiz?.options)
    ? override.quiz!.options
        .map((opt) => (typeof opt === 'string' ? opt.trim() : ''))
        .filter(Boolean)
    : [];
  const baseQuiz = base.quiz;
  let quiz: FactQuizContent | undefined = baseQuiz;
  if (rawOptions.length === 3 || baseQuiz) {
    const options: [string, string, string] | undefined =
      rawOptions.length === 3
        ? [rawOptions[0], rawOptions[1], rawOptions[2]]
        : baseQuiz?.options;
    if (options) {
      const rawIdx = override.quiz?.correctIndex;
      const correctIndex: 0 | 1 | 2 =
        rawIdx === 0 || rawIdx === 1 || rawIdx === 2
          ? rawIdx
          : (baseQuiz?.correctIndex ?? 0);
      quiz = {
        question: override.quiz?.question?.trim() || baseQuiz?.question || '',
        options,
        correctIndex,
        explanation: override.quiz?.explanation?.trim() || baseQuiz?.explanation,
      };
    }
  }

  let guessChallenge = base.guessChallenge;
  if (base.guessChallenge) {
    const rawGuess = override.guessChallenge;
    const rawBinaryOptions =
      base.guessChallenge.type === 'binary' && Array.isArray(rawGuess?.options)
        ? rawGuess!.options
            .map((opt) => (typeof opt === 'string' ? opt.trim() : ''))
            .filter(Boolean)
        : [];
    const resolvedUnit =
      rawGuess?.unit !== undefined
        ? rawGuess.unit
        : override.unit !== undefined && override.unit !== ''
          ? override.unit
          : base.guessChallenge.unit;

    guessChallenge = {
      ...base.guessChallenge,
      ...(rawGuess ?? {}),
      type: base.guessChallenge.type,
      prompt: rawGuess?.prompt?.trim() || override.question?.trim() || base.guessChallenge.prompt,
      ...(resolvedUnit !== undefined ? { unit: resolvedUnit } : {}),
      ...(rawBinaryOptions.length === 2 ? { options: rawBinaryOptions } : {}),
    };
  }

  return {
    slug: override.slug || base.slug,
    title,
    teaserTitle,
    factText,
    ...(deepDiveDetail !== undefined ? { deepDiveDetail } : {}),
    sourceHint,
    sourceName,
    sourceUrl,
    ...(tag ? { tag } : {}),
    ...(quiz ? { quiz } : {}),
    ...(guessChallenge ? { guessChallenge } : {}),
  };
}
