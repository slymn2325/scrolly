import { NextResponse } from 'next/server';
import {
  canonicalizeEmail,
  getSessionUserFromRequest,
  isValidEmailFormat,
  normalizeEmail,
} from '@/lib/auth';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import { enforceSameOrigin, readJsonBodyWithLimit } from '@/lib/requestSecurity';
import { createStudioWaitlistEntry } from '@/lib/studioWaitlist';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

interface WaitlistPayload {
  email?: unknown;
  name?: unknown;
  triggerSource?: unknown;
  trigger_source?: unknown;
  currency?: unknown;
  countryCode?: unknown;
  country_code?: unknown;
  language?: unknown;
  lang?: unknown;
  organization?: unknown;
}

export async function POST(request: Request) {
  const originErr = enforceSameOrigin(request);
  if (originErr) return originErr;

  const clientIp = extractClientIp(request);
  const ipLimit = await checkRateLimit(`studio_waitlist_ip:${clientIp}`, 12, 10 * 60_000);
  if (!ipLimit.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      {
        status: 429,
        headers: { ...NO_STORE_HEADERS, 'Retry-After': String(ipLimit.retryAfterSec) },
      }
    );
  }

  const parsed = await readJsonBodyWithLimit<WaitlistPayload>(request, 16 * 1024);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status, headers: NO_STORE_HEADERS }
    );
  }

  const body = parsed.data;
  const sessionUser = await getSessionUserFromRequest(request).catch(() => null);

  const rawEmailInput =
    typeof body.email === 'string' && body.email.trim()
      ? body.email
      : sessionUser?.email || '';

  if (/[\r\n\0]/.test(rawEmailInput)) {
    return NextResponse.json(
      { ok: false, error: 'invalid_email' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const email = normalizeEmail(rawEmailInput);
  if (!isValidEmailFormat(email)) {
    return NextResponse.json(
      { ok: false, error: 'invalid_email' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const canonicalEmail = canonicalizeEmail(email);
  const emailLimit = await checkRateLimit(`studio_waitlist_email:${canonicalEmail}`, 6, 10 * 60_000);
  if (!emailLimit.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      {
        status: 429,
        headers: { ...NO_STORE_HEADERS, 'Retry-After': String(emailLimit.retryAfterSec) },
      }
    );
  }

  try {
    const entry = await createStudioWaitlistEntry({
      userId: sessionUser?.id ?? null,
      email,
      name: typeof body.name === 'string' ? body.name : sessionUser?.nickname ?? '',
      triggerSource: body.triggerSource ?? body.trigger_source,
      currency: body.currency,
      countryCode: body.countryCode ?? body.country_code,
      language: body.language ?? body.lang,
      organization: body.organization,
    });

    return NextResponse.json(
      {
        ok: true,
        id: entry.id,
        triggerSource: entry.triggerSource,
        currency: entry.currency,
        countryCode: entry.countryCode,
      },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[POST /api/studio/waitlist] Failed:', err);
    return NextResponse.json(
      { ok: false, error: 'waitlist_submit_failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
