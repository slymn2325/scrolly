export type RecoveryLanguage = 'tr' | 'en';

export interface RecoveryLocaleInput {
  pathname?: string | null;
  search?: string | null;
  documentLang?: string | null;
  navigatorLanguage?: string | null;
}

function parseExplicitLangQuery(search: string | null | undefined): RecoveryLanguage | null {
  if (!search) return null;
  if (/(?:^|[?&])lang=en(?:&|$)/i.test(search)) return 'en';
  if (/(?:^|[?&])lang=tr(?:&|$)/i.test(search)) return 'tr';
  return null;
}

function parseLocalePrefix(value: string | null | undefined): RecoveryLanguage | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'en' || normalized.startsWith('en-')) return 'en';
  if (normalized === 'tr' || normalized.startsWith('tr-')) return 'tr';
  return null;
}

/**
 * Resolves active recovery language ('tr' | 'en') from URL query string,
 * URL pathname (/en), documentElement.lang, and navigator.language.
 */
export function resolveRecoveryLocale(input?: RecoveryLocaleInput): RecoveryLanguage {
  const pathname =
    input?.pathname !== undefined
      ? input.pathname
      : typeof window !== 'undefined'
        ? window.location.pathname
        : null;
  const search =
    input?.search !== undefined
      ? input.search
      : typeof window !== 'undefined'
        ? window.location.search
        : null;
  const documentLang =
    input?.documentLang !== undefined
      ? input.documentLang
      : typeof document !== 'undefined'
        ? document.documentElement.lang
        : null;
  const navigatorLanguage =
    input?.navigatorLanguage !== undefined
      ? input.navigatorLanguage
      : typeof navigator !== 'undefined'
        ? navigator.language
        : null;

  const queryLang = parseExplicitLangQuery(search);
  if (queryLang) return queryLang;

  if (pathname && (pathname === '/en' || pathname.startsWith('/en/'))) {
    return 'en';
  }

  const docLang = parseLocalePrefix(documentLang);
  if (docLang) return docLang;

  const navLang = parseLocalePrefix(navigatorLanguage);
  if (navLang) return navLang;

  return 'tr';
}

/**
 * Returns the locale-safe home path for recovery navigation.
 */
export function resolveRecoveryHomePath(lang: RecoveryLanguage): string {
  return lang === 'en' ? '/en' : '/';
}
