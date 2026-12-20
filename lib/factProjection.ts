import type { FactCard, FactQuizContent, LocalizedContent } from '@/types/fact';
import { getFactPrimarySlug } from '@/utils/factsData';

export type FeedLocalizedContent = Omit<LocalizedContent, 'deepDiveDetail' | 'quiz'> & {
  deepDiveDetail?: string;
  quiz?: FactQuizContent;
};

export type FeedFactCard = Omit<FactCard, 'tr' | 'en' | 'translations'> & {
  tr?: FeedLocalizedContent;
  en?: FeedLocalizedContent;
  translations?: Partial<Record<string, Partial<LocalizedContent>>>;
};

function stripHeavyLocalizedFields(content: LocalizedContent | undefined): FeedLocalizedContent | undefined {
  if (!content) return undefined;
  const slim: FeedLocalizedContent = {
    slug: content.slug,
    title: content.title,
    factText: content.factText,
    sourceHint: content.sourceHint,
  };
  if (content.teaserTitle !== undefined) slim.teaserTitle = content.teaserTitle;
  if (content.sourceName !== undefined) slim.sourceName = content.sourceName;
  if (content.sourceUrl !== undefined) slim.sourceUrl = content.sourceUrl;
  if (content.tag !== undefined) slim.tag = content.tag;
  if (content.guessChallenge !== undefined) slim.guessChallenge = content.guessChallenge;
  return slim;
}

/**
 * Projects a full bilingual FactCard into a slim feed payload:
 * - Always strips `quiz` and `deepDiveDetail` from localized content.
 * - Preserves top-level `slug` so URL/routing helpers remain stable.
 * - When `lang` is `'tr'` or `'en'`, omits the inactive locale and `translations`.
 */
export function projectFactForFeed(fact: FactCard, lang?: 'tr' | 'en'): FeedFactCard {
  const { tr, en, translations: _translations, ...rest } = fact;
  void _translations;

  const projected: FeedFactCard = {
    ...rest,
    slug: getFactPrimarySlug(fact),
  };

  if (lang === 'tr') {
    const slimTr = stripHeavyLocalizedFields(tr);
    if (slimTr) projected.tr = slimTr;
  } else if (lang === 'en') {
    const slimEn = stripHeavyLocalizedFields(en);
    if (slimEn) projected.en = slimEn;
  } else {
    const slimTr = stripHeavyLocalizedFields(tr);
    const slimEn = stripHeavyLocalizedFields(en);
    if (slimTr) projected.tr = slimTr;
    if (slimEn) projected.en = slimEn;
  }

  return projected;
}

function localizedRichnessScore(content: Partial<LocalizedContent> | undefined): number {
  if (!content) return 0;
  let score = 0;
  if (typeof content.title === 'string' && content.title.trim().length > 0) score += 1;
  if (typeof content.factText === 'string' && content.factText.trim().length > 0) score += 1;
  if (typeof content.deepDiveDetail === 'string' && content.deepDiveDetail.trim().length > 0) score += 2;
  if (content.quiz?.question && Array.isArray(content.quiz.options) && content.quiz.options.length >= 2) {
    score += 2;
  }
  return score;
}

export function isFactHydratedForLang(
  fact: FactCard | FeedFactCard | null | undefined,
  lang: 'tr' | 'en'
): boolean {
  if (!fact) return false;
  const content = fact[lang];
  return Boolean(
    content &&
      typeof content.title === 'string' &&
      content.title.trim().length > 0 &&
      typeof content.deepDiveDetail === 'string' &&
      content.deepDiveDetail.trim().length > 0 &&
      content.quiz?.question &&
      Array.isArray(content.quiz.options) &&
      content.quiz.options.length >= 2
  );
}

export function hasFactLocaleSummary(
  fact: FactCard | FeedFactCard | null | undefined,
  lang: 'tr' | 'en'
): boolean {
  if (!fact) return false;
  const content = fact[lang];
  return Boolean(
    content &&
      typeof content.title === 'string' &&
      content.title.trim().length > 0 &&
      typeof content.factText === 'string' &&
      content.factText.trim().length > 0
  );
}

export function mergeFactCardPreferRicher(existing: FactCard, incoming: FactCard): FactCard;
export function mergeFactCardPreferRicher(
  existing: FeedFactCard | FactCard,
  incoming: FeedFactCard | FactCard
): FeedFactCard;
export function mergeFactCardPreferRicher(
  existing: FeedFactCard | FactCard,
  incoming: FeedFactCard | FactCard
): FeedFactCard {
  const bestTr =
    localizedRichnessScore(incoming.tr) >= localizedRichnessScore(existing.tr)
      ? incoming.tr ?? existing.tr
      : existing.tr;
  const bestEn =
    localizedRichnessScore(incoming.en) >= localizedRichnessScore(existing.en)
      ? incoming.en ?? existing.en
      : existing.en;

  const mergedTranslations =
    existing.translations || incoming.translations
      ? {
          ...(existing.translations ?? {}),
          ...(incoming.translations ?? {}),
        }
      : undefined;

  return {
    ...existing,
    ...incoming,
    slug: incoming.slug || existing.slug || getFactPrimarySlug(incoming) || getFactPrimarySlug(existing),
    ...(bestTr ? { tr: bestTr } : {}),
    ...(bestEn ? { en: bestEn } : {}),
    ...(mergedTranslations ? { translations: mergedTranslations } : {}),
  };
}
