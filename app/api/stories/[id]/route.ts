import { NextResponse } from 'next/server';
import { getSessionUserFromRequest } from '@/lib/auth';
import { isLocalHostname } from '@/lib/originPolicy';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import { enforceSameOrigin, readJsonBodyWithLimit } from '@/lib/requestSecurity';
import {
  buildStoryEmbedArtifacts,
  deleteStory,
  getStoryAnalyticsMap,
  getStoryById,
  getStoryQuotaSummary,
  incrementStoryCompletions,
  isValidStoryId,
  normalizeSubscriberEmail,
  recordStoryEvent,
  recordStorySubscriber,
  sanitizeStoryEventType,
  updateStory,
} from '@/lib/stories';
import { sanitizeDisplayText } from '@/lib/originPolicy';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

function resolveLocalStoryOrigin(request: Request): string | undefined {
  if (process.env.NODE_ENV === 'production') return undefined;
  try {
    const parsed = new URL(request.url);
    if (isLocalHostname(parsed.hostname)) {
      return parsed.origin;
    }
  } catch {
    // Fall back to PUBLIC_SITE_ORIGIN
  }
  return undefined;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const ip = extractClientIp(request);
  const rl = checkRateLimit(`stories_get:${ip}`, 120, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  const { id } = await context.params;
  if (!isValidStoryId(id)) {
    return NextResponse.json(
      { ok: false, error: 'invalid_id' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const viewDedupe = checkRateLimit(`stories_view:${ip}:${id.trim()}`, 1, 5 * 60_000);

  try {
    const story = await getStoryById(id, { incrementViews: false });
    if (!story) {
      return NextResponse.json(
        { ok: false, error: 'not_found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
    if (story.isPublic === false) {
      const sessionUser = await getSessionUserFromRequest(request).catch(() => null);
      if (!sessionUser || sessionUser.id !== story.ownerUserId) {
        return NextResponse.json(
          { ok: false, error: 'not_found' },
          { status: 404, headers: NO_STORE_HEADERS }
        );
      }
      const analyticsMap = await getStoryAnalyticsMap([story]);
      return NextResponse.json(
        { ok: true, story: { ...story, analytics: analyticsMap[story.id] } },
        { headers: NO_STORE_HEADERS }
      );
    }
    const publishedStory = viewDedupe.allowed
      ? (await getStoryById(id, { incrementViews: true, publicOnly: true })) ?? story
      : story;
    if (urlIncludeAnalytics(request)) {
      const sessionUser = await getSessionUserFromRequest(request).catch(() => null);
      if (sessionUser && sessionUser.id === publishedStory.ownerUserId) {
        const analyticsMap = await getStoryAnalyticsMap([publishedStory]);
        return NextResponse.json(
          { ok: true, story: { ...publishedStory, analytics: analyticsMap[publishedStory.id] } },
          { headers: NO_STORE_HEADERS }
        );
      }
    }
    return NextResponse.json({ ok: true, story: publishedStory }, { headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error('[GET /api/stories/[id]] Failed:', err);
    return NextResponse.json(
      { ok: false, error: 'story_fetch_failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

function urlIncludeAnalytics(request: Request): boolean {
  try {
    return new URL(request.url).searchParams.get('includeAnalytics') === '1';
  } catch {
    return false;
  }
}

/**
 * Public iframe telemetry & completion ping — intentionally exempt from same-origin enforcement
 * so 3rd-party `<iframe>` embeds can record story_events without 403 errors.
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
  const rl = checkRateLimit(`stories_event:${ip}:${id.trim()}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 16 * 1024, {
    allowEmpty: true,
  });
  const body = parsed.ok ? parsed.data : {};
  const explicitEventType = sanitizeStoryEventType(body.eventType);
  const slideIndex = Number(body.slideIndex ?? 0);
  const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim().slice(0, 128) : null;

  const rawMeta =
    body.meta && typeof body.meta === 'object' && !Array.isArray(body.meta)
      ? (body.meta as Record<string, unknown>)
      : {};
  const safeMeta: Record<string, unknown> = {};
  if (typeof rawMeta.correct === 'boolean') safeMeta.correct = rawMeta.correct;
  if (typeof rawMeta.ctaUrl === 'string') {
    safeMeta.ctaUrl = sanitizeDisplayText(rawMeta.ctaUrl, 240);
  }
  const normalizedSubscriber = normalizeSubscriberEmail(rawMeta.email);
  if (normalizedSubscriber) {
    safeMeta.subscriberDomain = normalizedSubscriber.canonicalEmail.split('@')[1] || '';
    safeMeta.subscribed = true;
  }

  if (explicitEventType === 'newsletter_signup' && !normalizedSubscriber) {
    return NextResponse.json(
      { ok: false, error: 'invalid_email' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    if (!explicitEventType) {
      const recorded = await recordStoryEvent({
        storyId: id,
        deviceId,
        slideIndex,
        eventType: 'story_complete',
        meta: safeMeta,
      });
      if (!recorded.ok) {
        const updated = await incrementStoryCompletions(id);
        if (!updated) {
          return NextResponse.json(
            { ok: false, error: 'not_found' },
            { status: 404, headers: NO_STORE_HEADERS }
          );
        }
      }
      return NextResponse.json({ ok: true, eventType: 'story_complete' }, { headers: NO_STORE_HEADERS });
    }

    if (explicitEventType === 'newsletter_signup' && normalizedSubscriber) {
      const subResult = await recordStorySubscriber({
        storyId: id,
        email: normalizedSubscriber.email,
      });
      if (!subResult.ok) {
        const status = subResult.error === 'invalid_email' ? 400 : 404;
        return NextResponse.json(
          { ok: false, error: subResult.error },
          { status, headers: NO_STORE_HEADERS }
        );
      }
    }

    const recorded = await recordStoryEvent({
      storyId: id,
      deviceId,
      slideIndex,
      eventType: explicitEventType,
      meta: safeMeta,
    });
    if (!recorded.ok) {
      return NextResponse.json(
        { ok: false, error: 'not_found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json({ ok: true, eventType: explicitEventType }, { headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error('[POST /api/stories/[id]] Failed:', err);
    return NextResponse.json(
      { ok: false, error: 'story_event_failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PUT(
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
  const rl = checkRateLimit(`stories_update:${user.id}:${ip}`, 30, 60_000);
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
    const result = await updateStory(id, user.id, {
      title: body.title,
      sourceUrl: body.sourceUrl,
      language: body.language,
      theme: body.theme,
      ctaConfig: body.ctaConfig,
      brandTheme: body.brandTheme,
      cards: body.cards,
      isPublic: body.isPublic,
      allowEmbed: body.allowEmbed,
      allowedEmbedDomains: body.allowedEmbedDomains,
    });

    if (!result.ok) {
      if (result.error === 'pro_feature_required') {
        const quota = await getStoryQuotaSummary(user.id);
        return NextResponse.json(
          {
            ok: false,
            error: result.error,
            feature: result.feature,
            upgradeRequired: true,
            quota,
          },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
      const status =
        result.error === 'not_found' ? 404 : result.error === 'forbidden' ? 403 : 400;
      return NextResponse.json(
        { ok: false, error: result.error },
        { status, headers: NO_STORE_HEADERS }
      );
    }

    const quota = await getStoryQuotaSummary(user.id);
    const { embedUrl, iframeCode } = buildStoryEmbedArtifacts(
      result.story.id,
      result.story.title,
      resolveLocalStoryOrigin(request)
    );

    return NextResponse.json(
      {
        ok: true,
        id: result.story.id,
        embedUrl,
        iframeCode,
        story: result.story,
        quota,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[PUT /api/stories/[id]] Failed:', err);
    return NextResponse.json(
      { ok: false, error: 'story_update_failed' },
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
  const rl = checkRateLimit(`stories_delete:${user.id}:${ip}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  try {
    const result = await deleteStory(id, user.id);
    if (!result.ok) {
      const status = result.error === 'not_found' ? 404 : 403;
      return NextResponse.json(
        { ok: false, error: result.error },
        { status, headers: NO_STORE_HEADERS }
      );
    }
    const quota = await getStoryQuotaSummary(user.id);
    return NextResponse.json({ ok: true, quota }, { headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error('[DELETE /api/stories/[id]] Failed:', err);
    return NextResponse.json(
      { ok: false, error: 'story_delete_failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
