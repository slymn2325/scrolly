import type { CefrLevelFilter, LanguagePairSelection } from '../components/LanguagePickerBar';
import type { Language } from '../i18n/translations';
import {
  getDefaultTargetLang,
  normalizeEnabledLanguage,
  type EnabledLanguageCode,
} from '../lib/languages.ts';

export function resolveBaseLang(uiLang: EnabledLanguageCode): Language {
  return uiLang === 'tr' ? 'tr' : 'en';
}

export interface ClientLocaleResolutionInput {
  initialLang: 'tr' | 'en';
  urlQueryLang?: string | null;
  cookieUiLang?: EnabledLanguageCode | null;
  storedPrefs: LanguagePairSelection;
  memoryLang: Language;
}

export interface ResolvedClientLocale {
  uiLang: EnabledLanguageCode;
  lang: Language;
  nativeLang: EnabledLanguageCode;
  targetLang: EnabledLanguageCode;
  cefrLevel: CefrLevelFilter;
}

export function resolveClientLocaleSelection(
  input: ClientLocaleResolutionInput
): ResolvedClientLocale {
  const normalizedUrl = normalizeEnabledLanguage(input.urlQueryLang);
  const uiLang: EnabledLanguageCode =
    normalizedUrl ??
    input.cookieUiLang ??
    (input.initialLang === 'en' && input.storedPrefs.uiLang === 'tr'
      ? 'en'
      : input.storedPrefs.uiLang ?? (input.memoryLang as EnabledLanguageCode));

  const targetLang =
    input.storedPrefs.targetLang === uiLang
      ? getDefaultTargetLang(uiLang)
      : input.storedPrefs.targetLang;

  return {
    uiLang,
    lang: resolveBaseLang(uiLang),
    nativeLang: uiLang,
    targetLang,
    cefrLevel: input.storedPrefs.cefrLevel,
  };
}

export function alignTargetLangForUi(
  uiLang: EnabledLanguageCode,
  currentTargetLang: EnabledLanguageCode
): EnabledLanguageCode {
  return currentTargetLang === uiLang ? getDefaultTargetLang(uiLang) : currentTargetLang;
}

export function buildHomeLanguageHref(
  currentHref: string,
  nextUi: EnabledLanguageCode,
  options?: {
    activeVocabCardId?: string | null;
  }
): string | null {
  const url = new URL(currentHref);
  const path = url.pathname;
  const onHomePath = path === '/' || path === '/en' || path === '/en/';
  if (!onHomePath) return null;

  url.searchParams.delete('fact');
  if (nextUi === 'en') {
    url.pathname = '/en';
    url.searchParams.delete('lang');
  } else if (nextUi === 'tr') {
    url.pathname = '/';
    url.searchParams.delete('lang');
  } else {
    url.pathname = '/';
    url.searchParams.set('lang', nextUi);
  }

  if (options?.activeVocabCardId) {
    url.searchParams.set('category', 'vocabulary');
    url.searchParams.set('vocab', options.activeVocabCardId);
  }

  return `${url.pathname}${url.search}${url.hash}`;
}
