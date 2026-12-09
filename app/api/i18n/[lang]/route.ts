import { NextResponse } from 'next/server';
import { loadUiStrings } from '@/i18n/lazyLoader';
import { getUiTranslationsServer } from '@/lib/db';
import { getLanguageMeta, isEnabledLanguage } from '@/lib/languages';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

const CACHE_PUBLIC_HEADERS = {
  'Cache-Control': 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400',
};

interface RouteContext {
  params: Promise<{ lang: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const ip = extractClientIp(request);
  const rl = await checkRateLimit(`i18n_get:${ip}`, 180, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  const { lang: rawLang } = await context.params;
  const cleanLang = (rawLang || '').trim().toLowerCase();
  if (!isEnabledLanguage(cleanLang)) {
    return NextResponse.json(
      { ok: false, error: 'unsupported_language' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const [baseStrings, dbStrings] = await Promise.all([
      loadUiStrings(cleanLang),
      getUiTranslationsServer(cleanLang).catch(() => null),
    ]);

    const merged: Record<string, string> = { ...baseStrings };
    if (dbStrings) {
      for (const [key, value] of Object.entries(dbStrings)) {
        if (typeof value === 'string' && value.trim().length > 0) {
          merged[key] = value;
        }
      }
    }

    const meta = getLanguageMeta(cleanLang);
    return NextResponse.json(
      {
        ok: true,
        lang: cleanLang,
        dir: meta?.dir ?? 'ltr',
        nativeName: meta?.nativeName ?? cleanLang,
        source: dbStrings ? 'postgres' : 'local',
        strings: merged,
      },
      { status: 200, headers: CACHE_PUBLIC_HEADERS }
    );
  } catch (err) {
    console.error(`[GET /api/i18n/${cleanLang}] Error:`, err);
    return NextResponse.json(
      { ok: false, error: 'i18n_unavailable' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
