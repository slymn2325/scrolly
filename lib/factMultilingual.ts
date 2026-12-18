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

export function getTranslatedFactCountByLang(
  facts: FactCard[]
): Record<EnabledLanguageCode, number> {
  const counts = Object.fromEntries(
    ENABLED_LANG_CODES.map((code) => [code, 0])
  ) as Record<EnabledLanguageCode, number>;

  const seenSlugs = new Set<string>();
  for (const fact of facts) {
    const slug = (fact.slug || fact.en?.slug || fact.tr?.slug || fact.id || '').trim();
    if (!slug || seenSlugs.has(slug)) continue;
    seenSlugs.add(slug);

    for (const code of ENABLED_LANG_CODES) {
      if (hasFactTranslatedContent(fact, code)) {
        counts[code] += 1;
      }
    }
  }
  return counts;
}

export function getIndexableFactLanguages(facts: FactCard[]): EnabledLanguageCode[] {
  const counts = getTranslatedFactCountByLang(facts);
  return ENABLED_LANG_CODES.filter((code) => counts[code] > 0);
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
  const available = ENABLED_LANG_CODES.filter((code) => {
    // /kategori/[slug] is single-page and only reciprocates page 1 of /en/category/[slug].
    if (page > 1 && code === 'tr') return false;
    return hasCategoryTranslatedContent(categoryFacts, code);
  });
  if (available.length < 2) return undefined;

  const map: Record<string, string> = {};
  for (const code of available) {
    map[code] = buildCategoryCanonicalUrlForLang(categorySlug, code, page);
  }
  const xDefault = map.tr ?? map.en ?? Object.values(map)[0];
  if (xDefault) {
    map['x-default'] = xDefault;
  }
  return map;
}

export function getBcp47ForLang(lang: EnabledLanguageCode): string {
  return getLanguageMeta(lang)?.bcp47 ?? (lang === 'tr' ? 'tr-TR' : 'en-US');
}

export function getOgLocaleForLang(lang: EnabledLanguageCode): string {
  return getBcp47ForLang(lang).replace('-', '_');
}

function isCharCountLanguage(lang: EnabledLanguageCode): boolean {
  return lang === 'ja' || lang === 'zh';
}

export function countWords(text: string, lang: EnabledLanguageCode = 'en'): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  if (isCharCountLanguage(lang)) {
    return Array.from(trimmed.replace(/\s+/g, '')).length;
  }
  return trimmed.split(/\s+/).filter(Boolean).length;
}

function normalizeSentenceCompare(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

function splitCleanSentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?])\s+|(?<=[。！？])\s*/u)
    .map((s) => s.trim())
    .filter(Boolean);
}

function clipWordsToRange(
  text: string,
  maxUnits: number,
  lang: EnabledLanguageCode = 'en'
): string {
  const trimmed = text.trim();
  if (isCharCountLanguage(lang)) {
    const chars = Array.from(trimmed.replace(/\s+/g, ''));
    if (chars.length <= maxUnits) return trimmed;
    const sliced = chars
      .slice(0, maxUnits)
      .join('')
      .replace(/[、，,;:\-–—]+$/u, '')
      .trim();
    return /[.!?。！？]$/u.test(sliced) ? sliced : `${sliced}。`;
  }
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length <= maxUnits) return trimmed;
  const sliced = words.slice(0, maxUnits).join(' ').replace(/[,;:\-–—]+$/u, '').trim();
  return /[.!?。！？]$/u.test(sliced) ? sliced : `${sliced}.`;
}

const METRIC_MEASUREMENT_TEMPLATE: Record<EnabledLanguageCode, (formatted: string) => string> = {
  tr: (v) => `Doğrulanmış temel ölçüm: ${v}.`,
  en: (v) => `Verified key measurement: ${v}.`,
  es: (v) => `Medición clave verificada: ${v}.`,
  de: (v) => `Bestätigter Schlüsselwert: ${v}.`,
  fr: (v) => `Mesure clé vérifiée : ${v}.`,
  it: (v) => `Misurazione chiave verificata: ${v}.`,
  pt: (v) => `Medição-chave verificada: ${v}.`,
  ja: (v) => `確認済みの主要な測定値：${v}。`,
  ko: (v) => `검증된 핵심 측정치: ${v}.`,
  ar: (v) => `القياس الرئيسي الموثّق: ${v}.`,
  ru: (v) => `Подтверждённый ключевой показатель: ${v}.`,
  zh: (v) => `经核实的关键数据：${v}。`,
};

const METRIC_OUTCOME_TEMPLATE: Record<EnabledLanguageCode, (answer: string) => string> = {
  tr: (a) => `Doğrulanmış yanıt: ${a}.`,
  en: (a) => `Verified outcome: ${a}.`,
  es: (a) => `Resultado verificado: ${a}.`,
  de: (a) => `Bestätigtes Ergebnis: ${a}.`,
  fr: (a) => `Résultat vérifié : ${a}.`,
  it: (a) => `Risultato verificato: ${a}.`,
  pt: (a) => `Resultado verificado: ${a}.`,
  ja: (a) => `確認済みの結果：${a}。`,
  ko: (a) => `검증된 결과: ${a}.`,
  ar: (a) => `النتيجة الموثّقة: ${a}.`,
  ru: (a) => `Подтверждённый результат: ${a}.`,
  zh: (a) => `经核实的结论：${a}。`,
};

/**
 * Build a 40–60 word (or 80–150 character for CJK `ja`/`zh`) BLUF (Bottom Line
 * Up Front) direct answer summary for GEO and semantic `<article>` rendering
 * using the card's verified prose.
 */
export function buildDirectAnswerSummary(
  content: LocalizedContent,
  lang: EnabledLanguageCode
): string {
  const lead = (content.factText || '').replace(/\s+/g, ' ').trim();
  if (!lead) return '';

  const isCjk = isCharCountLanguage(lang);
  const minTarget = isCjk ? 80 : 40;
  const maxTarget = isCjk ? 150 : 60;
  const clipTarget = isCjk ? 145 : 58;
  const minChunkBudget = isCjk ? 16 : 8;
  const joiner = isCjk ? '' : ' ';

  const leadUnits = countWords(lead, lang);
  if (leadUnits >= minTarget && leadUnits <= maxTarget) {
    return lead;
  }
  if (leadUnits > maxTarget) {
    const sentences = splitCleanSentences(lead);
    let acc = '';
    for (const sentence of sentences) {
      const next = acc ? `${acc}${joiner}${sentence}` : sentence;
      if (countWords(next, lang) > maxTarget) break;
      acc = next;
    }
    if (acc && countWords(acc, lang) >= minTarget) return acc;
    return clipWordsToRange(lead, clipTarget, lang);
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
    const candidate = `${combined}${joiner}${sentence}`.trim();
    const units = countWords(candidate, lang);
    if (units <= maxTarget) {
      combined = candidate;
      seenNorm.add(norm);
      if (units >= minTarget) return combined;
    } else if (countWords(combined, lang) < minTarget) {
      const currentUnits = countWords(combined, lang);
      const remainingBudget = maxTarget - currentUnits;
      if (remainingBudget >= minChunkBudget) {
        const clipped = clipWordsToRange(
          sentence,
          Math.min(remainingBudget, clipTarget - currentUnits),
          lang
        );
        const nextCandidate = `${combined}${joiner}${clipped}`.trim();
        const nextUnits = countWords(nextCandidate, lang);
        if (nextUnits >= minTarget && nextUnits <= maxTarget) {
          return nextCandidate;
        }
      }
    }
  }

  if (countWords(combined, lang) < minTarget && content.guessChallenge) {
    const gc = content.guessChallenge;
    let metricSentence = '';
    if (gc.type === 'slider' && typeof gc.correctValue === 'number') {
      const formatted = gc.unit
        ? formatValueWithUnit(gc.correctValue, gc.unit, lang)
        : String(gc.correctValue);
      const formatter = METRIC_MEASUREMENT_TEMPLATE[lang] ?? METRIC_MEASUREMENT_TEMPLATE.en;
      metricSentence = formatter(formatted);
    } else if (
      gc.type === 'binary' &&
      Array.isArray(gc.options) &&
      typeof gc.correctOptionIndex === 'number'
    ) {
      const ans = gc.options[gc.correctOptionIndex];
      if (ans) {
        const formatter = METRIC_OUTCOME_TEMPLATE[lang] ?? METRIC_OUTCOME_TEMPLATE.en;
        metricSentence = formatter(ans);
      }
    }
    if (metricSentence) {
      const withMetric = `${combined}${joiner}${metricSentence}`.trim();
      if (countWords(withMetric, lang) <= maxTarget) {
        combined = withMetric;
      }
    }
  }

  return countWords(combined, lang) > maxTarget
    ? clipWordsToRange(combined, clipTarget, lang)
    : combined;
}
