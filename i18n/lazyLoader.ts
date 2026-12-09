import { translations, type TranslationDict } from '@/i18n/translations';
import {
  getLanguageMeta,
  normalizeEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';

export type UiStrings = Record<keyof TranslationDict, string>;

const localeCache = new Map<EnabledLanguageCode, UiStrings>([
  ['tr', translations.tr as UiStrings],
  ['en', translations.en as UiStrings],
]);

const inFlightLoads = new Map<EnabledLanguageCode, Promise<UiStrings>>();

function mergeWithFallback(
  raw: Record<string, unknown> | null | undefined,
  overrides?: Partial<Record<string, string>> | null
): UiStrings {
  const base: Record<string, string> = { ...(translations.en as Record<string, string>) };
  if (raw && typeof raw === 'object') {
    for (const key of Object.keys(base)) {
      const val = raw[key];
      if (typeof val === 'string' && val.trim().length > 0) {
        base[key] = val;
      }
    }
  }
  if (overrides && typeof overrides === 'object') {
    for (const key of Object.keys(base)) {
      const val = overrides[key];
      if (typeof val === 'string' && val.trim().length > 0) {
        base[key] = val;
      }
    }
  }
  return base as UiStrings;
}

async function importLocaleJson(code: EnabledLanguageCode): Promise<Record<string, unknown>> {
  switch (code) {
    case 'tr':
      return (await import('@/i18n/locales/tr.json')).default;
    case 'en':
      return (await import('@/i18n/locales/en.json')).default;
    case 'es':
      return (await import('@/i18n/locales/es.json')).default;
    case 'de':
      return (await import('@/i18n/locales/de.json')).default;
    case 'fr':
      return (await import('@/i18n/locales/fr.json')).default;
    case 'it':
      return (await import('@/i18n/locales/it.json')).default;
    case 'pt':
      return (await import('@/i18n/locales/pt.json')).default;
    case 'ja':
      return (await import('@/i18n/locales/ja.json')).default;
    case 'ko':
      return (await import('@/i18n/locales/ko.json')).default;
    case 'ar':
      return (await import('@/i18n/locales/ar.json')).default;
    case 'ru':
      return (await import('@/i18n/locales/ru.json')).default;
    case 'zh':
      return (await import('@/i18n/locales/zh.json')).default;
  }
}

export function isUiLocaleLoaded(lang: string): boolean {
  const code = normalizeEnabledLanguage(lang);
  return code ? localeCache.has(code) : false;
}

export function getCachedUiStrings(lang: string): UiStrings | null {
  const code = normalizeEnabledLanguage(lang);
  return code ? localeCache.get(code) ?? null : null;
}

export function getSyncUiStrings(lang: string): UiStrings {
  const code = normalizeEnabledLanguage(lang) ?? 'en';
  return localeCache.get(code) ?? (translations.en as UiStrings);
}

export async function loadUiStrings(
  lang: string,
  overrides?: Partial<Record<string, string>> | null
): Promise<UiStrings> {
  const code = normalizeEnabledLanguage(lang) ?? 'en';
  const cached = localeCache.get(code);
  if (cached && !overrides) {
    return cached;
  }

  let baseStrings: UiStrings;
  if (code === 'tr' || code === 'en') {
    baseStrings = translations[code] as UiStrings;
  } else {
    let pending = inFlightLoads.get(code);
    if (!pending) {
      pending = importLocaleJson(code)
        .then((raw) => {
          const merged = mergeWithFallback(raw);
          localeCache.set(code, merged);
          return merged;
        })
        .catch(() => translations.en as UiStrings)
        .finally(() => {
          inFlightLoads.delete(code);
        });
      inFlightLoads.set(code, pending);
    }
    baseStrings = await pending;
  }

  if (!overrides) {
    return baseStrings;
  }
  const withOverrides = mergeWithFallback(baseStrings, overrides);
  localeCache.set(code, withOverrides);
  return withOverrides;
}

export function preloadUiStrings(lang: string): void {
  const code = normalizeEnabledLanguage(lang);
  if (!code || localeCache.has(code)) return;
  void loadUiStrings(code);
}

export function getUiDirection(lang: string): 'ltr' | 'rtl' {
  return getLanguageMeta(lang)?.dir ?? 'ltr';
}

export function formatUiString(
  template: string,
  params: Record<string, string | number>
): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in params ? String(params[key]) : match
  );
}
