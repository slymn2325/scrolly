import { NextResponse } from 'next/server';
import { checkRateLimit, extractClientIp, peekRateLimit } from '@/lib/rateLimit';
import {
  enforceSameOrigin,
  GUEST_PREVIEW_COOKIE_MAX_AGE,
  mintGuestPreviewId,
  readJsonBodyWithLimit,
  readSignedPreviewIdFromRequest,
  setSignedPreviewCookie,
} from '@/lib/requestSecurity';
import { getDailyGlobalAiRemaining, getMaxDailyAiGenerations } from '@/lib/stories';
import { generateStoryDraft } from '@/lib/storyGenerator';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

const CLIENT_INPUT_ERRORS = new Set([
  'invalid_url',
  'unsupported_protocol',
  'credentials_not_allowed',
  'port_not_allowed',
  'blocked_private_host',
  'blocked_private_ip',
  'dns_resolution_failed',
  'content_too_short',
]);

const GUEST_PREVIEW_WINDOW_MS = GUEST_PREVIEW_COOKIE_MAX_AGE * 1000;
const GUEST_BURST_MAX_REQUESTS = 6;
const GUEST_BURST_WINDOW_MS = 10 * 60_000;

declare global {
  var __scrollyGuestDailyAiUsage: Map<string, number> | undefined;
}

function getGuestDailyAiUsageMap(): Map<string, number> {
  if (!globalThis.__scrollyGuestDailyAiUsage) {
    globalThis.__scrollyGuestDailyAiUsage = new Map<string, number>();
  }
  return globalThis.__scrollyGuestDailyAiUsage;
}

function currentGuestDayKey(): string {
  return `guest_day:${new Date().toISOString().slice(0, 10)}`;
}

function buildGuestLimitResponse(retryAfterSec: number): NextResponse {
  return NextResponse.json(
    {
      ok: false,
      error: 'guest_preview_limit_reached',
      messageTr:
        'Ücretsiz misafir önizleme hakkını kullandın. Ayda 2 ücretsiz AI hikâye ve embed kodu için ücretsiz e-posta ile giriş yap.',
      messageEn:
        'You have used your free guest preview. Sign in with email for 2 free AI stories/month on the Starter plan.',
    },
    {
      status: 429,
      headers: {
        ...NO_STORE_HEADERS,
        'Retry-After': String(Math.max(1, retryAfterSec)),
      },
    }
  );
}

export async function POST(request: Request) {
  const originErr = enforceSameOrigin(request);
  if (originErr) return originErr;

  const ip = extractClientIp(request);
  const existingPreviewId = readSignedPreviewIdFromRequest(request);

  // Short burst guard against rapid probing / scraping
  const burstRl = checkRateLimit(
    `stories_preview_burst:${ip}`,
    GUEST_BURST_MAX_REQUESTS,
    GUEST_BURST_WINDOW_MS
  );
  if (!burstRl.allowed) {
    return buildGuestLimitResponse(burstRl.retryAfterSec);
  }

  // Rolling 24h limit: 1 active guest preview per IP and per signed preview cookie
  const ipKey = `stories_preview_ip:${ip}`;
  const ipQuota = peekRateLimit(ipKey, 1);
  if (!ipQuota.allowed) {
    return buildGuestLimitResponse(ipQuota.retryAfterSec);
  }

  if (existingPreviewId) {
    const cookieKey = `stories_preview_cookie:${existingPreviewId}`;
    const cookieQuota = peekRateLimit(cookieKey, 1);
    if (!cookieQuota.allowed) {
      return buildGuestLimitResponse(cookieQuota.retryAfterSec);
    }
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 64 * 1024);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status, headers: NO_STORE_HEADERS }
    );
  }

  const body = parsed.data;
  const rawSourceUrl = typeof body.sourceUrl === 'string' ? body.sourceUrl.trim() : '';
  const inputType =
    body.inputType === 'url'
      ? 'url'
      : body.inputType === 'text'
        ? 'text'
        : rawSourceUrl
          ? 'url'
          : null;

  if (!inputType) {
    return NextResponse.json(
      { ok: false, error: 'invalid_input_type' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const content =
    typeof body.content === 'string' && body.content.trim()
      ? body.content.trim()
      : rawSourceUrl;

  if (!content) {
    return NextResponse.json(
      { ok: false, error: 'empty_content' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (inputType === 'text' && content.length < 40) {
    return NextResponse.json(
      { ok: false, error: 'content_too_short' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const language = body.language === 'en' ? 'en' : 'tr';

  // Respect global daily AI cap (read-only against DB) + in-memory guest AI counter;
  // fall back to zero-AI-cost deterministic synthesis when capacity is exhausted.
  const dailyGlobalRemaining = await getDailyGlobalAiRemaining();
  const guestDayKey = currentGuestDayKey();
  const guestUsageMap = getGuestDailyAiUsageMap();
  const guestDailyUsed = guestUsageMap.get(guestDayKey) ?? 0;
  const maxDailyAi = getMaxDailyAiGenerations();
  const guestAiCapacityAvailable =
    dailyGlobalRemaining > 0 && guestDailyUsed < Math.min(dailyGlobalRemaining, maxDailyAi);

  try {
    const generated = await generateStoryDraft({
      inputType,
      content,
      language,
      cardCount: 5,
      skipLlm: !guestAiCapacityAvailable,
    });

    if (generated.mode === 'llm') {
      // Keep only today's bucket in memory
      if (guestUsageMap.size > 4) {
        guestUsageMap.clear();
      }
      guestUsageMap.set(guestDayKey, guestDailyUsed + 1);
    }

    const previewId = existingPreviewId || mintGuestPreviewId();
    // Mark both IP and signed preview cookie as consumed for the rolling window
    checkRateLimit(ipKey, 1, GUEST_PREVIEW_WINDOW_MS);
    checkRateLimit(`stories_preview_cookie:${previewId}`, 1, GUEST_PREVIEW_WINDOW_MS);

    const response = NextResponse.json(
      {
        ok: true,
        mode: generated.mode,
        draft: generated.draft,
        isGuestPreview: true,
      },
      { headers: NO_STORE_HEADERS }
    );
    setSignedPreviewCookie(response, previewId, request);
    return response;
  } catch (err) {
    const code = err instanceof Error ? err.message : 'generation_failed';
    const status = CLIENT_INPUT_ERRORS.has(code) ? 400 : 422;
    return NextResponse.json(
      { ok: false, error: code },
      { status, headers: NO_STORE_HEADERS }
    );
  }
}
