import { NextResponse } from 'next/server';
import { getDatabaseStatusReport } from '@/lib/db';
import { triggerCardGenerationJob, triggerGifQueueJob } from '@/lib/herokuCardScheduler';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import { isSigningSecretConfigured, verifyAdminBearerSecret } from '@/lib/requestSecurity';
import { apiServiceUnavailableResponse, captureServerMessage } from '@/lib/sentryServer';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

export async function GET(request: Request) {
  const ip = extractClientIp(request);
  const rl = checkRateLimit(`db_status:${ip}`, 20, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  const url = new URL(request.url);
  const runCardsRequested = url.searchParams.get('runCards') === '1';
  const runGifsRequested = url.searchParams.get('runGifs') === '1';
  const isAdmin = verifyAdminBearerSecret(request);

  if ((runCardsRequested || runGifsRequested) && !isAdmin) {
    return NextResponse.json(
      { ok: false, error: 'forbidden' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const triggered =
      isAdmin && (runCardsRequested || runGifsRequested)
        ? {
            cards: runCardsRequested ? triggerCardGenerationJob({ force: true }) : false,
            gifs: runGifsRequested ? triggerGifQueueJob({ force: true }) : false,
          }
        : undefined;

    const report = await getDatabaseStatusReport();
    const signingSecretConfigured = isSigningSecretConfigured();
    const ok = report.ok && signingSecretConfigured;
    const status = ok ? 'healthy' : 'degraded';

    if (!report.ok) {
      captureServerMessage('Database health check reported degraded status', {
        component: 'health',
        operation: 'GET /api/db-status',
        route: '/api/db-status',
        level: 'error',
        extra: {
          databaseConfigured: report.databaseConfigured,
          source: report.source,
          error: report.error ?? 'unknown',
        },
      });
    }
    if (!isAdmin) {
      return NextResponse.json(
        {
          ok,
          status,
          checkedAt: new Date().toISOString(),
        },
        {
          status: ok ? 200 : 503,
          headers: NO_STORE_HEADERS,
        }
      );
    }

    const payload = {
      ...report,
      ok,
      status,
      signingSecretConfigured,
      ...(triggered ? { triggered } : {}),
    };
    return NextResponse.json(payload, {
      status: ok ? 200 : 503,
      headers: NO_STORE_HEADERS,
    });
  } catch (err) {
    return apiServiceUnavailableResponse({
      route: '/api/db-status',
      method: 'GET',
      errorCode: 'status_unavailable',
      error: err,
    });
  }
}
