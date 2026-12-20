import type { Language } from '@/i18n/translations';
import duplicateSlugToKeeper from '@/lib/duplicateSlugs.json';
import type { FeedFactCard } from '@/lib/factProjection';
import { normalizeEnabledLanguage, type EnabledLanguageCode } from '@/lib/languages';
import type { CategoryId, FactCard, FactQuizContent, GuessChallenge, LocalizedContent } from '@/types/fact';

const RETIRED_DUPLICATE_SLUGS = new Set(Object.keys(duplicateSlugToKeeper));

export type { FactCard, FactQuizContent, GuessChallenge, LocalizedContent };
export type FactCardData = FactCard;
export type FactQuizItem = FactQuizContent;

function buildFallbackGuessChallenge(
  factId: string,
  localized: LocalizedContent
): GuessChallenge {
  if (localized.guessChallenge) {
    return localized.guessChallenge;
  }

  const { quiz } = localized;
  const correctOpt = quiz.options[quiz.correctIndex] ?? quiz.options[0];
  const distractorIdx = quiz.correctIndex === 0 ? 1 : 0;
  const distractorOpt = quiz.options[distractorIdx] ?? quiz.options[1];

  let hash = 0;
  for (let i = 0; i < factId.length; i += 1) {
    hash += factId.charCodeAt(i);
  }
  const putCorrectFirst = hash % 2 === 0;

  return {
    type: 'binary',
    prompt: quiz.question,
    options: putCorrectFirst ? [correctOpt, distractorOpt] : [distractorOpt, correctOpt],
    correctOptionIndex: putCorrectFirst ? 0 : 1,
  };
}

export function enrichFactWithGuessChallenge(fact: FactCard): FactCard {
  return {
    ...fact,
    tr: {
      ...fact.tr,
      guessChallenge: buildFallbackGuessChallenge(`${fact.id}-tr`, fact.tr),
    },
    en: {
      ...fact.en,
      guessChallenge: buildFallbackGuessChallenge(`${fact.id}-en`, fact.en),
    },
  };
}

export const ROUND_ROBIN_CATEGORY_ORDER: CategoryId[] = [
  'space',
  'nature',
  'history',
  'human_body',
  'science',
  'records',
  'statistics',
  'psychology',
  'tech_ai',
  'economics',
  'art_design',
  'philosophy',
  'food_science',
  'geography',
  'mythology',
  'etymology',
  'everyday_physics',
];

/**
 * Interleaves facts in strict Round-Robin order across categories
 * (`space` -> `nature` -> `history` -> `human_body` -> `science` -> `records`)
 * so consecutive cards never repeat the same category back-to-back while multiple
 * categories have remaining items.
 */
export function interleaveFactsByCategory<T extends FeedFactCard | FactCard>(facts: T[]): T[] {
  const buckets = new Map<CategoryId, T[]>();
  for (const cat of ROUND_ROBIN_CATEGORY_ORDER) {
    buckets.set(cat, []);
  }
  const extra: T[] = [];

  for (const fact of facts) {
    const bucket = buckets.get(fact.category);
    if (bucket) {
      bucket.push(fact);
    } else {
      extra.push(fact);
    }
  }

  const result: T[] = [];
  let maxLen = 0;
  for (const list of buckets.values()) {
    if (list.length > maxLen) maxLen = list.length;
  }

  for (let i = 0; i < maxLen; i += 1) {
    for (const cat of ROUND_ROBIN_CATEGORY_ORDER) {
      const list = buckets.get(cat);
      if (list && i < list.length) {
        result.push(list[i]);
      }
    }
  }

  if (extra.length > 0) {
    result.push(...extra);
  }
  return result;
}

export const CATEGORY_ROUTE_SLUGS = [
  'space',
  'nature',
  'science',
  'history',
  'human-body',
  'records',
  'statistics',
  'psychology',
  'tech-ai',
  'economics',
  'art-design',
  'philosophy',
  'food-science',
  'geography',
  'mythology',
  'etymology',
  'everyday-physics',
] as const;

export type CategoryRouteSlug = (typeof CATEGORY_ROUTE_SLUGS)[number];

export function categoryRouteSlugToId(routeSlug: string): CategoryId | null {
  const normalized = routeSlug.trim().toLowerCase();
  switch (normalized) {
    case 'space':
      return 'space';
    case 'nature':
      return 'nature';
    case 'science':
      return 'science';
    case 'history':
      return 'history';
    case 'human-body':
    case 'human_body':
      return 'human_body';
    case 'records':
    case 'weird_records':
    case 'weird-records':
      return 'records';
    case 'statistics':
    case 'istatistik':
      return 'statistics';
    case 'psychology':
      return 'psychology';
    case 'tech-ai':
    case 'tech_ai':
      return 'tech_ai';
    case 'economics':
      return 'economics';
    case 'art-design':
    case 'art_design':
      return 'art_design';
    case 'philosophy':
      return 'philosophy';
    case 'food-science':
    case 'food_science':
      return 'food_science';
    case 'geography':
      return 'geography';
    case 'mythology':
      return 'mythology';
    case 'etymology':
      return 'etymology';
    case 'everyday-physics':
    case 'everyday_physics':
      return 'everyday_physics';
    default:
      return null;
  }
}

export function categoryIdToRouteSlug(category: CategoryId | string): CategoryRouteSlug {
  switch (category) {
    case 'human_body':
    case 'human-body':
      return 'human-body';
    case 'tech_ai':
    case 'tech-ai':
      return 'tech-ai';
    case 'art_design':
    case 'art-design':
      return 'art-design';
    case 'food_science':
    case 'food-science':
      return 'food-science';
    case 'everyday_physics':
    case 'everyday-physics':
      return 'everyday-physics';
    case 'space':
    case 'nature':
    case 'science':
    case 'history':
    case 'records':
    case 'statistics':
    case 'psychology':
    case 'economics':
    case 'philosophy':
    case 'geography':
    case 'mythology':
    case 'etymology':
      return category;
    default:
      return 'science';
  }
}

export function getFactPrimarySlug(
  fact: Pick<FeedFactCard, 'id' | 'slug' | 'tr' | 'en'>
): string {
  return fact.slug || fact.en?.slug || fact.tr?.slug || fact.id;
}

export function matchesFactSlug(
  fact: Pick<FeedFactCard, 'id' | 'slug' | 'tr' | 'en'>,
  slugOrId: string | null | undefined
): boolean {
  if (!slugOrId) return false;
  return (
    fact.id === slugOrId ||
    fact.slug === slugOrId ||
    fact.tr?.slug === slugOrId ||
    fact.en?.slug === slugOrId
  );
}

export function isRetiredDuplicateSlug(slug: string): boolean {
  return RETIRED_DUPLICATE_SLUGS.has(slug);
}

export function isRetiredDuplicateFact(
  fact: Pick<FeedFactCard, 'id' | 'slug' | 'tr' | 'en'>
): boolean {
  return isRetiredDuplicateSlug(getFactPrimarySlug(fact));
}

export function factHasLocale(fact: FeedFactCard | FactCard, lang: 'tr' | 'en'): boolean {
  const content = fact[lang];
  return Boolean(
    content &&
      content.title?.trim() &&
      content.factText?.trim() &&
      content.slug?.trim() &&
      content.quiz?.question &&
      content.quiz.options?.length === 3
  );
}

import { getTurkishCategoryHref, getTurkishFactHref } from '@/utils/turkishSeo';

export function factHreflangLanguages(
  fact: FactCard,
  primarySlug: string
): Record<string, string> | undefined {
  if (!factHasLocale(fact, 'tr') || !factHasLocale(fact, 'en')) return undefined;
  const trUrl = `https://scrolly.live${getTurkishFactHref(fact)}`;
  const enUrl = `https://scrolly.live${buildFactHref(primarySlug, 'en')}`;
  return {
    tr: trUrl,
    en: enUrl,
    'x-default': trUrl,
  };
}

export function buildFactHref(slug: string, lang?: string, kartSlug?: string): string {
  const safeLang: EnabledLanguageCode = normalizeEnabledLanguage(lang) ?? 'tr';
  if (safeLang === 'tr') {
    const cleanKartSlug = encodeURIComponent(String(kartSlug || slug || '').trim());
    return `/kart/${cleanKartSlug}`;
  }
  const cleanSlug = encodeURIComponent(String(slug || '').trim());
  if (safeLang === 'en') return `/en/fact/${cleanSlug}`;
  return `/${safeLang}/fact/${cleanSlug}`;
}

export function buildCategoryHref(slug: string, lang?: string): string {
  const safeLang: EnabledLanguageCode = normalizeEnabledLanguage(lang) ?? 'tr';
  if (safeLang === 'tr') {
    return getTurkishCategoryHref(slug);
  }
  const cleanSlug = encodeURIComponent(String(slug || '').trim());
  if (safeLang === 'en') return `/en/category/${cleanSlug}`;
  return `/${safeLang}/category/${cleanSlug}`;
}

export function getFactUrl(
  fact: Pick<FeedFactCard, 'id' | 'slug' | 'tr' | 'en'>,
  lang?: Language | EnabledLanguageCode
): string {
  const safeLang: EnabledLanguageCode = normalizeEnabledLanguage(lang) ?? 'tr';
  if (safeLang === 'tr') {
    return getTurkishFactHref(fact);
  }
  return buildFactHref(getFactPrimarySlug(fact), safeLang);
}

export function getRelatedFactsFromPool<T extends FeedFactCard | FactCard>(
  fact: FeedFactCard | FactCard,
  pool: T[],
  limit = 4,
  sameCategoryOnly = false
): T[] {
  const targetSlug = getFactPrimarySlug(fact);
  const isNotCurrent = (item: T) =>
    item.id !== fact.id && getFactPrimarySlug(item) !== targetSlug;

  const sameCategory = pool.filter(
    (item) => isNotCurrent(item) && item.category === fact.category
  );
  if (sameCategoryOnly) {
    return sameCategory.slice(0, limit);
  }
  const others = pool.filter(
    (item) => isNotCurrent(item) && item.category !== fact.category
  );
  return [...sameCategory, ...others].slice(0, limit);
}

import { maskSpoilerText, SPOILER_MASK, type SpoilerTarget } from '@/utils/spoilerMask';

/**
 * Masks the concrete answer spoiler inside front-card prose until the user
 * locks in a guess or flips to the detail view, leaving surrounding text crisp
 * and free of mid-word cuts.
 */
export function maskFactAnswerSpoiler(
  factText: string,
  challenge: GuessChallenge | undefined,
  isRevealed: boolean,
  _lang: Language
): string {
  if (!factText || isRevealed || !challenge) {
    return factText;
  }

  let target: SpoilerTarget | null = null;
  if (typeof challenge.correctValue === 'number' && Number.isFinite(challenge.correctValue)) {
    target = {
      correctValue: challenge.correctValue,
      unit: challenge.unit,
    };
  } else if (
    challenge.type === 'binary' &&
    typeof challenge.correctOptionIndex === 'number' &&
    Array.isArray(challenge.options)
  ) {
    target = {
      binaryOption: challenge.options[challenge.correctOptionIndex] ?? null,
    };
  }

  if (!target) {
    return factText;
  }
  return maskSpoilerText(factText, target, SPOILER_MASK);
}
