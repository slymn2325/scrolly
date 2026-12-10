import { NextResponse } from 'next/server';
import { getSessionUserFromRequest } from '@/lib/auth';
import { isValidChallengeCode, recordChallengeAttempt } from '@/lib/challenges';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import {
  enforceSameOrigin,
  mintDuelActorId,
  readJsonBodyWithLimit,
  readSignedDuelActorFromRequest,
  setSignedDuelActorCookie,
} from '@/lib/requestSecurity';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

export async function POST(request: Request, context: { params: Promise<{ code: string }> }) {
  const originErr = enforceSameOrigin(request);
  if (originErr) return originErr;

  const ip = extractClientIp(request);
  const sessionUser = await getSessionUserFromRequest(request).catch(() => null);
  const existingCookieActor = readSignedDuelActorFromRequest(request);
  const actorRateKey = sessionUser
    ? `u:${sessionUser.id}`
    : existingCookieActor
      ? `a:${existingCookieActor}`
      : null;

  if (actorRateKey) {
    const rlActor = checkRateLimit(`challenge_attempt_actor:${actorRateKey}`, 30, 60_000);
    if (!rlActor.allowed) {
      return NextResponse.json(
        { ok: false, error: 'rate_limited' },
        {
          status: 429,
          headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rlActor.retryAfterSec) },
        }
      );
    }
  }
  const rlIp = checkRateLimit(`challenge_attempt_ip:${ip}`, 600, 60_000);
  if (!rlIp.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rlIp.retryAfterSec) } }
    );
  }

  const { code } = await context.params;
  if (!isValidChallengeCode(code)) {
    return NextResponse.json(
      { ok: false, error: 'invalid_code' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 16 * 1024);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status, headers: NO_STORE_HEADERS }
    );
  }
  const body = parsed.data;

  const mintedActor = !sessionUser && !existingCookieActor ? mintDuelActorId() : null;
  const actorKey = sessionUser ? `u:${sessionUser.id}` : `a:${existingCookieActor || mintedActor}`;

  try {
    const result = await recordChallengeAttempt({
      code,
      challengerNickname:
        typeof body.challengerNickname === 'string'
          ? body.challengerNickname
          : typeof body.nickname === 'string'
            ? body.nickname
            : undefined,
      actorKey,
      selectedOptionIndices: body.selectedOptionIndices,
      elapsedSec: body.elapsedSec,
      lang: body.lang === 'en' ? 'en' : body.lang === 'tr' ? 'tr' : undefined,
    });

    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error },
        { status: result.status, headers: NO_STORE_HEADERS }
      );
    }

    const response = NextResponse.json(
      {
        ok: true,
        attempt: result.attempt,
        attempts: result.attempts,
      },
      { status: 201, headers: NO_STORE_HEADERS }
    );
    if (mintedActor) {
      setSignedDuelActorCookie(response, mintedActor, request);
    }
    return response;
  } catch (err) {
    console.error('[POST /api/challenges/[code]/attempts] Failed:', err);
    return NextResponse.json(
      { ok: false, error: 'challenge_attempt_failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
