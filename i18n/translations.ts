import { normalizeEnabledLanguage, type EnabledLanguageCode } from '@/lib/languages';
import type { CategoryId } from '@/types/fact';
import {
  CATEGORIES,
  CATEGORY_DESCRIPTIONS,
  CATEGORY_SELECTOR_OPTIONS,
  getCategoriesBySuperGroup,
  getCategoryMeta,
  getSuperGroupMeta,
  normalizeCategoryFilterId,
  SUPER_GROUPS,
  VOCABULARY_META,
  type CategoryFilter,
  type CategoryMeta,
  type CategorySuperGroupId,
  type CategorySuperGroupMeta,
} from '@/i18n/categoryCatalog';
import enLocale from '@/i18n/locales/en.json';
import trLocale from '@/i18n/locales/tr.json';

export type Language = 'tr' | 'en';
export type AppLocale = EnabledLanguageCode;
export type {
  CategoryFilter,
  CategoryId,
  CategoryMeta,
  CategorySuperGroupId,
  CategorySuperGroupMeta,
};

export {
  CATEGORIES,
  CATEGORY_DESCRIPTIONS,
  CATEGORY_SELECTOR_OPTIONS,
  getCategoriesBySuperGroup,
  getCategoryMeta,
  getSuperGroupMeta,
  normalizeCategoryFilterId,
  SUPER_GROUPS,
  VOCABULARY_META,
};

/** @deprecated Use VOCABULARY_META */
export const LANGUAGE_LAB_META = VOCABULARY_META;

export function getCategoryLabel(id: CategoryFilter | string, lang: string = 'en'): string {
  const code = normalizeEnabledLanguage(lang) ?? 'en';
  const meta = getCategoryMeta(id);
  return meta.label[code] ?? meta.label.en;
}

export function getCategoryDescription(id: CategoryFilter | string, lang: string = 'en'): string {
  const code = normalizeEnabledLanguage(lang) ?? 'en';
  const meta = getCategoryMeta(id);
  return meta.description[code] ?? meta.description.en;
}

export function getCategoryBadge(id: CategoryFilter | string, lang: string = 'en'): string {
  const code = normalizeEnabledLanguage(lang) ?? 'en';
  const meta = getCategoryMeta(id);
  return meta.badge[code] ?? meta.badge.en;
}

export const translations = {
  tr: trLocale,
  en: enLocale,
} as const;

export type TranslationDict = (typeof translations)[Language];

/** Fact-page discovery link. Uses the loaded catalog size, not a fixed "1.000+" claim. */
export function discoveryCtaLabel(lang: Language, count: number): string {
  const safeCount = Number.isFinite(count) && count > 0 ? Math.round(count) : 0;
  const formatted = new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'tr-TR').format(safeCount);
  if (lang === 'en') {
    return `Start Exploring ${formatted} Curiosities →`;
  }
  return `${formatted} İlginç Bilgiyi Keşfetmeye Başla →`;
}
