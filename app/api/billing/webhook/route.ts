import { NextResponse } from 'next/server';
import { processBillingWebhook, verifyBillingWebhookSignature } from '@/lib/billing';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

const MAX_WEBHOOK_BODY_BYTES = 256 * 1024;

/**
 * Merchant of Record webhook receiver (Lemon Squeezy / Paddle).
 * Authenticates via HMAC-SHA256 signature verification using timingSafeEqual over the raw body.
 */
export async function POST(request: Request) {
  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return NextResponse.json(
      { ok: false, error: 'invalid_body' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (!rawBody || Buffer.byteLength(rawBody, 'utf8') > MAX_WEBHOOK_BODY_BYTES) {
    return NextResponse.json(
      { ok: false, error: 'payload_too_large' },
      { status: 413, headers: NO_STORE_HEADERS }
    );
  }

  const verification = verifyBillingWebhookSignature({
    rawBody,
    headers: request.headers,
  });
  if (!verification.ok) {
    const status = verification.error === 'webhook_secret_not_configured' ? 503 : 401;
    return NextResponse.json(
      { ok: false, error: verification.error },
      { status, headers: NO_STORE_HEADERS }
    );
  }

  let payload: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawBody) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json(
        { ok: false, error: 'invalid_json' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    payload = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { ok: false, error: 'invalid_json' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const result = await processBillingWebhook({
      provider: verification.provider,
      payload,
      rawBody,
    });
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        duplicate: result.duplicate,
        ignored: result.ignored ?? false,
        subscription: result.subscription ?? null,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[POST /api/billing/webhook] Failed:', err);
    return NextResponse.json(
      { ok: false, error: 'webhook_processing_failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
