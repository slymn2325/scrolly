import { NextResponse } from 'next/server';
import { getSessionUserFromRequest } from '@/lib/auth';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import { enforceSameOrigin, readJsonBodyWithLimit } from '@/lib/requestSecurity';
import {
  addStorySubscriber,
  deleteStorySubscriber,
  isValidStoryId,
  listStorySubscribers,
} from '@/lib/stories';
import {
  buildSubscribersCsv,
  buildSubscribersCsvFilename,
} from '@/lib/storySubscribersFormat';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

/**
 * Public newsletter subscription endpoint — intentionally exempt from same-origin enforcement
 * so 3rd-party `<iframe>` embeds can persist reader emails reliably.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!isValidStoryId(id)) {
    return NextResponse.json(
      { ok: false, error: 'invalid_id' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const ip = extractClientIp(request);
  const storyRl = checkRateLimit(`story_subscribe:${ip}:${id.trim()}`, 10, 60_000);
  if (!storyRl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      {
        status: 429,
        headers: { ...NO_STORE_HEADERS, 'Retry-After': String(storyRl.retryAfterSec) },
      }
    );
  }
  const globalRl = checkRateLimit(`story_subscribe_ip:${ip}`, 30, 60_000);
  if (!globalRl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      {
        status: 429,
        headers: { ...NO_STORE_HEADERS, 'Retry-After': String(globalRl.retryAfterSec) },
      }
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
  const slideIndex = Number(body.slideIndex ?? 0);

  try {
    const result = await addStorySubscriber({
      storyId: id,
      email: body.email,
      slideIndex,
    });

    if (!result.ok) {
      const status = result.error === 'not_found' ? 404 : 400;
      return NextResponse.json(
        { ok: false, error: result.error },
        { status, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        subscribed: true,
        alreadySubscribed: !result.created,
      },
      { status: result.created ? 201 : 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[POST /api/stories/[id]/subscribers] Failed:', err);
    return NextResponse.json(
      { ok: false, error: 'subscribe_failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUserFromRequest(request);
  if (!user) {
    return NextResponse.json(
      { ok: false, error: 'unauthorized' },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const { id } = await context.params;
  if (!isValidStoryId(id)) {
    return NextResponse.json(
      { ok: false, error: 'invalid_id' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const ip = extractClientIp(request);
  const rl = checkRateLimit(`story_subscribers_get:${user.id}:${ip}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      {
        status: 429,
        headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) },
      }
    );
  }

  let format = 'json';
  let search = '';
  let limit = 50;
  let offset = 0;

  try {
    const url = new URL(request.url);
    format = (url.searchParams.get('format') || 'json').trim().toLowerCase();
    search = (url.searchParams.get('q') ?? url.searchParams.get('search') ?? '').trim();
    const rawLimit = Number(url.searchParams.get('limit'));
    const rawOffset = Number(url.searchParams.get('offset'));
    if (format === 'csv') {
      limit = 10_000;
      offset = 0;
    } else {
      if (Number.isFinite(rawLimit) && rawLimit >= 1) {
        limit = Math.min(200, Math.floor(rawLimit));
      }
      if (Number.isFinite(rawOffset) && rawOffset >= 0) {
        offset = Math.floor(rawOffset);
      }
    }
  } catch {
    // Use defaults
  }

  try {
    const result = await listStorySubscribers({
      storyId: id,
      ownerUserId: user.id,
      search,
      limit,
      offset,
    });

    if (!result.ok) {
      const status =
        result.error === 'not_found' ? 404 : result.error === 'forbidden' ? 403 : 400;
      return NextResponse.json(
        { ok: false, error: result.error },
        { status, headers: NO_STORE_HEADERS }
      );
    }

    if (format === 'csv') {
      const csv = buildSubscribersCsv(result.subscribers, result.storyTitle);
      const filename = buildSubscribersCsvFilename(id, result.storyTitle);
      return new Response(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'X-Content-Type-Options': 'nosniff',
          ...NO_STORE_HEADERS,
        },
      });
    }

    return NextResponse.json(
      {
        ok: true,
        storyId: id,
        storyTitle: result.storyTitle,
        total: result.total,
        totalUnfiltered: result.totalUnfiltered,
        limit,
        offset,
        subscribers: result.subscribers,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[GET /api/stories/[id]/subscribers] Failed:', err);
    return NextResponse.json(
      { ok: false, error: 'subscribers_fetch_failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const originErr = enforceSameOrigin(request);
  if (originErr) return originErr;

  const user = await getSessionUserFromRequest(request);
  if (!user) {
    return NextResponse.json(
      { ok: false, error: 'unauthorized' },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const { id } = await context.params;
  if (!isValidStoryId(id)) {
    return NextResponse.json(
      { ok: false, error: 'invalid_id' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const ip = extractClientIp(request);
  const rl = checkRateLimit(`story_subscribers_delete:${user.id}:${ip}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      {
        status: 429,
        headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) },
      }
    );
  }

  let subscriberId: string | null = null;
  let email: string | null = null;

  try {
    const url = new URL(request.url);
    subscriberId = url.searchParams.get('subscriberId')?.trim() || null;
    email = url.searchParams.get('email')?.trim() || null;
  } catch {
    // Ignore URL parsing errors
  }

  if (!subscriberId && !email) {
    const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 4 * 1024, {
      allowEmpty: true,
    });
    if (!parsed.ok) {
      return NextResponse.json(
        { ok: false, error: parsed.error },
        { status: parsed.status, headers: NO_STORE_HEADERS }
      );
    }
    if (typeof parsed.data.subscriberId === 'string' || typeof parsed.data.subscriberId === 'number') {
      subscriberId = String(parsed.data.subscriberId).trim() || null;
    }
    if (typeof parsed.data.email === 'string') {
      email = parsed.data.email.trim() || null;
    }
  }

  if (!subscriberId && !email) {
    return NextResponse.json(
      { ok: false, error: 'invalid_target' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const result = await deleteStorySubscriber({
      storyId: id,
      ownerUserId: user.id,
      subscriberId,
      email,
    });

    if (!result.ok) {
      const status =
        result.error === 'not_found' ? 404 : result.error === 'forbidden' ? 403 : 400;
      return NextResponse.json(
        { ok: false, error: result.error },
        { status, headers: NO_STORE_HEADERS }
      );
    }

    if (!result.deleted) {
      return NextResponse.json(
        { ok: false, error: 'subscriber_not_found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { ok: true, deleted: true, total: result.total },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[DELETE /api/stories/[id]/subscribers] Failed:', err);
    return NextResponse.json(
      { ok: false, error: 'subscriber_delete_failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
