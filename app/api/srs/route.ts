import { NextResponse } from 'next/server';
import { isValidDeviceId } from '@/lib/dbActions';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import { getGamesRepository } from '@/lib/repositories/factory';
import {
  enforceSameOrigin,
  readJsonBodyWithLimit,
  readSignedDeviceIdFromRequest,
  setSignedDeviceCookie,
} from '@/lib/requestSecurity';
import {
  computeSm2NextState,
  gradeToQuality,
  normalizeSrsItemType,
  type SrsCardState,
  type SrsReviewGrade,
} from '@/lib/srs';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

function isValidGrade(raw: unknown): raw is SrsReviewGrade {
  return raw === 'again' || raw === 'hard' || raw === 'good' || raw === 'easy';
}

export async function GET(request: Request) {
  const ip = extractClientIp(request);
  const rl = checkRateLimit(`srs_get:${ip}`, 90, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  const url = new URL(request.url);
  const rawQueryDevice = url.searchParams.get('deviceId');
  const boundDevice = readSignedDeviceIdFromRequest(request);
  const deviceId =
    boundDevice ??
    (isValidDeviceId(rawQueryDevice) ? rawQueryDevice.trim().slice(0, 128) : null);

  if (!deviceId) {
    return NextResponse.json(
      { ok: true, source: 'guest', items: [] },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  const rawItemType = url.searchParams.get('itemType');
  const itemType = rawItemType ? normalizeSrsItemType(rawItemType) : undefined;
  const includeFuture =
    url.searchParams.get('includeFuture') === '1' ||
    url.searchParams.get('includeFuture') === 'true';
  const rawLimit = Number(url.searchParams.get('limit') ?? '40');
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(200, Math.floor(rawLimit)) : 40;

  try {
    const gamesRepo = getGamesRepository();
    const { items: rawItems, source } = await gamesRepo.getDueSrsItems(deviceId, {
      ...(itemType ? { itemType } : {}),
      includeFuture,
      limit,
    });

    const mapped: SrsCardState[] = rawItems.map((row) => ({
      itemType: normalizeSrsItemType(row.itemType),
      itemId: row.itemId,
      easeFactor: row.easeFactor,
      intervalDays: row.intervalDays,
      repetitions: row.repetitions,
      nextReviewAt: row.nextReviewAt,
      lastReviewedAt: row.lastReviewedAt,
      createdAt: row.createdAt,
    }));

    return NextResponse.json(
      { ok: true, source, items: mapped },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.warn('[GET /api/srs] Degraded cleanly:', err);
    return NextResponse.json(
      { ok: true, source: 'memory', items: [] },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(request: Request) {
  const originErr = enforceSameOrigin(request);
  if (originErr) return originErr;

  const ip = extractClientIp(request);
  const rl = checkRateLimit(`srs_post:${ip}`, 90, 60_000);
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

  const boundDevice = readSignedDeviceIdFromRequest(request);
  const rawDeviceId = typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
  const deviceId =
    boundDevice ?? (isValidDeviceId(rawDeviceId) ? rawDeviceId.slice(0, 128) : '');

  if (!deviceId) {
    return NextResponse.json(
      { ok: false, error: 'invalid_device_id' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const itemType = normalizeSrsItemType(body.itemType);
  const itemId = typeof body.itemId === 'string' ? body.itemId.trim().slice(0, 160) : '';
  if (!itemId) {
    return NextResponse.json(
      { ok: false, error: 'missing_item_id' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const qualityInput = isValidGrade(body.grade)
    ? gradeToQuality(body.grade)
    : Number.isFinite(Number(body.quality))
      ? Math.max(0, Math.min(5, Math.round(Number(body.quality))))
      : 4;

  try {
    const gamesRepo = getGamesRepository();
    const { items: existingItems } = await gamesRepo.getDueSrsItems(deviceId, {
      itemType,
      includeFuture: true,
      limit: 200,
    });
    const existing = existingItems.find((row) => row.itemId === itemId) ?? null;
    const sm2State = computeSm2NextState(
      existing
        ? {
            itemType: normalizeSrsItemType(existing.itemType),
            itemId: existing.itemId,
            easeFactor: existing.easeFactor,
            intervalDays: existing.intervalDays,
            repetitions: existing.repetitions,
            nextReviewAt: existing.nextReviewAt,
            lastReviewedAt: existing.lastReviewedAt,
            createdAt: existing.createdAt,
          }
        : { itemType, itemId },
      qualityInput
    );

    const { item: saved, source } = await gamesRepo.upsertSrsReview({
      deviceId,
      itemType,
      itemId,
      quality: qualityInput,
      sm2State,
    });

    const resultItem: SrsCardState = saved
      ? {
          ...sm2State,
          createdAt: saved.createdAt,
        }
      : sm2State;

    const response = NextResponse.json(
      { ok: true, source, item: resultItem },
      { status: 200, headers: NO_STORE_HEADERS }
    );
    if (!boundDevice && isValidDeviceId(deviceId)) {
      setSignedDeviceCookie(response, deviceId, request);
    }
    return response;
  } catch (err) {
    console.warn('[POST /api/srs] Fallback to stateless SM-2:', err);
    const fallbackItem = computeSm2NextState({ itemType, itemId }, qualityInput);
    return NextResponse.json(
      { ok: true, source: 'memory', item: fallbackItem },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }
}
