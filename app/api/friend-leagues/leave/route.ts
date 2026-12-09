import { NextResponse } from 'next/server';
import { getSessionUserFromRequest } from '@/lib/auth';
import { getProfileByDeviceId } from '@/lib/dbActions';
import {
  isValidLeagueCode,
  leaveFriendLeague,
  listUserFriendLeagues,
} from '@/lib/friendLeagues';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import {
  enforceSameOrigin,
  readJsonBodyWithLimit,
  readSignedDeviceIdFromRequest,
} from '@/lib/requestSecurity';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

export async function POST(request: Request) {
  const originErr = enforceSameOrigin(request);
  if (originErr) return originErr;

  const ip = extractClientIp(request);
  const rl = checkRateLimit(`friend_league_leave:${ip}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 4 * 1024);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status, headers: NO_STORE_HEADERS }
    );
  }
  const body = parsed.data;

  const rawCode = typeof body.code === 'string' ? body.code : '';
  if (!isValidLeagueCode(rawCode)) {
    return NextResponse.json(
      { ok: false, error: 'invalid_code' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const boundDevice = readSignedDeviceIdFromRequest(request);
  const sessionUser = await getSessionUserFromRequest(request).catch(() => null);
  if (!boundDevice && !sessionUser) {
    return NextResponse.json(
      { ok: false, error: 'unauthorized' },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  try {
    if (boundDevice) {
      const profileCheck = await getProfileByDeviceId(boundDevice).catch(() => ({
        persisted: false,
        profile: null,
      }));
      if (profileCheck.profile?.userId && profileCheck.profile.userId !== sessionUser?.id) {
        return NextResponse.json(
          { ok: false, error: 'forbidden' },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
    }

    const linkedDeviceIds = sessionUser?.linkedDeviceIds ?? [];

    const result = await leaveFriendLeague({
      code: rawCode,
      deviceId: boundDevice,
      userId: sessionUser?.id ?? null,
      linkedDeviceIds,
    });

    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const leagues = await listUserFriendLeagues({
      deviceId: boundDevice,
      userId: sessionUser?.id ?? null,
      linkedDeviceIds,
    }).catch(() => []);

    return NextResponse.json(
      {
        ok: true,
        code: result.code,
        left: result.left,
        deletedEmptyLeague: result.deletedEmptyLeague,
        leagues,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[POST /api/friend-leagues/leave] Failed:', err);
    return NextResponse.json(
      { ok: false, error: 'league_leave_failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
