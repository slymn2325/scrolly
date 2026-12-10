import { NextResponse } from 'next/server';
import { getSessionUserFromRequest } from '@/lib/auth';
import { listDuelMatchHistoryServer } from '@/lib/duelServer';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import { readSignedDuelActorFromRequest } from '@/lib/requestSecurity';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

export async function GET(request: Request) {
  const ip = extractClientIp(request);
  const sessionUser = await getSessionUserFromRequest(request).catch(() => null);
  const rawCookieActor = readSignedDuelActorFromRequest(request);
  const actorKeys: string[] = [];
  if (sessionUser) actorKeys.push(`u:${sessionUser.id}`);
  if (rawCookieActor) actorKeys.push(`a:${rawCookieActor}`);

  const primaryActor = actorKeys[0] ?? null;
  if (primaryActor) {
    const rlActor = checkRateLimit(`duel_history_actor:${primaryActor}`, 120, 60_000);
    if (!rlActor.allowed) {
      return NextResponse.json(
        { ok: false, error: 'rate_limited' },
        {
          status: 429,
          headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rlActor.retryAfterSec) },
        }
      );
    }
  }
  const rlIp = checkRateLimit(`duel_history_ip:${ip}`, 1_500, 60_000);
  if (!rlIp.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rlIp.retryAfterSec) } }
    );
  }

  const url = new URL(request.url);
  const playerId = (url.searchParams.get('playerId') || '').trim() || null;
  const scopeAll = url.searchParams.get('scope') === 'all';
  const rawLimit = Number(url.searchParams.get('limit') || 20);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(50, Math.floor(rawLimit))) : 20;

  try {
    const history = await listDuelMatchHistoryServer({
      playerId: scopeAll ? null : playerId,
      actorKeys: scopeAll ? [] : actorKeys,
      limit,
    });
    return NextResponse.json(
      {
        ok: true,
        history,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[API /api/duels/history GET] Error:', err);
    return NextResponse.json(
      { ok: false, error: 'history_fetch_failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
