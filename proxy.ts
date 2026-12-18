import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import {
  ATTRIBUTION_COOKIE_MAX_AGE,
  ATTRIBUTION_COOKIE_NAME,
  extractAttributionFromUrlAndHeaders,
  serializeAttributionCookie,
} from '@/lib/attribution';
import { ENABLED_LANG_CODES } from '@/lib/languages';
import {
  LANG_COOKIE_NAME,
  UI_LANG_COOKIE_NAME,
  LANG_COOKIE_MAX_AGE,
  detectAppLocaleFromHeadersAsync,
  isSearchOrAiBot,
  normalizeAppLocale,
  type AppLocale,
} from '@/lib/locale';
import { sanitizeInternalRedirectPath, verifySameOriginRequest } from '@/lib/originPolicy';
import { buildEmbedContentSecurityPolicy, getStoryEmbedPolicy } from '@/lib/stories';
import { resolveFactByKartSlug } from '@/lib/turkishSeoServer';
import { categoryIdToRouteSlug } from '@/utils/factsData';
import { looksLikeIpaPhonetic } from '@/utils/phoneticDisplay';
import { findTurkishCategoryHub } from '@/utils/turkishSeo';

function urlPrefixLanguageForRequest(pathname: string): AppLocale | null {
  for (const code of ENABLED_LANG_CODES) {
    if (pathname === `/${code}` || pathname.startsWith(`/${code}/`)) {
      return code;
    }
  }
  return null;
}

function queryLanguageForRequest(request: NextRequest): AppLocale | null {
  return normalizeAppLocale(request.nextUrl.searchParams.get('lang'));
}

/** `?lang=en` on a path that already has an English URL becomes that URL. */
async function englishPathFor(pathname: string): Promise<string | null> {
  if (pathname === '/') return '/en';
  const fact = /^\/fact\/([^/]+)$/u.exec(pathname);
  if (fact?.[1]) return `/en/fact/${fact[1]}`;
  const category = /^\/category\/([^/]+)$/u.exec(pathname);
  if (category?.[1]) return `/en/category/${category[1]}`;
  const kart = /^\/kart\/([^/]+)$/u.exec(pathname);
  if (kart?.[1]) {
    const resolved = await resolveFactByKartSlug(kart[1]).catch(() => null);
    if (resolved) {
      return `/en/fact/${encodeURIComponent(resolved.entry.primarySlug)}`;
    }
    return `/en/fact/${kart[1]}`;
  }
  const kategori = /^\/kategori\/([^/]+)$/u.exec(pathname);
  if (kategori?.[1]) {
    const matched = findTurkishCategoryHub(kategori[1]);
    if (matched?.hub.kind === 'topic' && matched.hub.categoryIds.length === 1) {
      const englishSlug = categoryIdToRouteSlug(matched.hub.categoryIds[0]);
      return `/en/category/${encodeURIComponent(englishSlug)}`;
    }
    return '/en';
  }
  return null;
}

async function redirectEnglishQuery(request: NextRequest): Promise<NextResponse | null> {
  const url = request.nextUrl;
  if (url.searchParams.get('lang') !== 'en') return null;
  const candidate = await englishPathFor(url.pathname);
  if (!candidate) return null;
  const pathname = sanitizeInternalRedirectPath(candidate, '');
  if (!pathname || !pathname.startsWith('/') || pathname.startsWith('//')) return null;
  const dest = url.clone();
  dest.pathname = pathname;
  dest.searchParams.delete('lang');
  return NextResponse.redirect(dest, 308);
}

function isPrivateDuelPath(pathname: string): boolean {
  return pathname === '/duello' || pathname.startsWith('/duello/') || pathname.startsWith('/en/duel/');
}

const SINGLE_SEGMENT_IPA_RE = /[ˈˌːəɪʊæɒʌɜʃʒθðŋɡɾɑɔɛ]/u;

export function isSingleSegmentIpaPath(pathname: string): boolean {
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    // Keep raw pathname if percent-decoding fails
  }
  const trimmed = decoded.replace(/^\/+|\/+$/g, '');
  if (!trimmed || trimmed.includes('/')) return false;
  if (trimmed.includes('\u200b')) return true;
  if (SINGLE_SEGMENT_IPA_RE.test(trimmed)) return true;
  return looksLikeIpaPhonetic(`/${trimmed}`);
}

const PUBLIC_STORY_COMPLETE_POST_RE = /^\/api\/stories\/[a-zA-Z0-9_-]{4,40}$/u;
const EMBED_STORY_PATH_RE = /^\/embed\/([^/]+)$/u;

export function extractEmbedStoryId(pathname: string): string {
  const embedMatch = EMBED_STORY_PATH_RE.exec(pathname);
  if (!embedMatch?.[1]) return '';
  try {
    return decodeURIComponent(embedMatch[1]);
  } catch {
    return '';
  }
}

function setUiLangCookie(
  response: NextResponse,
  request: NextRequest,
  lang: AppLocale
): void {
  const currentUiCookie = normalizeAppLocale(request.cookies.get(UI_LANG_COOKIE_NAME)?.value);
  if (currentUiCookie === lang) return;
  response.cookies.set({
    name: UI_LANG_COOKIE_NAME,
    value: lang,
    path: '/',
    maxAge: LANG_COOKIE_MAX_AGE,
    sameSite: 'lax',
    httpOnly: false,
    secure: request.nextUrl.protocol === 'https:',
  });
}

function setFirstTouchAttributionCookie(
  response: NextResponse,
  request: NextRequest
): void {
  if (request.cookies.get(ATTRIBUTION_COOKIE_NAME)?.value) return;
  const captured = extractAttributionFromUrlAndHeaders(
    request.nextUrl,
    request.headers.get('referer')
  );
  const serialized = serializeAttributionCookie(captured);
  if (!serialized) return;
  response.cookies.set({
    name: ATTRIBUTION_COOKIE_NAME,
    value: serialized,
    path: '/',
    maxAge: ATTRIBUTION_COOKIE_MAX_AGE,
    sameSite: 'lax',
    httpOnly: false,
    secure: request.nextUrl.protocol === 'https:',
  });
}

export function isTurkishDefaultCanonicalPath(pathname: string): boolean {
  return (
    pathname === '/studio' ||
    pathname === '/publishers' ||
    pathname === '/daily' ||
    pathname === '/contact' ||
    pathname === '/about' ||
    pathname === '/privacy' ||
    pathname === '/cookies' ||
    pathname === '/terms' ||
    pathname === '/hakkimizda' ||
    pathname === '/gizlilik-politikasi' ||
    pathname === '/cerez-politikasi' ||
    pathname === '/kullanim-kosullari' ||
    pathname === '/iletisim' ||
    pathname.startsWith('/collections/') ||
    pathname.startsWith('/fact/') ||
    pathname.startsWith('/category/') ||
    pathname.startsWith('/kart/') ||
    pathname.startsWith('/kategori/') ||
    pathname.startsWith('/kelime/')
  );
}

const CRAWLER_BYPASS_PATHS = new Set([
  '/ads.txt',
  '/robots.txt',
  '/llms.txt',
  '/llms-full.txt',
]);

export async function proxy(request: NextRequest) {
  if (CRAWLER_BYPASS_PATHS.has(request.nextUrl.pathname)) {
    return NextResponse.next();
  }

  if (request.nextUrl.pathname.startsWith('/api/')) {
    const isIframeCompletionPost =
      request.method === 'POST' &&
      PUBLIC_STORY_COMPLETE_POST_RE.test(request.nextUrl.pathname);

    if (!isIframeCompletionPost) {
      const verdict = verifySameOriginRequest(request);
      if (!verdict.ok) {
        return NextResponse.json(
          { ok: false, error: 'forbidden_origin' },
          {
            status: 403,
            headers: { 'Cache-Control': 'no-store, max-age=0' },
          }
        );
      }
    }
    return NextResponse.next();
  }

  if (isSingleSegmentIpaPath(request.nextUrl.pathname)) {
    const vocabDest = request.nextUrl.clone();
    vocabDest.pathname = '/';
    vocabDest.search = '?category=vocabulary';
    return NextResponse.redirect(vocabDest, 301);
  }

  const isBot = isSearchOrAiBot(request.headers.get('user-agent'));

  const redirected = await redirectEnglishQuery(request);
  if (redirected) {
    if (!isBot) {
      setFirstTouchAttributionCookie(redirected, request);
    }
    return redirected;
  }

  const { pathname } = request.nextUrl;
  const urlPrefixLang = urlPrefixLanguageForRequest(pathname);
  const queryLang = queryLanguageForRequest(request);
  const explicitUrlLang = urlPrefixLang ?? queryLang;
  const cookieLang =
    normalizeAppLocale(request.cookies.get(UI_LANG_COOKIE_NAME)?.value) ??
    normalizeAppLocale(request.cookies.get(LANG_COOKIE_NAME)?.value);
  const isTurkishDefaultCanonical = isTurkishDefaultCanonicalPath(pathname);
  const isTurkishCanonicalPath = pathname === '/' || isTurkishDefaultCanonical;

  const detectedLang: AppLocale = isBot
    ? explicitUrlLang ?? (isTurkishCanonicalPath ? 'tr' : cookieLang ?? 'tr')
    : explicitUrlLang ?? cookieLang ?? (await detectAppLocaleFromHeadersAsync(request.headers));

  if (
    pathname === '/' &&
    explicitUrlLang === null &&
    !isBot &&
    (request.method === 'GET' || request.method === 'HEAD')
  ) {
    if (detectedLang === 'en') {
      const dest = request.nextUrl.clone();
      dest.pathname = '/en';
      const redirectResponse = NextResponse.redirect(dest, {
        status: 307,
        headers: {
          'Cache-Control': 'private, no-store, max-age=0',
          Vary: 'Cookie, CF-IPCountry, X-Country-Code, X-Vercel-IP-Country, Accept-Language',
          'x-detected-lang': detectedLang,
          'x-scrolly-lang': detectedLang,
        },
      });
      setUiLangCookie(redirectResponse, request, detectedLang);
      setFirstTouchAttributionCookie(redirectResponse, request);
      return redirectResponse;
    }
  }

  const scrollyLang: AppLocale = isBot
    ? explicitUrlLang ?? (isTurkishCanonicalPath ? 'tr' : cookieLang ?? 'tr')
    : isTurkishDefaultCanonical && explicitUrlLang === null
      ? 'tr'
      : detectedLang;

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-detected-lang', detectedLang);
  requestHeaders.set('x-scrolly-lang', scrollyLang);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('x-detected-lang', detectedLang);
  response.headers.set('x-scrolly-lang', scrollyLang);
  response.headers.set('Content-Language', scrollyLang);

  if (!isBot) {
    setUiLangCookie(response, request, detectedLang);
    setFirstTouchAttributionCookie(response, request);
  }

  if (isPrivateDuelPath(pathname)) {
    response.headers.set('X-Robots-Tag', 'noindex, follow');
  }
  if (pathname === '/embed' || pathname.startsWith('/embed/')) {
    const storyId = extractEmbedStoryId(pathname);
    const policy = storyId ? await getStoryEmbedPolicy(storyId).catch(() => null) : null;
    response.headers.set('Content-Security-Policy', buildEmbedContentSecurityPolicy(policy));
    if (!policy || !policy.isPublic || !policy.allowEmbed) {
      response.headers.set('X-Frame-Options', 'SAMEORIGIN');
    }
  }
  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|ads\\.txt$|robots\\.txt$|api(?:/|$)|.*\\.(?:png|jpg|jpeg|gif|webp|avif|svg|ico|css|js|mjs|map|txt|xml|json|woff|woff2|ttf|eot|otf|webmanifest|mp4|webm|mp3|wav|pdf)$).*)',
    '/api/:path*',
  ],
};
