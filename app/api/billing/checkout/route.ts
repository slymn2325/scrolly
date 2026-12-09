import { NextResponse } from 'next/server';
import { getSessionUserFromRequest } from '@/lib/auth';
import { createBillingCheckoutSession } from '@/lib/billing';
import { extractCountryHeader } from '@/lib/locale';
import { isLocalHostname } from '@/lib/originPolicy';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import type { RegionalCurrencyCode } from '@/lib/regionalPricing';
import { enforceSameOrigin, readJsonBodyWithLimit } from '@/lib/requestSecurity';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

const VALID_CURRENCIES = new Set<RegionalCurrencyCode>([
  'USD',
  'TRY',
  'EUR',
  'GBP',
  'CAD',
  'AUD',
  'CHF',
  'JPY',
  'KRW',
  'BRL',
  'MXN',
  'INR',
  'SAR',
  'AED',
  'PLN',
  'SEK',
  'AZN',
  'CNY',
  'RUB',
]);

function resolveOrigin(request: Request): string | undefined {
  try {
    const parsed = new URL(request.url);
    if (process.env.NODE_ENV !== 'production' && isLocalHostname(parsed.hostname)) {
      return parsed.origin;
    }
    if (parsed.protocol === 'https:') {
      return parsed.origin;
    }
  } catch {
    // Fall back to default site origin
  }
  return undefined;
}

export async function POST(request: Request) {
  const originErr = enforceSameOrigin(request);
  if (originErr) return originErr;

  const user = await getSessionUserFromRequest(request);
  if (!user) {
    return NextResponse.json(
      { ok: false, error: 'unauthorized' },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const ip = extractClientIp(request);
  const rl = checkRateLimit(`billing_checkout:${user.id}:${ip}`, 15, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 16 * 1024, {
    allowEmpty: true,
  });
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status, headers: NO_STORE_HEADERS }
    );
  }

  const body = parsed.data;
  const headerCountry = extractCountryHeader(request.headers);
  const countryCode =
    typeof body.countryCode === 'string' && /^[A-Za-z]{2}$/.test(body.countryCode.trim())
      ? body.countryCode.trim().toUpperCase()
      : headerCountry;
  const language = body.language === 'tr' ? 'tr' : 'en';
  const rawCurrency =
    typeof body.currency === 'string' ? body.currency.trim().toUpperCase() : '';
  const currencyOverride = VALID_CURRENCIES.has(rawCurrency as RegionalCurrencyCode)
    ? (rawCurrency as RegionalCurrencyCode)
    : null;

  try {
    const result = await createBillingCheckoutSession({
      userId: user.id,
      email: user.email,
      countryCode,
      language,
      currencyOverride,
      origin: resolveOrigin(request),
    });

    if (!result.ok) {
      const status = result.error === 'billing_not_configured' ? 503 : 502;
      return NextResponse.json(
        { ok: false, error: result.error, pricing: result.pricing },
        { status, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        checkoutUrl: result.checkoutUrl,
        provider: result.provider,
        pricing: result.pricing,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[POST /api/billing/checkout] Failed:', err);
    return NextResponse.json(
      { ok: false, error: 'checkout_failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
