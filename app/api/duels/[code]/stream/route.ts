import { NextResponse } from 'next/server';
import { getSessionUserFromRequest } from '@/lib/auth';
import { subscribeDuelRoom, type DuelRoomEvent } from '@/lib/duelEvents';
import { getScrollaRoomServer } from '@/lib/duelServer';
import {
  getArenaRoundRemainingSec,
  isShortRoomCode,
  normalizeRoomCode,
  toPublicScrollaRoom,
  type ScrollaRoom,
} from '@/lib/duelStore';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import {
  mintDuelActorId,
  readSignedDuelActorFromRequest,
  setSignedDuelActorCookie,
  timingSafeStringEqual,
} from '@/lib/requestSecurity';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const HEARTBEAT_INTERVAL_MS = 20_000;
const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

interface RouteContext {
  params: Promise<{ code: string }>;
}

function isActorKeyKicked(
  kickedActorKeys: string[] | undefined,
  sessionActorKey: string | null,
  cookieActorKey: string | null
): boolean {
  if (!kickedActorKeys || kickedActorKeys.length === 0) return false;
  return kickedActorKeys.some(
    (key) =>
      Boolean(key) &&
      ((sessionActorKey && timingSafeStringEqual(key, sessionActorKey)) ||
        (cookieActorKey && timingSafeStringEqual(key, cookieActorKey)))
  );
}

function serializeRoomPayload(
  room: ScrollaRoom,
  serverNow: string,
  playerId: string,
  sessionActorKey: string | null,
  cookieActorKey: string | null
): string {
  const kicked = Boolean(
    (playerId && room.kickedIds.includes(playerId)) ||
      isActorKeyKicked(room.kickedActorKeys, sessionActorKey, cookieActorKey)
  );
  const serverNowMs = Date.parse(serverNow) || Date.now();
  const payload = {
    ok: true,
    kicked,
    room: toPublicScrollaRoom(room),
    roundRemainingSec: getArenaRoundRemainingSec(room, serverNowMs),
    serverNow,
  };
  return `event: room\ndata: ${JSON.stringify(payload)}\n\n`;
}

export async function GET(request: Request, context: RouteContext) {
  const ip = extractClientIp(request);
  const sessionUser = await getSessionUserFromRequest(request).catch(() => null);
  const sessionActorKey = sessionUser ? `u:${sessionUser.id}` : null;
  const rawCookieActor = readSignedDuelActorFromRequest(request);
  const cookieActorKey = rawCookieActor ? `a:${rawCookieActor}` : null;
  const actorRateKey = sessionActorKey || cookieActorKey;

  if (actorRateKey) {
    const rlActor = await checkRateLimit(`duel_stream_actor:${actorRateKey}`, 60, 60_000);
    if (!rlActor.allowed) {
      return NextResponse.json(
        { ok: false, error: 'rate_limited' },
        { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rlActor.retryAfterSec) } }
      );
    }
  }

  const rlIp = await checkRateLimit(`duel_stream_ip:${ip}`, 1_500, 60_000);
  if (!rlIp.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rlIp.retryAfterSec) } }
    );
  }

  const { code: rawCode } = await context.params;
  if (!isShortRoomCode(rawCode)) {
    return NextResponse.json(
      { ok: false, error: 'invalid_code' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  const code = normalizeRoomCode(rawCode);

  const url = new URL(request.url);
  const playerId = (url.searchParams.get('playerId') || '').trim();
  const mintedActor = !sessionActorKey && !cookieActorKey ? mintDuelActorId() : null;

  const found = await getScrollaRoomServer(code);
  if (!found) {
    return NextResponse.json(
      { ok: false, error: 'room_not_found' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const encoder = new TextEncoder();
  let cleanupFn: (() => void) | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;

      const safeEnqueue = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };

      const onEvent = (event: DuelRoomEvent) => {
        if (closed) return;
        if (event.deleted || !event.room) {
          safeEnqueue(
            `event: room_deleted\ndata: ${JSON.stringify({
              ok: false,
              deleted: true,
              code: event.code,
              serverNow: event.serverNow,
            })}\n\n`
          );
          cleanup();
          return;
        }
        safeEnqueue(
          serializeRoomPayload(
            event.room,
            event.serverNow,
            playerId,
            sessionActorKey,
            cookieActorKey
          )
        );
      };

      const unsubscribe = subscribeDuelRoom(code, onEvent);
      const heartbeatTimer = setInterval(() => {
        safeEnqueue(': heartbeat\n\n');
      }, HEARTBEAT_INTERVAL_MS);

      const cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeatTimer);
        if (unsubscribe) unsubscribe();
        request.signal.removeEventListener('abort', cleanup);
        try {
          controller.close();
        } catch {
          // Stream already closed
        }
      };

      cleanupFn = cleanup;
      request.signal.addEventListener('abort', cleanup);

      // Push initial room snapshot immediately
      safeEnqueue(
        serializeRoomPayload(
          found.room,
          found.serverNow,
          playerId,
          sessionActorKey,
          cookieActorKey
        )
      );

      if (!unsubscribe) {
        // Server reached SSE capacity; client will fall back to ETag polling
        cleanup();
      }
    },
    cancel() {
      cleanupFn?.();
    },
  });

  const response = new NextResponse(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      Vary: 'Cookie',
    },
  });
  if (mintedActor) {
    setSignedDuelActorCookie(response, mintedActor, request);
  }
  return response;
}
