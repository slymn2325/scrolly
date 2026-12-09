import { NextResponse } from 'next/server';
import { getSessionUserFromRequest } from '@/lib/auth';
import { getProfileByDeviceId, isValidDeviceId } from '@/lib/dbActions';
import {
  filterKnownCardIds,
  issueQuizSessionToken,
  loadVerificationCatalog,
  normalizeVerificationLang,
  type QuizVerificationMode,
} from '@/lib/quizVerification';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import {
  enforceSameOrigin,
  readJsonBodyWithLimit,
  readSignedDeviceIdFromRequest,
  setSignedDeviceCookie,
} from '@/lib/requestSecurity';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

export async function POST(request: Request) {
  const originErr = enforceSameOrigin(request);
  if (originErr) return originErr;

  const ip = extractClientIp(request);
  const rl = checkRateLimit(`quiz_session:${ip}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 8 * 1024);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status, headers: NO_STORE_HEADERS }
    );
  }
  const body = parsed.data;

  try {
    const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
    if (!isValidDeviceId(deviceId)) {
      return NextResponse.json(
        { ok: false, error: 'invalid_device_id' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const boundDeviceId = readSignedDeviceIdFromRequest(request);
    const sessionUser = await getSessionUserFromRequest(request).catch(() => null);
    const existing = await getProfileByDeviceId(deviceId).catch(() => ({
      persisted: false,
      profile: null,
    }));

    if (
      (existing.profile?.userId && sessionUser?.id !== existing.profile.userId) ||
      (boundDeviceId &&
        boundDeviceId !== deviceId &&
        !(
          sessionUser &&
          (existing.profile?.userId === sessionUser.id ||
            sessionUser.linkedDeviceIds.includes(deviceId))
        ))
    ) {
      return NextResponse.json(
        { ok: false, error: 'forbidden' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const rawMode = String(body.mode || 'daily');
    const mode: QuizVerificationMode =
      rawMode === 'weekly' || rawMode === 'memory' || rawMode === 'duel'
        ? rawMode
        : 'daily';
    const lang = normalizeVerificationLang(body.lang);

    const catalog = await loadVerificationCatalog();
    const cardIds = filterKnownCardIds(catalog, body.cardIds, mode);
    if (cardIds.length === 0) {
      return NextResponse.json(
        { ok: false, error: 'invalid_card_ids' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { token, payload } = issueQuizSessionToken({
      deviceId,
      mode,
      cardIds,
      lang,
    });

    const response = NextResponse.json(
      {
        ok: true,
        sessionToken: token,
        cardIds: payload.cardIds,
        startedAt: new Date(payload.startedAtMs).toISOString(),
      },
      { headers: NO_STORE_HEADERS }
    );

    if (!boundDeviceId && (!existing.profile?.userId || existing.profile.userId === sessionUser?.id)) {
      setSignedDeviceCookie(response, deviceId, request);
    }

    return response;
  } catch (err) {
    console.error('[API /api/quiz/session POST] Error:', err);
    return NextResponse.json(
      { ok: false, error: 'session_create_failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
