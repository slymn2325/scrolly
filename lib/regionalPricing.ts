export const STARTER_PRICE_USD = 0;
export const PRO_PRICE_USD = 4.99;

export type RegionalCurrencyCode =
  | 'USD'
  | 'TRY'
  | 'EUR'
  | 'GBP'
  | 'CAD'
  | 'AUD'
  | 'CHF'
  | 'JPY'
  | 'KRW'
  | 'BRL'
  | 'MXN'
  | 'INR'
  | 'SAR'
  | 'AED'
  | 'PLN'
  | 'SEK'
  | 'AZN'
  | 'CNY'
  | 'RUB';

export interface RegionalPricingInfo {
  currency: RegionalCurrencyCode;
  countryCode: string;
  starterAmount: number;
  proAmount: number;
  starterFormatted: string;
  proFormatted: string;
  usdProFormatted: string;
  isUsd: boolean;
}

interface CurrencySpec {
  amount: number;
  decimals: number;
  symbolFallback: string;
}

const PRO_PRICE_TABLE: Record<RegionalCurrencyCode, CurrencySpec> = {
  USD: { amount: 4.99, decimals: 2, symbolFallback: '$' },
  TRY: { amount: 199.99, decimals: 2, symbolFallback: '₺' },
  EUR: { amount: 4.99, decimals: 2, symbolFallback: '€' },
  GBP: { amount: 3.99, decimals: 2, symbolFallback: '£' },
  CAD: { amount: 6.99, decimals: 2, symbolFallback: 'CA$' },
  AUD: { amount: 7.49, decimals: 2, symbolFallback: 'A$' },
  CHF: { amount: 4.49, decimals: 2, symbolFallback: 'CHF ' },
  JPY: { amount: 750, decimals: 0, symbolFallback: '¥' },
  KRW: { amount: 6900, decimals: 0, symbolFallback: '₩' },
  BRL: { amount: 27.9, decimals: 2, symbolFallback: 'R$' },
  MXN: { amount: 99, decimals: 0, symbolFallback: 'MX$' },
  INR: { amount: 429, decimals: 0, symbolFallback: '₹' },
  SAR: { amount: 18.99, decimals: 2, symbolFallback: 'SAR ' },
  AED: { amount: 18.49, decimals: 2, symbolFallback: 'AED ' },
  PLN: { amount: 19.99, decimals: 2, symbolFallback: 'zł' },
  SEK: { amount: 52, decimals: 0, symbolFallback: 'kr ' },
  AZN: { amount: 8.49, decimals: 2, symbolFallback: '₼' },
  CNY: { amount: 35.99, decimals: 2, symbolFallback: '¥' },
  RUB: { amount: 449, decimals: 0, symbolFallback: '₽' },
};

const EUROZONE_COUNTRIES = new Set([
  'DE',
  'FR',
  'ES',
  'IT',
  'NL',
  'BE',
  'AT',
  'PT',
  'IE',
  'FI',
  'GR',
  'SK',
  'SI',
  'EE',
  'LV',
  'LT',
  'LU',
  'MT',
  'HR',
]);

const COUNTRY_TO_CURRENCY: Record<string, RegionalCurrencyCode> = {
  TR: 'TRY',
  CY: 'TRY',
  GB: 'GBP',
  UK: 'GBP',
  CA: 'CAD',
  AU: 'AUD',
  CH: 'CHF',
  JP: 'JPY',
  KR: 'KRW',
  BR: 'BRL',
  MX: 'MXN',
  IN: 'INR',
  SA: 'SAR',
  AE: 'AED',
  PL: 'PLN',
  SE: 'SEK',
  AZ: 'AZN',
  CN: 'CNY',
  RU: 'RUB',
  US: 'USD',
};

const TIMEZONE_TO_COUNTRY: Record<string, string> = {
  'Europe/Istanbul': 'TR',
  'Asia/Istanbul': 'TR',
  'Europe/London': 'GB',
  'Europe/Berlin': 'DE',
  'Europe/Paris': 'FR',
  'Europe/Madrid': 'ES',
  'Europe/Rome': 'IT',
  'Europe/Amsterdam': 'NL',
  'Europe/Brussels': 'BE',
  'Europe/Vienna': 'AT',
  'Europe/Lisbon': 'PT',
  'Europe/Dublin': 'IE',
  'Europe/Helsinki': 'FI',
  'Europe/Athens': 'GR',
  'Europe/Zurich': 'CH',
  'Europe/Warsaw': 'PL',
  'Europe/Stockholm': 'SE',
  'Europe/Moscow': 'RU',
  'Asia/Baku': 'AZ',
  'Asia/Tokyo': 'JP',
  'Asia/Seoul': 'KR',
  'Asia/Kolkata': 'IN',
  'Asia/Calcutta': 'IN',
  'Asia/Riyadh': 'SA',
  'Asia/Dubai': 'AE',
  'Asia/Shanghai': 'CN',
  'America/Sao_Paulo': 'BR',
  'America/Mexico_City': 'MX',
  'America/Toronto': 'CA',
  'America/Vancouver': 'CA',
  'Australia/Sydney': 'AU',
  'Australia/Melbourne': 'AU',
  'America/New_York': 'US',
  'America/Chicago': 'US',
  'America/Denver': 'US',
  'America/Los_Angeles': 'US',
};

export function currencyForCountry(countryCode?: string | null): RegionalCurrencyCode {
  const clean = (countryCode || '').trim().toUpperCase();
  if (!clean) return 'USD';
  if (EUROZONE_COUNTRIES.has(clean)) return 'EUR';
  return COUNTRY_TO_CURRENCY[clean] ?? 'USD';
}

export function resolveCountryFromClient(fallbackLang: 'tr' | 'en' = 'tr'): string {
  if (typeof window === 'undefined') {
    return fallbackLang === 'tr' ? 'TR' : 'US';
  }

  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && TIMEZONE_TO_COUNTRY[tz]) {
      return TIMEZONE_TO_COUNTRY[tz];
    }
  } catch {
    // Ignore Intl errors in restricted environments
  }

  try {
    const locales =
      Array.isArray(navigator.languages) && navigator.languages.length > 0
        ? navigator.languages
        : [navigator.language];
    for (const loc of locales) {
      if (!loc) continue;
      const parts = loc.split(/[-_]/);
      if (parts.length >= 2 && /^[A-Za-z]{2}$/.test(parts[1])) {
        return parts[1].toUpperCase();
      }
      if (parts[0].toLowerCase() === 'tr') return 'TR';
    }
  } catch {
    // Ignore navigator access errors
  }

  return fallbackLang === 'tr' ? 'TR' : 'US';
}

function formatMoney(
  amount: number,
  currency: RegionalCurrencyCode,
  decimals: number,
  intlLocale: string,
  symbolFallback: string
): string {
  try {
    return new Intl.NumberFormat(intlLocale, {
      style: 'currency',
      currency,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(amount);
  } catch {
    return `${symbolFallback}${amount.toFixed(decimals)}`;
  }
}

export function resolveRegionalPricing(params: {
  countryCode?: string | null;
  language?: 'tr' | 'en';
  currencyOverride?: RegionalCurrencyCode | null;
}): RegionalPricingInfo {
  const fallbackCountry = params.language === 'tr' ? 'TR' : 'US';
  const cleanCountry = (params.countryCode || '').trim().toUpperCase() || fallbackCountry;
  const currency = params.currencyOverride ?? currencyForCountry(cleanCountry);
  const spec = PRO_PRICE_TABLE[currency] ?? PRO_PRICE_TABLE.USD;
  const intlLocale = currency === 'USD' ? 'en-US' : params.language === 'tr' ? 'tr-TR' : 'en-US';

  return {
    currency,
    countryCode: cleanCountry,
    starterAmount: STARTER_PRICE_USD,
    proAmount: spec.amount,
    starterFormatted: formatMoney(0, currency, 0, intlLocale, spec.symbolFallback),
    proFormatted: formatMoney(
      spec.amount,
      currency,
      spec.decimals,
      intlLocale,
      spec.symbolFallback
    ),
    usdProFormatted: formatMoney(PRO_PRICE_USD, 'USD', 2, 'en-US', '$'),
    isUsd: currency === 'USD',
  };
}
