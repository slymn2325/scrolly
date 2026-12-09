import fs from 'node:fs';
import path from 'node:path';
import type { UiStrings } from '@/i18n/lazyLoader';
import { translations } from '@/i18n/translations';
import { formatValueWithUnit } from '@/lib/formatUnit';
import {
  ENABLED_LANG_CODES,
  getLanguageMeta,
  type EnabledLanguageCode,
} from '@/lib/languages';
import type { FactCard, LocalizedContent } from '@/types/fact';
import { factHasLocale } from '@/utils/factsData';
import { categoryIdToTurkishSlug, getTurkishFactSlug } from '@/utils/turkishSeo';

export const CANONICAL_ORIGIN = 'https://scrolly.live';

const serverUiStringsCache = new Map<EnabledLanguageCode, UiStrings>([
  ['tr', translations.tr as UiStrings],
  ['en', translations.en as UiStrings],
]);

/** Load localized UI strings on the server with English fallback. */
export function getUiStringsSyncServer(lang: EnabledLanguageCode): UiStrings {
  const cached = serverUiStringsCache.get(lang);
  if (cached) return cached;

  const base: Record<string, string> = { ...(translations.en as Record<string, string>) };
  try {
    const filePath = path.join(process.cwd(), 'i18n', 'locales', `${lang}.json`);
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, unknown>;
      for (const key of Object.keys(base)) {
        const val = parsed[key];
        if (typeof val === 'string' && val.trim().length > 0) {
          base[key] = val;
        }
      }
    }
  } catch (err) {
    console.warn(`[lib/factMultilingual] Failed to load locale JSON for ${lang}:`, err);
  }

  const typed = base as UiStrings;
  serverUiStringsCache.set(lang, typed);
  return typed;
}

export function isLocalizedContentReady(
  value: Partial<LocalizedContent> | null | undefined
): value is Partial<LocalizedContent> & { title: string; factText: string } {
  return Boolean(
    value &&
      typeof value.title === 'string' &&
      value.title.trim().length > 0 &&
      typeof value.factText === 'string' &&
      value.factText.trim().length > 0
  );
}

/**
 * Thin-content guard: returns true only when a fact has real, non-empty
 * localized copy for the requested enabled language.
 */
export function hasFactTranslatedContent(
  fact: FactCard,
  lang: EnabledLanguageCode
): boolean {
  if (lang === 'tr' || lang === 'en') {
    return factHasLocale(fact, lang);
  }
  return isLocalizedContentReady(fact.translations?.[lang]);
}

export function getEnabledTranslatedLangsForFact(
  fact: FactCard
): EnabledLanguageCode[] {
  return ENABLED_LANG_CODES.filter((code) => hasFactTranslatedContent(fact, code));
}

export function buildFactPathForLang(
  primarySlug: string,
  lang: EnabledLanguageCode,
  kartSlug?: string
): string {
  if (lang === 'tr') {
    const cleanKartSlug = encodeURIComponent(String(kartSlug || primarySlug || '').trim());
    return `/kart/${cleanKartSlug}`;
  }
  const cleanSlug = encodeURIComponent(String(primarySlug || '').trim());
  if (lang === 'en') return `/en/fact/${cleanSlug}`;
  return `/${lang}/fact/${cleanSlug}`;
}

export function buildFactCanonicalUrlForLang(
  primarySlug: string,
  lang: EnabledLanguageCode,
  kartSlug?: string
): string {
  return `${CANONICAL_ORIGIN}${buildFactPathForLang(primarySlug, lang, kartSlug)}`;
}

/**
 * Thin-content-guarded hreflang map for a fact card: only includes enabled
 * languages that actually have translated content for this fact.
 */
export function buildThinGuardedFactHreflang(
  fact: FactCard,
  primarySlug: string,
  kartSlug?: string
): Record<string, string> | undefined {
  const available = getEnabledTranslatedLangsForFact(fact);
  if (available.length < 2) return undefined;

  const resolvedKartSlug = kartSlug || getTurkishFactSlug(fact);
  const map: Record<string, string> = {};
  for (const code of available) {
    map[code] = buildFactCanonicalUrlForLang(primarySlug, code, resolvedKartSlug);
  }
  const xDefault = map.tr ?? map.en;
  if (xDefault) {
    map['x-default'] = xDefault;
  }
  return map;
}

export function resolveFactLocalizedContent(
  fact: FactCard,
  lang: EnabledLanguageCode,
  primarySlug: string
): {
  content: LocalizedContent;
  isTranslated: boolean;
  effectiveLang: EnabledLanguageCode;
} {
  if (lang === 'tr' || lang === 'en') {
    return {
      content: fact[lang],
      isTranslated: factHasLocale(fact, lang),
      effectiveLang: lang,
    };
  }

  const candidate = fact.translations?.[lang];
  if (!isLocalizedContentReady(candidate)) {
    return {
      content: fact.en,
      isTranslated: false,
      effectiveLang: 'en',
    };
  }

  const base = fact.en;
  const quizValid =
    candidate.quiz &&
    typeof candidate.quiz.question === 'string' &&
    candidate.quiz.question.trim().length > 0 &&
    Array.isArray(candidate.quiz.options) &&
    candidate.quiz.options.length === 3;

  return {
    content: {
      ...base,
      ...candidate,
      slug: primarySlug,
      title: candidate.title.trim(),
      factText: candidate.factText.trim(),
      deepDiveDetail: candidate.deepDiveDetail?.trim() || base.deepDiveDetail,
      sourceHint: candidate.sourceHint?.trim() || base.sourceHint,
      sourceName: candidate.sourceName?.trim() || base.sourceName || fact.sourceName,
      sourceUrl: candidate.sourceUrl?.trim() || base.sourceUrl || fact.sourceUrl,
      quiz: quizValid ? candidate.quiz! : base.quiz,
      guessChallenge: candidate.guessChallenge ?? base.guessChallenge,
    },
    isTranslated: true,
    effectiveLang: lang,
  };
}

/**
 * Thin-content guard for category archives: a non-TR/EN language is considered
 * translated only if at least one fact in that category has real translated content.
 */
export function hasCategoryTranslatedContent(
  categoryFacts: FactCard[],
  lang: EnabledLanguageCode
): boolean {
  if (categoryFacts.length === 0) return false;
  return categoryFacts.some((fact) => hasFactTranslatedContent(fact, lang));
}

export function buildCategoryPathForLang(
  categorySlug: string,
  lang: EnabledLanguageCode,
  page = 1
): string {
  if (lang === 'tr') {
    const turkishSlug = categoryIdToTurkishSlug(categorySlug);
    return `/kategori/${encodeURIComponent(turkishSlug)}`;
  }
  const cleanSlug = encodeURIComponent(String(categorySlug || '').trim());
  const base =
    lang === 'en'
      ? `/en/category/${cleanSlug}`
      : `/${lang}/category/${cleanSlug}`;
  return page > 1 ? `${base}?page=${page}` : base;
}

export function buildCategoryCanonicalUrlForLang(
  categorySlug: string,
  lang: EnabledLanguageCode,
  page = 1
): string {
  return `${CANONICAL_ORIGIN}${buildCategoryPathForLang(categorySlug, lang, page)}`;
}

export function buildThinGuardedCategoryHreflang(
  categoryFacts: FactCard[],
  categorySlug: string,
  page = 1
): Record<string, string> | undefined {
  const available = ENABLED_LANG_CODES.filter((code) =>
    hasCategoryTranslatedContent(categoryFacts, code)
  );
  if (available.length < 2) return undefined;

  const map: Record<string, string> = {};
  for (const code of available) {
    map[code] = buildCategoryCanonicalUrlForLang(categorySlug, code, page);
  }
  const xDefault = map.tr ?? map.en;
  if (xDefault) {
    map['x-default'] = xDefault;
  }
  return map;
}

export const MIN_HOME_TRANSLATED_FACTS = 3;

/**
 * Thin-content guard for localized homepages: Turkish and English are always
 * ready; other enabled locales require at least MIN_HOME_TRANSLATED_FACTS
 * server-side translated fact cards before being indexed or listed in sitemaps.
 */
export function hasHomeTranslatedContent(
  facts: FactCard[],
  lang: EnabledLanguageCode
): boolean {
  if (lang === 'tr' || lang === 'en') return true;
  let translatedCount = 0;
  for (const fact of facts) {
    if (hasFactTranslatedContent(fact, lang)) {
      translatedCount += 1;
      if (translatedCount >= MIN_HOME_TRANSLATED_FACTS) return true;
    }
  }
  return false;
}

export function buildHomePathForLang(lang: EnabledLanguageCode): string {
  return lang === 'tr' ? '/' : `/${lang}`;
}

export function buildHomeCanonicalUrlForLang(lang: EnabledLanguageCode): string {
  return lang === 'tr' ? CANONICAL_ORIGIN : `${CANONICAL_ORIGIN}/${lang}`;
}

export function buildThinGuardedHomeHreflang(
  facts: FactCard[]
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const code of ENABLED_LANG_CODES) {
    if (hasHomeTranslatedContent(facts, code)) {
      map[code] = buildHomeCanonicalUrlForLang(code);
    }
  }
  map['x-default'] = CANONICAL_ORIGIN;
  return map;
}

export function getBcp47ForLang(lang: EnabledLanguageCode): string {
  return getLanguageMeta(lang)?.bcp47 ?? (lang === 'tr' ? 'tr-TR' : 'en-US');
}

export function getOgLocaleForLang(lang: EnabledLanguageCode): string {
  return getBcp47ForLang(lang).replace('-', '_');
}

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function normalizeSentenceCompare(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

function splitCleanSentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?。！？])\s+/u)
    .map((s) => s.trim())
    .filter(Boolean);
}

function clipWordsToRange(text: string, maxWords: number): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return text.trim();
  const sliced = words.slice(0, maxWords).join(' ').replace(/[,;:\-–—]+$/u, '').trim();
  return /[.!?。！？]$/u.test(sliced) ? sliced : `${sliced}.`;
}

/**
 * Build a 40–60 word BLUF (Bottom Line Up Front) direct answer summary for GEO
 * and semantic `<article>` rendering using the card's verified prose.
 */
export function buildDirectAnswerSummary(
  content: LocalizedContent,
  lang: EnabledLanguageCode
): string {
  const lead = (content.factText || '').replace(/\s+/g, ' ').trim();
  if (!lead) return '';

  const leadWords = countWords(lead);
  if (leadWords >= 40 && leadWords <= 60) {
    return lead;
  }
  if (leadWords > 60) {
    const sentences = splitCleanSentences(lead);
    let acc = '';
    for (const sentence of sentences) {
      const next = acc ? `${acc} ${sentence}` : sentence;
      if (countWords(next) > 60) break;
      acc = next;
    }
    if (acc && countWords(acc) >= 40) return acc;
    return clipWordsToRange(lead, 58);
  }

  let combined = lead;
  const seenNorm = new Set<string>([normalizeSentenceCompare(lead)]);
  const extraPools = [
    ...splitCleanSentences(content.deepDiveDetail || ''),
    ...splitCleanSentences(content.quiz?.explanation || ''),
  ];

  for (const sentence of extraPools) {
    const norm = normalizeSentenceCompare(sentence);
    if (!norm || seenNorm.has(norm) || normalizeSentenceCompare(combined).includes(norm)) {
      continue;
    }
    const candidate = `${combined} ${sentence}`.trim();
    const words = countWords(candidate);
    if (words <= 60) {
      combined = candidate;
      seenNorm.add(norm);
      if (words >= 40) return combined;
    } else if (countWords(combined) < 40) {
      const remainingBudget = 60 - countWords(combined);
      if (remainingBudget >= 8) {
        const clipped = clipWordsToRange(sentence, Math.min(remainingBudget, 58 - countWords(combined)));
        const nextCandidate = `${combined} ${clipped}`.trim();
        if (countWords(nextCandidate) >= 40 && countWords(nextCandidate) <= 60) {
          return nextCandidate;
        }
      }
    }
  }

  if (countWords(combined) < 40 && content.guessChallenge) {
    const gc = content.guessChallenge;
    let metricSentence = '';
    if (gc.type === 'slider' && typeof gc.correctValue === 'number') {
      const formatted = gc.unit
        ? formatValueWithUnit(gc.correctValue, gc.unit, lang === 'tr' ? 'tr' : 'en')
        : String(gc.correctValue);
      metricSentence =
        lang === 'tr'
          ? `Doğrulanmış temel ölçüm: ${formatted}.`
          : `Verified key measurement: ${formatted}.`;
    } else if (
      gc.type === 'binary' &&
      Array.isArray(gc.options) &&
      typeof gc.correctOptionIndex === 'number'
    ) {
      const ans = gc.options[gc.correctOptionIndex];
      if (ans) {
        metricSentence =
          lang === 'tr'
            ? `Doğrulanmış yanıt: ${ans}.`
            : `Verified outcome: ${ans}.`;
      }
    }
    if (metricSentence) {
      const withMetric = `${combined} ${metricSentence}`.trim();
      if (countWords(withMetric) <= 60) {
        combined = withMetric;
      }
    }
  }

  return countWords(combined) > 60 ? clipWordsToRange(combined, 58) : combined;
}
