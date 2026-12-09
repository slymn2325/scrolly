import {
  getLanguageMeta,
  normalizeEnabledLanguage,
  resolveEnabledLangFromAcceptLanguage,
  resolveEnabledLangFromCountry,
  type EnabledLanguageCode,
} from '@/lib/languages';

export const LANG_COOKIE_NAME = 'scrolly_lang';
export const UI_LANG_COOKIE_NAME = 'scrolly_ui_lang';
export const LANG_COOKIE_MAX_AGE = 31536000;

export type SupportedLocale = 'tr' | 'en';
export type AppLocale = EnabledLanguageCode;

const SEARCH_OR_AI_BOT_PATTERN =
  /\b(Googlebot|Google-InspectionTool|GoogleOther|AdsBot-Google|Applebot|Bingbot|msnbot|OAI-SearchBot|ChatGPT-User|GPTBot|PerplexityBot|Perplexity-User|ClaudeBot|Claude-Web|anthropic-ai|DuckDuckBot|YandexBot|Baiduspider|Slurp|facebookexternalhit|Facebot|Twitterbot|LinkedInBot|WhatsApp|Slackbot|Discordbot|TelegramBot)\b/i;

export function isSearchOrAiBot(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false;
  return SEARCH_OR_AI_BOT_PATTERN.test(userAgent);
}

export function normalizeLocale(value: unknown): SupportedLocale | null {
  if (typeof value !== 'string') return null;
  const clean = value.trim().toLowerCase();
  if (clean === 'en') return 'en';
  if (clean === 'tr') return 'tr';
  return null;
}

export function normalizeAppLocale(value: unknown): AppLocale | null {
  return normalizeEnabledLanguage(value);
}

function readNamedCookieFromHeader(
  cookieHeader: string | null | undefined,
  cookieName: string
): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const name = part.slice(0, eqIndex).trim();
    if (name !== cookieName) continue;
    const rawValue = part.slice(eqIndex + 1).trim();
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return null;
}

export function readLocaleFromCookieHeader(
  cookieHeader: string | null | undefined
): SupportedLocale | null {
  const uiVal = readNamedCookieFromHeader(cookieHeader, UI_LANG_COOKIE_NAME);
  const normalizedUi = normalizeLocale(uiVal);
  if (normalizedUi) return normalizedUi;

  const legacyVal = readNamedCookieFromHeader(cookieHeader, LANG_COOKIE_NAME);
  return normalizeLocale(legacyVal);
}

export function readAppLocaleFromCookieHeader(
  cookieHeader: string | null | undefined
): AppLocale | null {
  const uiVal = readNamedCookieFromHeader(cookieHeader, UI_LANG_COOKIE_NAME);
  const normalizedUi = normalizeAppLocale(uiVal);
  if (normalizedUi) return normalizedUi;

  const legacyVal = readNamedCookieFromHeader(cookieHeader, LANG_COOKIE_NAME);
  return normalizeAppLocale(legacyVal);
}

export function extractCountryHeader(headers: Pick<Headers, 'get'>): string | null {
  const rawCountry =
    headers.get('cf-ipcountry') ||
    headers.get('x-country-code') ||
    headers.get('x-vercel-ip-country') ||
    '';
  const country = rawCountry.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(country) || country === 'XX' || country === 'T1') {
    return null;
  }
  return country;
}

export function detectLocaleFromCountryHeader(
  headers: Pick<Headers, 'get'>
): SupportedLocale | null {
  const country = extractCountryHeader(headers);
  if (!country) {
    return null;
  }
  if (country === 'TR' || country === 'CY') {
    return 'tr';
  }
  return 'en';
}

export function detectAppLocaleFromCountryHeader(
  headers: Pick<Headers, 'get'>
): AppLocale | null {
  const country = extractCountryHeader(headers);
  return resolveEnabledLangFromCountry(country);
}

export function detectLocaleFromAcceptLanguage(
  acceptLanguage: string | null | undefined
): SupportedLocale {
  if (!acceptLanguage) return 'en';
  const entries = acceptLanguage.split(',');
  for (const entry of entries) {
    const [rawTag, ...params] = entry.split(';');
    const tag = (rawTag || '').trim();
    if (!tag) continue;
    const isZeroQ = params.some((param) => /^q=0(?:\.0+)?$/i.test(param.trim()));
    if (isZeroQ) continue;
    if (/^tr(?:-|$)/i.test(tag)) {
      return 'tr';
    }
  }
  return 'en';
}

export function detectAppLocaleFromAcceptLanguage(
  acceptLanguage: string | null | undefined
): AppLocale {
  return resolveEnabledLangFromAcceptLanguage(acceptLanguage) ?? 'en';
}

export function detectInitialLocaleFromHeaders(
  headers: Pick<Headers, 'get'>
): SupportedLocale {
  return (
    detectLocaleFromCountryHeader(headers) ??
    detectLocaleFromAcceptLanguage(headers.get('accept-language'))
  );
}

export function detectInitialAppLocaleFromHeaders(
  headers: Pick<Headers, 'get'>
): AppLocale {
  return (
    detectAppLocaleFromCountryHeader(headers) ??
    detectAppLocaleFromAcceptLanguage(headers.get('accept-language'))
  );
}

// ============================================================================
// Lightweight In-Memory LRU IP-to-Country Resolver (max 5000 entries, 24h TTL)
// ============================================================================

const GEO_LRU_MAX_ENTRIES = 5_000;
const GEO_LRU_TTL_MS = 24 * 60 * 60 * 1000;
const GEO_NEGATIVE_TTL_MS = 10 * 60 * 1000;
const GEO_LOOKUP_TIMEOUT_MS = 400;

interface GeoCacheEntry {
  country: string | null;
  expiresAt: number;
}

declare global {
  var __scrollyIpCountryLru: Map<string, GeoCacheEntry> | undefined;
}

function getIpCountryCache(): Map<string, GeoCacheEntry> {
  if (!globalThis.__scrollyIpCountryLru) {
    globalThis.__scrollyIpCountryLru = new Map<string, GeoCacheEntry>();
  }
  return globalThis.__scrollyIpCountryLru;
}

function normalizeCandidateIp(raw: string): string {
  let clean = raw.trim().slice(0, 128);
  if (clean.startsWith('[') && clean.includes(']')) {
    clean = clean.slice(1, clean.indexOf(']'));
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(clean)) {
    clean = clean.slice(0, clean.lastIndexOf(':'));
  }
  if (clean.toLowerCase().startsWith('::ffff:')) {
    clean = clean.slice(7);
  }
  return clean;
}

function isPrivateOrLocalIp(ip: string): boolean {
  if (!ip) return true;
  const lower = ip.toLowerCase();
  if (lower === 'localhost' || lower === '::1' || lower === '::') {
    return true;
  }

  // IPv4 checks
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(lower)) {
    const octets = lower.split('.').map(Number);
    if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  // IPv6 private / link-local / ULA / documentation checks
  if (lower.includes(':')) {
    if (
      lower.startsWith('fe80:') ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('ff') ||
      lower.startsWith('2001:db8:')
    ) {
      return true;
    }
    return !/^[0-9a-f:]+$/i.test(lower);
  }

  return true;
}

export function extractPublicClientIpFromHeaders(headers: Pick<Headers, 'get'>): string | null {
  const cfIp = headers.get('cf-connecting-ip');
  if (cfIp) {
    const clean = normalizeCandidateIp(cfIp);
    if (!isPrivateOrLocalIp(clean)) return clean;
  }

  const xff = headers.get('x-forwarded-for');
  if (xff) {
    for (const part of xff.split(',')) {
      const clean = normalizeCandidateIp(part);
      if (!isPrivateOrLocalIp(clean)) return clean;
    }
  }

  const realIp = headers.get('x-real-ip');
  if (realIp) {
    const clean = normalizeCandidateIp(realIp);
    if (!isPrivateOrLocalIp(clean)) return clean;
  }

  return null;
}

function readGeoLru(ip: string): string | null | undefined {
  const cache = getIpCountryCache();
  const entry = cache.get(ip);
  if (!entry) return undefined;
  if (Date.now() >= entry.expiresAt) {
    cache.delete(ip);
    return undefined;
  }
  // Touch LRU position
  cache.delete(ip);
  cache.set(ip, entry);
  return entry.country;
}

function writeGeoLru(ip: string, country: string | null): void {
  const cache = getIpCountryCache();
  if (cache.has(ip)) {
    cache.delete(ip);
  } else if (cache.size >= GEO_LRU_MAX_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }
  cache.set(ip, {
    country,
    expiresAt: Date.now() + (country ? GEO_LRU_TTL_MS : GEO_NEGATIVE_TTL_MS),
  });
}

export async function resolveCountryFromIpHeaders(
  headers: Pick<Headers, 'get'>
): Promise<string | null> {
  if (process.env.GEOIP_LOOKUP_ENABLED === 'false') {
    return null;
  }
  if (isSearchOrAiBot(headers.get('user-agent'))) {
    return null;
  }

  const ip = extractPublicClientIpFromHeaders(headers);
  if (!ip) return null;

  const cached = readGeoLru(ip);
  if (cached !== undefined) {
    return cached;
  }

  try {
    const endpoint = `https://api.country.is/${encodeURIComponent(ip)}`;
    const response = await fetch(endpoint, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(GEO_LOOKUP_TIMEOUT_MS),
    });
    if (!response.ok) {
      writeGeoLru(ip, null);
      return null;
    }
    const data = (await response.json()) as { country?: unknown };
    const code =
      typeof data?.country === 'string' ? data.country.trim().toUpperCase() : '';
    const valid = /^[A-Z]{2}$/.test(code) && code !== 'XX' && code !== 'T1' ? code : null;
    writeGeoLru(ip, valid);
    return valid;
  } catch {
    writeGeoLru(ip, null);
    return null;
  }
}

export async function detectAppLocaleFromHeadersAsync(
  headers: Pick<Headers, 'get'>
): Promise<AppLocale> {
  const headerCountry = extractCountryHeader(headers);
  if (headerCountry) {
    return (
      resolveEnabledLangFromCountry(headerCountry) ??
      detectAppLocaleFromAcceptLanguage(headers.get('accept-language'))
    );
  }

  const ipCountry = await resolveCountryFromIpHeaders(headers);
  if (ipCountry) {
    const fromIp = resolveEnabledLangFromCountry(ipCountry);
    if (fromIp) return fromIp;
  }

  return detectAppLocaleFromAcceptLanguage(headers.get('accept-language'));
}

export function resolveApiLocale(
  request: Request,
  explicitLocale?: unknown,
  fallbackLang?: unknown
): SupportedLocale {
  return (
    normalizeLocale(explicitLocale) ??
    normalizeLocale(fallbackLang) ??
    readLocaleFromCookieHeader(request.headers.get('cookie')) ??
    detectLocaleFromCountryHeader(request.headers) ??
    detectLocaleFromAcceptLanguage(request.headers.get('accept-language'))
  );
}

export function resolveApiAppLocale(
  request: Request,
  explicitLocale?: unknown,
  fallbackLang?: unknown
): AppLocale {
  return (
    normalizeAppLocale(explicitLocale) ??
    normalizeAppLocale(fallbackLang) ??
    readAppLocaleFromCookieHeader(request.headers.get('cookie')) ??
    detectInitialAppLocaleFromHeaders(request.headers)
  );
}

export function readLanguageCookie(): SupportedLocale | null {
  if (typeof document === 'undefined') return null;
  try {
    return readLocaleFromCookieHeader(document.cookie);
  } catch {
    return null;
  }
}

function normalizeLanguageTagToSupportedLocale(value: unknown): SupportedLocale | null {
  if (typeof value !== 'string') return null;
  const clean = value.trim().toLowerCase();
  if (!clean) return null;
  if (clean === 'en' || clean.startsWith('en-')) return 'en';
  if (clean === 'tr' || clean.startsWith('tr-')) return 'tr';
  return null;
}

function isEnglishPathname(pathname: string | null | undefined): boolean {
  if (typeof pathname !== 'string') return false;
  const cleanPath = pathname.split(/[?#]/)[0]?.trim() ?? '';
  return /^\/en(?:\/|$)/i.test(cleanPath);
}

export interface ClientErrorLocaleInput {
  lang?: unknown;
  pathname?: string | null;
  cookie?: string | null;
  documentLang?: string | null;
  navigatorLanguage?: string | null;
}

export function resolveClientErrorLocale(
  input?: ClientErrorLocaleInput
): SupportedLocale {
  const explicit = normalizeLocale(input?.lang);
  if (explicit) return explicit;

  let pathname: string | null | undefined =
    input && 'pathname' in input ? input.pathname : undefined;
  if (pathname === undefined && typeof window !== 'undefined') {
    try {
      pathname = window.location?.pathname ?? null;
    } catch {
      pathname = null;
    }
  }
  if (isEnglishPathname(pathname)) {
    return 'en';
  }

  let cookieLocale: SupportedLocale | null;
  if (input && 'cookie' in input) {
    cookieLocale = readLocaleFromCookieHeader(input.cookie);
  } else {
    try {
      cookieLocale = readLanguageCookie();
    } catch {
      cookieLocale = null;
    }
  }
  if (cookieLocale) return cookieLocale;

  let docLang: string | null | undefined =
    input && 'documentLang' in input ? input.documentLang : undefined;
  if (docLang === undefined && typeof document !== 'undefined') {
    try {
      docLang = document.documentElement?.lang ?? null;
    } catch {
      docLang = null;
    }
  }
  const normalizedDocLang = normalizeLanguageTagToSupportedLocale(docLang);
  if (normalizedDocLang) return normalizedDocLang;

  let navLang: string | null | undefined =
    input && 'navigatorLanguage' in input ? input.navigatorLanguage : undefined;
  if (
    navLang === undefined &&
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined'
  ) {
    try {
      navLang = navigator.language ?? null;
    } catch {
      navLang = null;
    }
  }
  const normalizedNavLang = normalizeLanguageTagToSupportedLocale(navLang);
  if (normalizedNavLang) return normalizedNavLang;

  return 'tr';
}

export interface ErrorRecoveryContentInput extends ClientErrorLocaleInput {
  fallbackTitle?: string | null;
  digest?: string | null;
}

export interface ErrorRecoveryContent {
  lang: SupportedLocale;
  pageTitle: string;
  heading: string;
  subtitle: string;
  tryAgainLabel: string;
  homeLabel: string;
  homeHref: '/' | '/en';
  supportLabel: string;
  supportHref: '/iletisim' | '/contact?lang=en';
  digest: string | null;
  digestLabel: string | null;
}

export function getErrorRecoveryContent(
  input?: ErrorRecoveryContentInput
): ErrorRecoveryContent {
  const lang = resolveClientErrorLocale(input);
  const isEn = lang === 'en';
  const trimmedFallbackTitle =
    typeof input?.fallbackTitle === 'string' ? input.fallbackTitle.trim() : '';
  const trimmedDigest =
    typeof input?.digest === 'string' ? input.digest.trim() : '';

  return {
    lang,
    pageTitle: isEn ? 'Scrolly — Something went wrong' : 'Scrolly — Bir şeyler ters gitti',
    heading:
      trimmedFallbackTitle || (isEn ? 'Something went wrong' : 'Bir şeyler ters gitti'),
    subtitle: isEn
      ? 'Try again, or return home to keep exploring.'
      : 'Tekrar dene veya keşfetmeye devam etmek için ana sayfaya dön.',
    tryAgainLabel: isEn ? 'Try again' : 'Tekrar dene',
    homeLabel: isEn ? 'Home' : 'Ana sayfa',
    homeHref: isEn ? '/en' : '/',
    supportLabel: isEn
      ? 'Need help? Contact support'
      : 'Yardıma mı ihtiyacın var? Destekle iletişime geç',
    supportHref: isEn ? '/contact?lang=en' : '/iletisim',
    digest: trimmedDigest || null,
    digestLabel: trimmedDigest
      ? isEn
        ? `Error reference: ${trimmedDigest}`
        : `Hata referansı: ${trimmedDigest}`
      : null,
  };
}

export function readUiLanguageCookie(): AppLocale | null {
  if (typeof document === 'undefined') return null;
  return readAppLocaleFromCookieHeader(document.cookie);
}

export function writeUiLanguageCookie(lang: AppLocale | SupportedLocale): void {
  if (typeof document === 'undefined') return;
  const safe = normalizeAppLocale(lang) ?? 'en';
  const isHttps =
    typeof window !== 'undefined' && window.location.protocol === 'https:';
  const suffix = `Path=/; Max-Age=${LANG_COOKIE_MAX_AGE}; SameSite=Lax${isHttps ? '; Secure' : ''}`;
  document.cookie = `${UI_LANG_COOKIE_NAME}=${safe}; ${suffix}`;
  if (safe === 'tr' || safe === 'en') {
    document.cookie = `${LANG_COOKIE_NAME}=${safe}; ${suffix}`;
  }
}

export function writeLanguageCookie(lang: SupportedLocale | AppLocale): void {
  writeUiLanguageCookie(lang);
}

export function getDirectionForLocale(lang: string | null | undefined): 'ltr' | 'rtl' {
  return getLanguageMeta(lang)?.dir ?? 'ltr';
}

export interface LangDirProps {
  lang?: string;
  dir?: 'ltr' | 'rtl';
}

export function getLangDirProps(
  code: string | null | undefined,
  fallback?: string
): LangDirProps {
  const meta = getLanguageMeta(code) ?? (fallback ? getLanguageMeta(fallback) : undefined);
  if (!meta) return {};
  return {
    lang: meta.code,
    dir: meta.dir,
  };
}
