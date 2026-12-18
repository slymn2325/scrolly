import { NextResponse } from 'next/server';
import { resolveRequestAttribution } from '@/lib/attribution';
import { syncAuthenticatedUserFromProfile } from '@/lib/auth';
import {
  getProfileByDeviceId,
  isValidDeviceId,
  type PersistedProfileDto,
  sanitizeVocabNotebook,
  upsertProfileState,
} from '@/lib/dbActions';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import {
  applyAuthorizedDeviceCookie,
  enforceSameOrigin,
  readJsonBodyWithLimit,
  resolveAuthorizedDeviceId,
} from '@/lib/requestSecurity';
import { apiServiceUnavailableResponse } from '@/lib/sentryServer';
import type { AuthUserDto, LocalMemorySnapshot } from '@/types/auth';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

function sanitizeProfileResponse(
  profile: PersistedProfileDto | null,
  sessionUser: AuthUserDto | null
): PersistedProfileDto | Omit<PersistedProfileDto, 'userId'> | null {
  if (!profile) return null;
  if (!sessionUser || sessionUser.id !== profile.userId) {
    const { userId: _ignoredUserId, ...rest } = profile;
    return rest;
  }
  return profile;
}

export async function GET(request: Request) {
  const ip = extractClientIp(request);
  const rl = checkRateLimit(`profile_get:${ip}`, 90, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  const url = new URL(request.url);
  const deviceId = (url.searchParams.get('deviceId') || '').trim();
  if (!isValidDeviceId(deviceId)) {
    return NextResponse.json(
      { ok: true, persisted: false, profile: null },
      { headers: NO_STORE_HEADERS }
    );
  }

  try {
    const auth = await resolveAuthorizedDeviceId(request, deviceId);
    if (!auth.ok) return auth.response;

    const authorizedDeviceId = auth.deviceId;
    if (!authorizedDeviceId) {
      return NextResponse.json(
        { ok: true, persisted: false, profile: null },
        { headers: NO_STORE_HEADERS }
      );
    }

    const result =
      auth.existingProfile !== undefined && auth.profilePersisted !== undefined
        ? { persisted: auth.profilePersisted, profile: auth.existingProfile }
        : await getProfileByDeviceId(authorizedDeviceId);

    const response = NextResponse.json(
      {
        ok: true,
        persisted: result.persisted,
        profile: sanitizeProfileResponse(result.profile, auth.sessionUser),
      },
      { headers: NO_STORE_HEADERS }
    );

    applyAuthorizedDeviceCookie(response, auth, request);

    return response;
  } catch (err) {
    return apiServiceUnavailableResponse({
      route: '/api/profile',
      method: 'GET',
      errorCode: 'profile_unavailable',
      error: err,
      extraBody: { persisted: false },
    });
  }
}

export async function POST(request: Request) {
  const originErr = enforceSameOrigin(request);
  if (originErr) return originErr;

  const ip = extractClientIp(request);
  const rl = checkRateLimit(`profile_post:${ip}`, 120, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 256 * 1024);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status, headers: NO_STORE_HEADERS }
    );
  }
  const body = parsed.data;

  try {
    const rawDeviceId = typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
    if (!isValidDeviceId(rawDeviceId)) {
      return NextResponse.json(
        { ok: false, error: 'invalid_device_id' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const isReset = Boolean(body.reset);
    let auth = await resolveAuthorizedDeviceId(request, rawDeviceId);
    if (!auth.ok) return auth.response;

    if (auth.boundDevice && auth.boundDevice !== rawDeviceId) {
      if (isReset) {
        const resetAuth = await resolveAuthorizedDeviceId(request, rawDeviceId, {
          ignoreBoundDevice: true,
        });
        if (!resetAuth.ok || resetAuth.existingProfile) {
          return NextResponse.json(
            { ok: false, error: 'forbidden' },
            { status: 403, headers: NO_STORE_HEADERS }
          );
        }
        auth = resetAuth;
      } else if (auth.sessionUser && auth.sessionUser.linkedDeviceIds.includes(rawDeviceId)) {
        const linkedAuth = await resolveAuthorizedDeviceId(request, rawDeviceId, {
          ignoreBoundDevice: true,
        });
        if (!linkedAuth.ok) return linkedAuth.response;
        auth = linkedAuth;
      } else {
        return NextResponse.json(
          { ok: false, error: 'forbidden' },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
    }

    const effectiveDeviceId = auth.deviceId;
    if (!effectiveDeviceId) {
      return NextResponse.json(
        { ok: false, error: 'invalid_device_id' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const sessionUser = auth.sessionUser;

    const vocabNotebook = Array.isArray(body.vocabNotebook)
      ? sanitizeVocabNotebook(body.vocabNotebook, 250)
      : undefined;
    const likedIds = Array.isArray(body.likedIds) ? (body.likedIds as string[]) : undefined;

    const rawUiLang = typeof body.uiLang === 'string' ? body.uiLang.trim() : undefined;
    const rawNativeLang = typeof body.nativeLang === 'string' ? body.nativeLang.trim() : undefined;
    const rawTargetLang =
      typeof body.activeTargetLang === 'string'
        ? body.activeTargetLang.trim()
        : typeof body.targetLang === 'string'
          ? body.targetLang.trim()
          : undefined;
    const rawLearningLangs = Array.isArray(body.learningLangs)
      ? body.learningLangs.filter((item): item is string => typeof item === 'string')
      : undefined;
    const rawWeeklyDigestOptIn =
      typeof body.weeklyDigestOptIn === 'boolean' ? body.weeklyDigestOptIn : undefined;
    const requestAttribution = resolveRequestAttribution(request, body.attribution);

    const result = await upsertProfileState({
      deviceId: effectiveDeviceId,
      userId: isReset ? null : sessionUser?.id,
      username: typeof body.username === 'string' ? body.username : undefined,
      handle: typeof body.handle === 'string' ? body.handle : undefined,
      xp: typeof body.xp === 'number' ? body.xp : undefined,
      weeklyXp: typeof body.weeklyXp === 'number' ? body.weeklyXp : undefined,
      lastVisitDate: typeof body.lastVisitDate === 'string' ? body.lastVisitDate : undefined,
      seenIds: Array.isArray(body.seenIds) ? (body.seenIds as string[]) : undefined,
      favoriteIds: Array.isArray(body.favoriteIds) ? (body.favoriteIds as string[]) : undefined,
      likedIds,
      vocabNotebook,
      categoryWeights:
        body.categoryWeights && typeof body.categoryWeights === 'object'
          ? (body.categoryWeights as Record<string, number>)
          : undefined,
      categoryAccuracy:
        body.categoryAccuracy && typeof body.categoryAccuracy === 'object'
          ? (body.categoryAccuracy as Record<string, { attempts: number; totalPct: number }>)
          : undefined,
      badges: Array.isArray(body.badges) ? (body.badges as string[]) : undefined,
      uiLang: rawUiLang,
      nativeLang: rawNativeLang,
      learningLangs: rawLearningLangs,
      activeTargetLang: rawTargetLang,
      weeklyDigestOptIn: rawWeeklyDigestOptIn,
      attribution: requestAttribution,
      reset: isReset,
      existingProfile: auth.existingProfile,
    });

    if (sessionUser && !isReset) {
      const snapshot: LocalMemorySnapshot = {
        nickname: typeof body.username === 'string' ? body.username : undefined,
        // Ignore client xp/weeklyXp/dailyBestScore/lastDailyQuizDate/streak during profile sync.
        lastVisitDate: typeof body.lastVisitDate === 'string' ? body.lastVisitDate : undefined,
        seenIds: Array.isArray(body.seenIds) ? (body.seenIds as string[]) : undefined,
        favoriteIds: Array.isArray(body.favoriteIds) ? (body.favoriteIds as string[]) : undefined,
        likedIds,
        vocabNotebook,
        categoryWeights:
          body.categoryWeights && typeof body.categoryWeights === 'object'
            ? (body.categoryWeights as Record<string, number>)
            : undefined,
        categoryAccuracy:
          body.categoryAccuracy && typeof body.categoryAccuracy === 'object'
            ? (body.categoryAccuracy as Record<string, { attempts: number; totalPct: number }>)
            : undefined,
        badges: Array.isArray(body.badges) ? (body.badges as string[]) : undefined,
      };
      await syncAuthenticatedUserFromProfile({
        userId: sessionUser.id,
        deviceId: effectiveDeviceId,
        snapshot,
        existingUser: sessionUser,
        skipCurrentDeviceProfileUpdate: Boolean(
          result.persisted && result.profile?.userId === sessionUser.id
        ),
      }).catch((err) => {
        console.warn('[API /api/profile POST] User session sync skipped:', err);
      });
    }

    const response = NextResponse.json(
      {
        ok: true,
        persisted: result.persisted,
        profile: sanitizeProfileResponse(result.profile, sessionUser),
      },
      { headers: NO_STORE_HEADERS }
    );

    applyAuthorizedDeviceCookie(response, auth, request);

    return response;
  } catch (err) {
    return apiServiceUnavailableResponse({
      route: '/api/profile',
      method: 'POST',
      errorCode: 'profile_save_failed',
      error: err,
      extraBody: { persisted: false },
    });
  }
}
