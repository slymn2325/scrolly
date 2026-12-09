import { NextResponse } from 'next/server';
import { getSessionUserFromRequest } from '@/lib/auth';
import { buildSubscribersCsv } from '@/lib/csv';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import { isValidStoryId, listStorySubscribers } from '@/lib/stories';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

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
  const rl = checkRateLimit(`stories_subscribers:${user.id}:${ip}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  try {
    const result = await listStorySubscribers(id, user.id);
    if (!result.ok) {
      const status = result.error === 'not_found' ? 404 : 403;
      return NextResponse.json(
        { ok: false, error: result.error },
        { status, headers: NO_STORE_HEADERS }
      );
    }

    let format = 'json';
    try {
      format = (new URL(request.url).searchParams.get('format') || 'json').trim().toLowerCase();
    } catch {
      format = 'json';
    }

    if (format === 'csv') {
      const csv = buildSubscribersCsv(result.subscribers);
      const safeId = id.trim();
      return new NextResponse(csv, {
        status: 200,
        headers: {
          ...NO_STORE_HEADERS,
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="story-${safeId}-subscribers.csv"`,
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    return NextResponse.json(
      {
        ok: true,
        storyId: id.trim(),
        total: result.subscribers.length,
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
