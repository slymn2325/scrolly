import { NextResponse } from 'next/server';
import { getSessionUserFromRequest } from '@/lib/auth';
import { listStoryNewsletterLeads, serializeLeadsToCsv } from '@/lib/leads';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import { getStoryById, isValidStoryId } from '@/lib/stories';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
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
  const rl = checkRateLimit(`story_leads:${user.id}:${ip}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  try {
    const story = await getStoryById(id, { incrementViews: false });
    if (!story) {
      return NextResponse.json(
        { ok: false, error: 'not_found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    if (story.ownerUserId !== user.id) {
      return NextResponse.json(
        { ok: false, error: 'forbidden' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const leads = await listStoryNewsletterLeads(story.id, user.id);
    const url = new URL(request.url);
    const format = (url.searchParams.get('format') || 'json').trim().toLowerCase();

    if (format === 'csv') {
      const csv = serializeLeadsToCsv(leads);
      const safeFileSlug = story.id.replace(/[^a-zA-Z0-9_-]/g, '');
      return new NextResponse(csv, {
        status: 200,
        headers: {
          ...NO_STORE_HEADERS,
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="scrolly-leads-${safeFileSlug}.csv"`,
        },
      });
    }

    return NextResponse.json(
      {
        ok: true,
        storyId: story.id,
        storyTitle: story.title,
        total: leads.length,
        leads,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[GET /api/stories/[id]/leads] Failed:', err);
    return NextResponse.json(
      { ok: false, error: 'leads_fetch_failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
