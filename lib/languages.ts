export type EnabledLanguageCode =
  | 'tr'
  | 'en'
  | 'es'
  | 'de'
  | 'fr'
  | 'it'
  | 'pt'
  | 'ja'
  | 'ko'
  | 'ar'
  | 'ru'
  | 'zh';

export type Wave2LanguageCode =
  | 'az'
  | 'nl'
  | 'pl'
  | 'sv'
  | 'el'
  | 'uk'
  | 'ro'
  | 'cs'
  | 'hu'
  | 'hi'
  | 'id'
  | 'vi'
  | 'th'
  | 'he'
  | 'fa';

export type LanguageCode = EnabledLanguageCode | Wave2LanguageCode;

export interface LanguageMeta {
  code: LanguageCode;
  nativeName: string;
  englishName: string;
  region: string;
  dir: 'ltr' | 'rtl';
  needsRomanization: boolean;
  bcp47: string;
  countries: readonly string[];
  enabled: boolean;
}

export const ALL_LANGUAGES: readonly LanguageMeta[] = [
  // Active 12 (Wave 1 enabled)
  {
    code: 'tr',
    nativeName: 'Türkçe',
    englishName: 'Turkish',
    region: 'Europe & West Asia',
    dir: 'ltr',
    needsRomanization: false,
    bcp47: 'tr-TR',
    countries: ['TR', 'CY'],
    enabled: true,
  },
  {
    code: 'en',
    nativeName: 'English',
    englishName: 'English',
    region: 'Global',
    dir: 'ltr',
    needsRomanization: false,
    bcp47: 'en-US',
    countries: ['US', 'GB', 'CA', 'AU', 'NZ', 'IE'],
    enabled: true,
  },
  {
    code: 'es',
    nativeName: 'Español',
    englishName: 'Spanish',
    region: 'Europe & Americas',
    dir: 'ltr',
    needsRomanization: false,
    bcp47: 'es-ES',
    countries: ['ES', 'MX', 'AR', 'CO', 'CL', 'PE'],
    enabled: true,
  },
  {
    code: 'de',
    nativeName: 'Deutsch',
    englishName: 'German',
    region: 'Central Europe',
    dir: 'ltr',
    needsRomanization: false,
    bcp47: 'de-DE',
    countries: ['DE', 'AT', 'CH'],
    enabled: true,
  },
  {
    code: 'fr',
    nativeName: 'Français',
    englishName: 'French',
    region: 'Western Europe',
    dir: 'ltr',
    needsRomanization: false,
    bcp47: 'fr-FR',
    countries: ['FR', 'BE'],
    enabled: true,
  },
  {
    code: 'it',
    nativeName: 'Italiano',
    englishName: 'Italian',
    region: 'Southern Europe',
    dir: 'ltr',
    needsRomanization: false,
    bcp47: 'it-IT',
    countries: ['IT'],
    enabled: true,
  },
  {
    code: 'pt',
    nativeName: 'Português',
    englishName: 'Portuguese',
    region: 'Americas & Europe',
    dir: 'ltr',
    needsRomanization: false,
    bcp47: 'pt-BR',
    countries: ['BR', 'PT'],
    enabled: true,
  },
  {
    code: 'ja',
    nativeName: '日本語',
    englishName: 'Japanese',
    region: 'East Asia',
    dir: 'ltr',
    needsRomanization: true,
    bcp47: 'ja-JP',
    countries: ['JP'],
    enabled: true,
  },
  {
    code: 'ko',
    nativeName: '한국어',
    englishName: 'Korean',
    region: 'East Asia',
    dir: 'ltr',
    needsRomanization: true,
    bcp47: 'ko-KR',
    countries: ['KR'],
    enabled: true,
  },
  {
    code: 'ar',
    nativeName: 'العربية',
    englishName: 'Arabic',
    region: 'MENA',
    dir: 'rtl',
    needsRomanization: true,
    bcp47: 'ar-SA',
    countries: ['SA', 'AE', 'EG', 'MA'],
    enabled: true,
  },
  {
    code: 'ru',
    nativeName: 'Русский',
    englishName: 'Russian',
    region: 'Eastern Europe & Eurasia',
    dir: 'ltr',
    needsRomanization: true,
    bcp47: 'ru-RU',
    countries: ['RU'],
    enabled: true,
  },
  {
    code: 'zh',
    nativeName: '中文',
    englishName: 'Chinese',
    region: 'East Asia',
    dir: 'ltr',
    needsRomanization: true,
    bcp47: 'zh-CN',
    countries: ['CN', 'TW', 'HK'],
    enabled: true,
  },

  // Wave-2 ready (enabled: false)
  {
    code: 'az',
    nativeName: 'Azərbaycan dili',
    englishName: 'Azerbaijani',
    region: 'Caucasus',
    dir: 'ltr',
    needsRomanization: false,
    bcp47: 'az-AZ',
    countries: ['AZ'],
    enabled: false,
  },
  {
    code: 'nl',
    nativeName: 'Nederlands',
    englishName: 'Dutch',
    region: 'Western Europe',
    dir: 'ltr',
    needsRomanization: false,
    bcp47: 'nl-NL',
    countries: ['NL'],
    enabled: false,
  },
  {
    code: 'pl',
    nativeName: 'Polski',
    englishName: 'Polish',
    region: 'Central Europe',
    dir: 'ltr',
    needsRomanization: false,
    bcp47: 'pl-PL',
    countries: ['PL'],
    enabled: false,
  },
  {
    code: 'sv',
    nativeName: 'Svenska',
    englishName: 'Swedish',
    region: 'Nordics',
    dir: 'ltr',
    needsRomanization: false,
    bcp47: 'sv-SE',
    countries: ['SE'],
    enabled: false,
  },
  {
    code: 'el',
    nativeName: 'Ελληνικά',
    englishName: 'Greek',
    region: 'Southern Europe',
    dir: 'ltr',
    needsRomanization: true,
    bcp47: 'el-GR',
    countries: ['GR'],
    enabled: false,
  },
  {
    code: 'uk',
    nativeName: 'Українська',
    englishName: 'Ukrainian',
    region: 'Eastern Europe',
    dir: 'ltr',
    needsRomanization: true,
    bcp47: 'uk-UA',
    countries: ['UA'],
    enabled: false,
  },
  {
    code: 'ro',
    nativeName: 'Română',
    englishName: 'Romanian',
    region: 'Eastern Europe',
    dir: 'ltr',
    needsRomanization: false,
    bcp47: 'ro-RO',
    countries: ['RO', 'MD'],
    enabled: false,
  },
  {
    code: 'cs',
    nativeName: 'Čeština',
    englishName: 'Czech',
    region: 'Central Europe',
    dir: 'ltr',
    needsRomanization: false,
    bcp47: 'cs-CZ',
    countries: ['CZ'],
    enabled: false,
  },
  {
    code: 'hu',
    nativeName: 'Magyar',
    englishName: 'Hungarian',
    region: 'Central Europe',
    dir: 'ltr',
    needsRomanization: false,
    bcp47: 'hu-HU',
    countries: ['HU'],
    enabled: false,
  },
  {
    code: 'hi',
    nativeName: 'हिन्दी',
    englishName: 'Hindi',
    region: 'South Asia',
    dir: 'ltr',
    needsRomanization: true,
    bcp47: 'hi-IN',
    countries: ['IN'],
    enabled: false,
  },
  {
    code: 'id',
    nativeName: 'Bahasa Indonesia',
    englishName: 'Indonesian',
    region: 'Southeast Asia',
    dir: 'ltr',
    needsRomanization: false,
    bcp47: 'id-ID',
    countries: ['ID'],
    enabled: false,
  },
  {
    code: 'vi',
    nativeName: 'Tiếng Việt',
    englishName: 'Vietnamese',
    region: 'Southeast Asia',
    dir: 'ltr',
    needsRomanization: false,
    bcp47: 'vi-VN',
    countries: ['VN'],
    enabled: false,
  },
  {
    code: 'th',
    nativeName: 'ไทย',
    englishName: 'Thai',
    region: 'Southeast Asia',
    dir: 'ltr',
    needsRomanization: true,
    bcp47: 'th-TH',
    countries: ['TH'],
    enabled: false,
  },
  {
    code: 'he',
    nativeName: 'עברית',
    englishName: 'Hebrew',
    region: 'Middle East',
    dir: 'rtl',
    needsRomanization: true,
    bcp47: 'he-IL',
    countries: ['IL'],
    enabled: false,
  },
  {
    code: 'fa',
    nativeName: 'فارسی',
    englishName: 'Persian',
    region: 'West Asia',
    dir: 'rtl',
    needsRomanization: true,
    bcp47: 'fa-IR',
    countries: ['IR'],
    enabled: false,
  },
] as const;

export const ENABLED_LANGUAGES: readonly LanguageMeta[] = ALL_LANGUAGES.filter(
  (lang) => lang.enabled
);

export const ENABLED_LANG_CODES: readonly EnabledLanguageCode[] = ENABLED_LANGUAGES.map(
  (lang) => lang.code as EnabledLanguageCode
);

const LANGUAGE_BY_CODE = new Map<string, LanguageMeta>();
const ENABLED_LANG_SET = new Set<string>(ENABLED_LANG_CODES);
const ENABLED_COUNTRY_TO_LANG = new Map<string, EnabledLanguageCode>();

for (const meta of ALL_LANGUAGES) {
  LANGUAGE_BY_CODE.set(meta.code, meta);
  if (meta.enabled) {
    for (const country of meta.countries) {
      const upper = country.toUpperCase();
      if (!ENABLED_COUNTRY_TO_LANG.has(upper)) {
        ENABLED_COUNTRY_TO_LANG.set(upper, meta.code as EnabledLanguageCode);
      }
    }
  }
}

function extractBaseLangSubtag(value: unknown): string {
  if (typeof value !== 'string') return '';
  const clean = value.trim().toLowerCase().replace(/_/g, '-');
  if (!clean) return '';
  return clean.split('-')[0] ?? '';
}

export function isEnabledLanguage(code: unknown): code is EnabledLanguageCode {
  if (typeof code !== 'string') return false;
  return ENABLED_LANG_SET.has(code.trim().toLowerCase());
}

export function normalizeEnabledLanguage(value: unknown): EnabledLanguageCode | null {
  if (typeof value !== 'string') return null;
  const clean = value.trim().toLowerCase();
  if (ENABLED_LANG_SET.has(clean)) return clean as EnabledLanguageCode;
  const base = extractBaseLangSubtag(clean);
  if (ENABLED_LANG_SET.has(base)) return base as EnabledLanguageCode;
  return null;
}

export function normalizeLanguageCode(value: unknown): LanguageCode | null {
  if (typeof value !== 'string') return null;
  const clean = value.trim().toLowerCase();
  if (LANGUAGE_BY_CODE.has(clean)) return clean as LanguageCode;
  const base = extractBaseLangSubtag(clean);
  if (LANGUAGE_BY_CODE.has(base)) return base as LanguageCode;
  return null;
}

export function getLanguageMeta(code: string | null | undefined): LanguageMeta | undefined {
  const normalized = normalizeLanguageCode(code);
  return normalized ? LANGUAGE_BY_CODE.get(normalized) : undefined;
}

export function resolveEnabledLangFromCountry(
  countryCode: string | null | undefined
): EnabledLanguageCode | null {
  if (!countryCode) return null;
  const upper = countryCode.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(upper) || upper === 'XX' || upper === 'T1') {
    return null;
  }
  return ENABLED_COUNTRY_TO_LANG.get(upper) ?? null;
}

export function resolveEnabledLangFromAcceptLanguage(
  acceptLanguage: string | null | undefined
): EnabledLanguageCode | null {
  if (!acceptLanguage) return null;

  const candidates: Array<{ code: EnabledLanguageCode; q: number; index: number }> = [];
  const entries = acceptLanguage.split(',');

  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    const [rawTag, ...params] = entry.split(';');
    const tag = (rawTag || '').trim();
    if (!tag || tag === '*') continue;

    let q = 1;
    let zeroQ = false;
    for (const param of params) {
      const qMatch = /^q\s*=\s*([0-9.]+)$/i.exec(param.trim());
      if (qMatch) {
        const parsed = Number(qMatch[1]);
        if (Number.isFinite(parsed)) {
          if (parsed <= 0) {
            zeroQ = true;
          } else {
            q = Math.min(1, parsed);
          }
        }
      }
    }
    if (zeroQ) continue;

    const matched = normalizeEnabledLanguage(tag);
    if (matched) {
      candidates.push({ code: matched, q, index });
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.q - a.q || a.index - b.index);
  return candidates[0].code;
}

export function getDefaultTargetLang(uiLang: EnabledLanguageCode | string): EnabledLanguageCode {
  const normalized = normalizeEnabledLanguage(uiLang);
  return normalized !== 'en' ? 'en' : 'es';
}

const SMART_EXAM_TAGS_BY_LANG: Record<LanguageCode, readonly string[]> = {
  en: ['TOEFL', 'IELTS', 'YDS', 'YÖKDİL', 'B1', 'B2', 'C1', 'C2'],
  es: ['DELE', 'SIELE', 'A2', 'B1', 'B2', 'C1'],
  de: ['Goethe-Zertifikat', 'TestDaF', 'DSH', 'B1', 'B2', 'C1'],
  fr: ['DELF', 'DALF', 'TCF', 'B1', 'B2', 'C1'],
  it: ['CILS', 'CELI', 'PLIDA', 'B1', 'B2', 'C1'],
  pt: ['CELPE-Bras', 'CAPLE', 'B1', 'B2', 'C1'],
  ja: ['JLPT N5', 'JLPT N4', 'JLPT N3', 'JLPT N2', 'JLPT N1'],
  ko: ['TOPIK I', 'TOPIK II', 'TOPIK 3', 'TOPIK 4', 'TOPIK 6'],
  ar: ['ALPT', 'ACTFL', 'CEFR B1', 'CEFR B2', 'CEFR C1'],
  ru: ['TORFL I', 'TORFL II', 'TORFL III', 'B1', 'B2', 'C1'],
  zh: ['HSK 1', 'HSK 2', 'HSK 3', 'HSK 4', 'HSK 5', 'HSK 6'],
  tr: ['TÖMER', 'YDS', 'B1', 'B2', 'C1'],
  az: ['DIM', 'CEFR B1', 'CEFR B2'],
  nl: ['NT2', 'CNaVT', 'B1', 'B2'],
  pl: ['B1 Certyfikat', 'B2', 'C1'],
  sv: ['Swedex', 'TISUS', 'B1', 'B2'],
  el: ['Ellinomatheia', 'B1', 'B2'],
  uk: ['CEFR B1', 'CEFR B2', 'C1'],
  ro: ['ECL', 'B1', 'B2'],
  cs: ['CCE', 'B1', 'B2'],
  hu: ['ECL', 'Origó', 'B1', 'B2'],
  hi: ['CEFR B1', 'CEFR B2'],
  id: ['UKBI', 'B1', 'B2'],
  vi: ['VSTEP', 'B1', 'B2'],
  th: ['CU-TFL', 'B1', 'B2'],
  he: ['YAEL', 'Ulpan', 'B1', 'B2'],
  fa: ['SAMFA', 'B1', 'B2'],
};

export function getSmartExamTagsForLang(targetLang: LanguageCode | string): string[] {
  const normalized = normalizeLanguageCode(targetLang) ?? 'en';
  return [...(SMART_EXAM_TAGS_BY_LANG[normalized] ?? ['A2', 'B1', 'B2', 'C1'])];
}

export function getLanguageNativeLabel(meta: LanguageMeta): string {
  return meta.nativeName?.trim() || meta.englishName;
}
