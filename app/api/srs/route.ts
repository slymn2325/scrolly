import { NextResponse } from 'next/server';
import {
  ensureSchema,
  getDueSrsItemsServer,
  getPool,
  hasDatabaseUrl,
  upsertSrsReviewServer,
} from '@/lib/db';
import { isValidDeviceId } from '@/lib/dbActions';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import {
  enforceSameOrigin,
  readJsonBodyWithLimit,
  readSignedDeviceIdFromRequest,
  setSignedDeviceCookie,
} from '@/lib/requestSecurity';
import {
  computeSm2NextState,
  gradeToQuality,
  isSrsItemDue,
  normalizeSrsItemType,
  type SrsCardState,
  type SrsReviewGrade,
} from '@/lib/srs';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

declare global {
  var __scrollyMemorySrsQueue: Map<string, Map<string, SrsCardState>> | undefined;
}

function getMemorySrsMap(): Map<string, Map<string, SrsCardState>> {
  if (!globalThis.__scrollyMemorySrsQueue) {
    globalThis.__scrollyMemorySrsQueue = new Map();
  }
  return globalThis.__scrollyMemorySrsQueue;
}

function isValidGrade(raw: unknown): raw is SrsReviewGrade {
  return raw === 'again' || raw === 'hard' || raw === 'good' || raw === 'easy';
}

export async function GET(request: Request) {
  const ip = extractClientIp(request);
  const rl = await checkRateLimit(`srs_get:${ip}`, 90, 60_000);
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
    if (!hasDatabaseUrl()) {
      const deviceMap = getMemorySrsMap().get(deviceId);
      const now = new Date();
      const items = deviceMap
        ? Array.from(deviceMap.values())
            .filter(
              (item) =>
                (!itemType || item.itemType === itemType) &&
                (includeFuture || isSrsItemDue(item, now))
            )
            .sort((a, b) => Date.parse(a.nextReviewAt) - Date.parse(b.nextReviewAt))
            .slice(0, limit)
        : [];
      return NextResponse.json(
        { ok: true, source: 'memory', items },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    const items = await getDueSrsItemsServer(deviceId, {
      ...(itemType ? { itemType } : {}),
      includeFuture,
      limit,
    });
    const normalized: SrsCardState[] = items.map((row) => ({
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
      { ok: true, source: 'postgres', items: normalized },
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
  const rl = await checkRateLimit(`srs_post:${ip}`, 90, 60_000);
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

  const itemId = typeof body.itemId === 'string' ? body.itemId.trim().slice(0, 160) : '';
  if (!deviceId || !itemId) {
    return NextResponse.json(
      { ok: false, error: 'invalid_payload' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const itemType = normalizeSrsItemType(body.itemType);
  const qualityInput = isValidGrade(body.grade)
    ? gradeToQuality(body.grade)
    : typeof body.quality === 'number' && Number.isFinite(body.quality)
      ? gradeToQuality(body.quality)
      : 4;

  try {
    if (!hasDatabaseUrl()) {
      const memAll = getMemorySrsMap();
      let deviceMap = memAll.get(deviceId);
      if (!deviceMap) {
        deviceMap = new Map();
        memAll.set(deviceId, deviceMap);
      }
      const key = `${itemType}:${itemId}`;
      const existing = deviceMap.get(key);
      const nextItem = computeSm2NextState(
        { ...existing, itemType, itemId },
        qualityInput
      );
      deviceMap.set(key, nextItem);

      const response = NextResponse.json(
        { ok: true, source: 'memory', item: nextItem },
        { status: 200, headers: NO_STORE_HEADERS }
      );
      if (!boundDevice && isValidDeviceId(deviceId)) {
        setSignedDeviceCookie(response, deviceId, request);
      }
      return response;
    }

    const existingItems = await getDueSrsItemsServer(deviceId, {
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

    const saved = await upsertSrsReviewServer({
      deviceId,
      itemType,
      itemId,
      quality: qualityInput,
    });

    // Align Postgres schedule with the 1 -> 3 -> 7 -> 21 day SM-2 ladder
    try {
      await ensureSchema();
      const pool = getPool();
      await pool.query(
        `UPDATE user_srs_queue
         SET ease_factor = $4,
             interval_days = $5,
             repetitions = $6,
             next_review_at = $7::timestamptz
         WHERE device_id = $1 AND item_type = $2 AND item_id = $3`,
        [
          deviceId,
          itemType,
          itemId,
          sm2State.easeFactor,
          sm2State.intervalDays,
          sm2State.repetitions,
          sm2State.nextReviewAt,
        ]
      );
    } catch {
      // Keep upsertSrsReviewServer result if custom update skipped
    }

    const resultItem: SrsCardState = saved
      ? {
          ...sm2State,
          createdAt: saved.createdAt,
        }
      : sm2State;

    const response = NextResponse.json(
      { ok: true, source: 'postgres', item: resultItem },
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
