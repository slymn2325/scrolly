import { NextResponse } from 'next/server';
import {
  getPendingMergeSessionFromRequest,
  getSessionUserFromRequest,
  hasPendingMergeCookieInRequest,
  PENDING_MERGE_COOKIE_NAME,
  shouldUseSecureCookie,
} from '@/lib/auth';
import { getProfileByDeviceId, isValidDeviceId } from '@/lib/dbActions';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import { readSignedDeviceIdFromRequest, setSignedDeviceCookie } from '@/lib/requestSecurity';
import type { AuthSessionResponse } from '@/types/auth';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

export async function GET(request: Request) {
  const ip = extractClientIp(request);
  const rl = await checkRateLimit(`auth_session:${ip}`, 120, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, authenticated: false, guestId: null, user: null, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  const url = new URL(request.url);
  const rawGuestId = url.searchParams.get('guestId');
  const guestId = isValidDeviceId(rawGuestId) ? rawGuestId.trim().slice(0, 128) : null;
  const boundDeviceId = readSignedDeviceIdFromRequest(request);

  try {
    const user = await getSessionUserFromRequest(request);
    const pendingMerge = user ? null : await getPendingMergeSessionFromRequest(request);

    const payload: AuthSessionResponse = user
      ? {
          ok: true,
          authenticated: true,
          guestId,
          user,
        }
      : pendingMerge
        ? {
            ok: true,
            authenticated: false,
            guestId,
            user: null,
            pendingMergeChoice: true,
            existingAccountSummary: pendingMerge.existingAccountSummary,
            guestSummary: pendingMerge.guestSummary,
          }
        : {
            ok: true,
            authenticated: false,
            guestId,
            user: null,
          };

    const response = NextResponse.json(payload, { status: 200, headers: NO_STORE_HEADERS });

    if ((user || !pendingMerge) && hasPendingMergeCookieInRequest(request)) {
      response.cookies.set(PENDING_MERGE_COOKIE_NAME, '', {
        httpOnly: true,
        sameSite: 'lax',
        secure: shouldUseSecureCookie(request),
        path: '/',
        maxAge: 0,
      });
    }

    if (guestId && !boundDeviceId) {
      const existing = await getProfileByDeviceId(guestId).catch(() => ({
        persisted: false,
        profile: null,
      }));
      if (!existing.profile?.userId || existing.profile.userId === user?.id) {
        setSignedDeviceCookie(response, guestId, request);
      }
    }

    return response;
  } catch (err) {
    console.error('[GET /api/auth/session] Failed:', err);
    const payload: AuthSessionResponse = {
      ok: true,
      authenticated: false,
      guestId,
      user: null,
    };
    return NextResponse.json(payload, { status: 200, headers: NO_STORE_HEADERS });
  }
}
