export type CategoryId =
  | 'space'
  | 'nature'
  | 'human_body'
  | 'history'
  | 'science'
  | 'records'
  | 'statistics'
  | 'psychology'
  | 'tech_ai'
  | 'economics'
  | 'art_design'
  | 'philosophy'
  | 'food_science'
  | 'geography'
  | 'mythology'
  | 'etymology'
  | 'everyday_physics';

export type FactCardType = 'fact' | 'myth_buster' | 'timeline' | 'comparison' | (string & {});

export type FactVerificationStatus = 'verified' | 'pending' | 'disputed' | (string & {});

export interface MediaAlternative {
  provider?: string;
  type?: string;
  url: string;
  posterUrl?: string;
  width?: number;
  height?: number;
  aspectRatio?: string;
  credit?: string;
}

export interface MythFactPayload {
  claim: string;
  claim_tr?: string;
  claim_en?: string;
  verdict: 'myth' | 'fact' | 'nuanced' | (string & {});
  explanation?: string;
  explanation_tr?: string;
  explanation_en?: string;
  [key: string]: unknown;
}

export interface TimelineEventItem {
  year: string;
  sortYear?: number;
  title: string;
  title_tr?: string;
  title_en?: string;
  detail?: string;
  detail_tr?: string;
  detail_en?: string;
  [key: string]: unknown;
}

export interface GuessHistogramBucket {
  bucketIndex: number;
  bucketMin?: number | null;
  bucketMax?: number | null;
  count: number;
}

export interface GuessChallenge {
  type: 'slider' | 'binary';
  prompt: string;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  correctValue?: number;
  options?: string[];
  correctOptionIndex?: number;
}

export interface FactQuizContent {
  question: string;
  options: [string, string, string];
  correctIndex: 0 | 1 | 2;
  explanation?: string;
}

export interface LocalizedContent {
  slug: string;
  title: string;
  teaserTitle?: string;
  factText: string;
  deepDiveDetail: string;
  sourceHint: string;
  sourceName?: string;
  sourceUrl?: string;
  tag?: string;
  quiz: FactQuizContent;
  guessChallenge?: GuessChallenge;
}

export interface LocalizedContentSummary {
  slug: string;
  title: string;
  teaserTitle?: string;
  factText: string;
  deepDiveDetail?: string;
  sourceHint: string;
  sourceName?: string;
  sourceUrl?: string;
  tag?: string;
  quiz?: FactQuizContent;
  guessChallenge?: GuessChallenge;
}

export type FactProjectionLang = 'tr' | 'en' | 'all';

export interface FactCard {
  id: string;
  slug?: string;
  category: CategoryId;
  accentColor: string;
  iconName: string;
  emoji?: string;
  sketchType?: string;
  visualQuery?: string;
  gifUrl?: string;
  gifQuery?: string;
  mediaType?: string;
  mediaSource?: string;
  mediaCredit?: string;
  posterUrl?: string;
  likesCount?: number;
  createdAt?: string;
  readingTimeSec?: number;
  sourceName?: string;
  sourceUrl?: string;
  tr: LocalizedContent;
  en: LocalizedContent;
  translations?: Partial<Record<string, Partial<LocalizedContent>>>;
  relatedSlugs?: string[];
  guessHistogram?: Record<string, number> | GuessHistogramBucket[];
  cardType?: FactCardType;
  mythFact?: MythFactPayload | Record<string, unknown>;
  timelineEvents?: TimelineEventItem[];
  seriesSlug?: string;
  mediaAlternatives?: MediaAlternative[];
  visualIntentQueries?: Record<string, string>;
  verificationStatus?: FactVerificationStatus;
}

export type FactCardSummary = Omit<FactCard, 'tr' | 'en'> & {
  tr?: LocalizedContentSummary;
  en?: LocalizedContentSummary;
};

export function projectLocalizedContentSummary(
  content: LocalizedContent
): LocalizedContentSummary {
  return {
    slug: content.slug,
    title: content.title,
    ...(content.teaserTitle !== undefined ? { teaserTitle: content.teaserTitle } : {}),
    factText: content.factText,
    sourceHint: content.sourceHint,
    ...(content.sourceName !== undefined ? { sourceName: content.sourceName } : {}),
    ...(content.sourceUrl !== undefined ? { sourceUrl: content.sourceUrl } : {}),
    ...(content.tag !== undefined ? { tag: content.tag } : {}),
    ...(content.guessChallenge !== undefined ? { guessChallenge: content.guessChallenge } : {}),
  };
}

export function projectFactCardSummary(
  fact: FactCard,
  lang: FactProjectionLang = 'tr'
): FactCardSummary {
  const { tr, en, translations: _omitTranslations, ...base } = fact;
  const primarySlug = base.slug || en?.slug || tr?.slug;
  const projected: FactCardSummary = {
    ...base,
    ...(primarySlug ? { slug: primarySlug } : {}),
  };
  if ((lang === 'tr' || lang === 'all') && tr) {
    projected.tr = projectLocalizedContentSummary(tr);
  }
  if ((lang === 'en' || lang === 'all') && en) {
    projected.en = projectLocalizedContentSummary(en);
  }
  return projected;
}

export function projectFactCardFull(
  fact: FactCard,
  lang: FactProjectionLang = 'all'
): FactCard | FactCardSummary {
  if (lang === 'all') {
    return fact;
  }
  const { tr, en, ...base } = fact;
  const primarySlug = base.slug || en?.slug || tr?.slug;
  const projected: FactCardSummary = {
    ...base,
    ...(primarySlug ? { slug: primarySlug } : {}),
  };
  if (lang === 'tr' && tr) {
    projected.tr = tr;
  }
  if (lang === 'en' && en) {
    projected.en = en;
  }
  return projected;
}

export function hasFactLocaleSummary(
  fact: Partial<FactCard> | FactCardSummary | null | undefined,
  lang: 'tr' | 'en'
): boolean {
  const loc = fact?.[lang];
  return Boolean(loc && typeof loc.title === 'string' && typeof loc.factText === 'string');
}

export function hasFullFactDetail(
  fact: Partial<FactCard> | FactCardSummary | null | undefined,
  lang: FactProjectionLang = 'all'
): boolean {
  if (!fact) return false;
  const checkLocale = (loc?: LocalizedContentSummary): boolean =>
    Boolean(
      loc &&
        typeof loc.deepDiveDetail === 'string' &&
        loc.deepDiveDetail.length > 0 &&
        loc.quiz &&
        typeof loc.quiz.question === 'string' &&
        Array.isArray(loc.quiz.options) &&
        loc.quiz.options.length >= 2
    );
  if (lang === 'tr') return checkLocale(fact.tr);
  if (lang === 'en') return checkLocale(fact.en);
  return checkLocale(fact.tr) && checkLocale(fact.en);
}
