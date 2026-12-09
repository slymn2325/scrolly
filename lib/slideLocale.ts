import {
  normalizeEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import {
  buildFactPathForLang,
  resolveBaseFallbackLocale,
  type SupportedLocale,
} from '@/lib/locale';
import type { FactCard, LocalizedContent, TimelineEventItem } from '@/types/fact';
import type { StoryLanguage } from '@/types/story';
import { safeExternalHref } from '@/utils/phoneticDisplay';
import { getTurkishFactSlug } from '@/utils/turkishSeo';

export interface ClientFactCopy {
  langCode: EnabledLanguageCode;
  baseLang: SupportedLocale;
  title: string;
  factText: string;
  deepDiveDetail: string;
  sourceHint: string;
  sourceName: string;
  sourceUrl: string;
  tag: string;
}

function getTranslatedOverlay(
  fact: FactCard,
  langCode: EnabledLanguageCode
): Partial<LocalizedContent> | undefined {
  if (langCode === 'tr' || langCode === 'en') return undefined;
  return fact.translations?.[langCode];
}

/**
 * Client-safe English-first fact copy resolver for interactive slides.
 * Uses `fact.translations?.[langCode]` first for non-TR/non-EN locales,
 * falling back to `fact.en` (never `fact.tr`) for all 11 non-Turkish locales.
 */
export function resolveClientFactCopy(
  fact: FactCard,
  lang: string | null | undefined
): ClientFactCopy {
  const langCode = normalizeEnabledLanguage(lang) ?? 'en';
  const baseLang = resolveBaseFallbackLocale(langCode);
  const base = fact[baseLang];
  const translated = getTranslatedOverlay(fact, langCode);

  return {
    langCode,
    baseLang,
    title: translated?.title?.trim() || base.title,
    factText: translated?.factText?.trim() || base.factText,
    deepDiveDetail: translated?.deepDiveDetail?.trim() || base.deepDiveDetail,
    sourceHint: translated?.sourceHint?.trim() || base.sourceHint || '',
    sourceName:
      translated?.sourceName?.trim() || base.sourceName || fact.sourceName || '',
    sourceUrl:
      translated?.sourceUrl?.trim() || base.sourceUrl || fact.sourceUrl || '',
    tag: translated?.tag?.trim() || base.tag || '',
  };
}

/**
 * Builds fallback timeline events for facts without explicit `timelineEvents`
 * using `fact.translations?.[langCode]` first and English fallback for non-Turkish locales.
 */
export function resolveTimelineFallbackEvents(
  fact: FactCard,
  lang: string | null | undefined
): TimelineEventItem[] {
  const copy = resolveClientFactCopy(fact, lang);
  return [
    { year: '1903', title: copy.title },
    { year: '1969', title: copy.factText.slice(0, 64) },
    { year: '2024', title: copy.deepDiveDetail.slice(0, 64) || copy.title },
  ];
}

/**
 * Resolves MythFactSlide source metadata (`sourceUrl` & `sourceName`) from
 * `fact.translations?.[langCode]` with English fallback for non-Turkish locales.
 */
export function resolveMythSourceMeta(
  fact: FactCard,
  lang: string | null | undefined
): { sourceUrl: string | undefined; sourceName: string } {
  const copy = resolveClientFactCopy(fact, lang);
  const sourceUrl = safeExternalHref(copy.sourceUrl || fact.sourceUrl);
  const sourceName = copy.sourceName || fact.sourceName || copy.sourceHint || '';
  return { sourceUrl, sourceName };
}

/**
 * Resolves RelatedFactChain card title, category fallback locale, and locale-aware fact path.
 */
export function resolveRelatedFactPresentation(
  fact: FactCard,
  lang: string | null | undefined,
  primarySlug: string
): {
  langCode: EnabledLanguageCode;
  baseLang: SupportedLocale;
  title: string;
  href: string;
} {
  const langCode = normalizeEnabledLanguage(lang) ?? 'en';
  const baseLang = resolveBaseFallbackLocale(langCode);
  const translated = getTranslatedOverlay(fact, langCode);
  const title = translated?.title?.trim() || fact[baseLang].title;
  const href = buildFactPathForLang(primarySlug, langCode, getTurkishFactSlug(fact));
  return { langCode, baseLang, title, href };
}

/**
 * Maps StudioGateClient language candidates (`queryLang`, `readUiLanguageCookie()`,
 * user memory, document lang) to `StoryLanguage` (`'tr' | 'en'`), routing only `'tr'`
 * to Turkish and all other 11 enabled locales (or unknown values) to `'en'`.
 */
export function resolveStudioGateLanguage(inputs: {
  queryLang?: string | null;
  cookieLang?: string | null;
  memLang?: string | null;
  docLang?: string | null;
}): StoryLanguage {
  const candidates = [
    inputs.queryLang,
    inputs.cookieLang,
    inputs.memLang,
    inputs.docLang,
  ];
  for (const candidate of candidates) {
    const normalized = normalizeEnabledLanguage(candidate);
    if (normalized) {
      return resolveBaseFallbackLocale(normalized);
    }
  }
  return 'en';
}
