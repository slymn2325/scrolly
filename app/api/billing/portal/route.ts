import { NextResponse } from 'next/server';
import { getSessionUserFromRequest } from '@/lib/auth';
import { createBillingPortalSession } from '@/lib/billing';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import { enforceSameOrigin } from '@/lib/requestSecurity';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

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
  const rl = checkRateLimit(`billing_portal:${user.id}:${ip}`, 15, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  try {
    const result = await createBillingPortalSession(user.id);
    if (!result.ok) {
      const status = result.error === 'no_subscription' ? 404 : 503;
      return NextResponse.json(
        { ok: false, error: result.error },
        { status, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { ok: true, portalUrl: result.portalUrl },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[POST /api/billing/portal] Failed:', err);
    return NextResponse.json(
      { ok: false, error: 'portal_failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
