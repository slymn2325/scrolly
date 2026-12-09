import { NextResponse } from 'next/server';
import { getSessionUserFromRequest } from '@/lib/auth';
import { getScrollaRoomServer, mutateScrollaRoomServer } from '@/lib/duelServer';
import {
  computeDuelRoomEtag,
  getArenaRevealRemainingSec,
  getArenaRoundRemainingSec,
  isDummyActorId,
  isShortRoomCode,
  normalizeRoomCode,
  normalizeRoomMode,
  resolveCorrectIndexFromAnswerKey,
  sanitizeArenaMaxPlayers,
  sanitizeElapsedSec,
  sanitizePlayerEmoji,
  sanitizePlayerName,
  sanitizeReactionGifUrl,
  sanitizeRoundSeconds,
  sanitizeSelectedOptionIndex,
  sanitizeSelectedOptionIndices,
  toPublicScrollaRoom,
} from '@/lib/duelStore';
import { sanitizeDisplayText } from '@/lib/originPolicy';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import {
  enforceSameOrigin,
  mintDuelActorId,
  readJsonBodyWithLimit,
  readSignedDuelActorFromRequest,
  setSignedDuelActorCookie,
  timingSafeStringEqual,
} from '@/lib/requestSecurity';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

interface RouteContext {
  params: Promise<{ code: string }>;
}

function matchesStoredActorKey(
  storedKey: string | undefined,
  sessionActorKey: string | null,
  cookieActorKey: string | null
): boolean {
  if (!storedKey) return true;
  if (sessionActorKey && timingSafeStringEqual(storedKey, sessionActorKey)) return true;
  if (cookieActorKey && timingSafeStringEqual(storedKey, cookieActorKey)) return true;
  return false;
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

export async function GET(request: Request, context: RouteContext) {
  const ip = extractClientIp(request);
  const sessionUser = await getSessionUserFromRequest(request).catch(() => null);
  const sessionActorKey = sessionUser ? `u:${sessionUser.id}` : null;
  const rawCookieActor = readSignedDuelActorFromRequest(request);
  const cookieActorKey = rawCookieActor ? `a:${rawCookieActor}` : null;
  const actorRateKey = sessionActorKey || cookieActorKey;

  if (actorRateKey) {
    const rlActor = checkRateLimit(`duel_get_actor:${actorRateKey}`, 180, 60_000);
    if (!rlActor.allowed) {
      return NextResponse.json(
        { ok: false, error: 'rate_limited' },
        { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rlActor.retryAfterSec) } }
      );
    }
  }

  // High shared-NAT IP ceiling so 40+ classroom players behind one Wi-Fi NAT never hit 429
  const rlIp = checkRateLimit(`duel_get_ip:${ip}`, 3_600, 60_000);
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

  try {
    const found = await getScrollaRoomServer(code);
    if (!found) {
      return NextResponse.json(
        { ok: false, error: 'room_not_found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const kicked = Boolean(
      (playerId && found.room.kickedIds.includes(playerId)) ||
        isActorKeyKicked(found.room.kickedActorKeys, sessionActorKey, cookieActorKey)
    );
    const etag = computeDuelRoomEtag(found.room, kicked);
    const ifNoneMatch = (request.headers.get('if-none-match') || '').trim();
    if (ifNoneMatch && ifNoneMatch === etag) {
      const notModified = new NextResponse(null, {
        status: 304,
        headers: {
          ...NO_STORE_HEADERS,
          ETag: etag,
          Vary: 'Cookie',
        },
      });
      if (mintedActor) {
        setSignedDuelActorCookie(notModified, mintedActor, request);
      }
      return notModified;
    }

    const serverNowMs = Date.parse(found.serverNow) || Date.now();
    const response = NextResponse.json(
      {
        ok: true,
        kicked,
        room: toPublicScrollaRoom(found.room),
        roundRemainingSec: getArenaRoundRemainingSec(found.room, serverNowMs),
        revealRemainingSec: getArenaRevealRemainingSec(found.room, serverNowMs),
        serverNow: found.serverNow,
      },
      {
        headers: {
          ...NO_STORE_HEADERS,
          ETag: etag,
          Vary: 'Cookie',
        },
      }
    );
    if (mintedActor) {
      setSignedDuelActorCookie(response, mintedActor, request);
    }
    return response;
  } catch (err) {
    console.error('[API /api/duels/[code] GET] Error:', err);
    return NextResponse.json(
      { ok: false, error: 'fetch_failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(request: Request, context: RouteContext) {
  const originErr = enforceSameOrigin(request);
  if (originErr) return originErr;

  const { code: rawCode } = await context.params;
  if (!isShortRoomCode(rawCode)) {
    return NextResponse.json(
      { ok: false, error: 'invalid_code' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  const code = normalizeRoomCode(rawCode);

  const ip = extractClientIp(request);
  const sessionUser = await getSessionUserFromRequest(request).catch(() => null);
  const sessionActorKey = sessionUser ? `u:${sessionUser.id}` : null;
  const rawCookieActor = readSignedDuelActorFromRequest(request);
  const cookieActorKey = rawCookieActor ? `a:${rawCookieActor}` : null;
  const actorRateKey = sessionActorKey || cookieActorKey;

  if (actorRateKey) {
    const rlActor = checkRateLimit(`duel_action_actor:${actorRateKey}`, 120, 60_000);
    if (!rlActor.allowed) {
      return NextResponse.json(
        { ok: false, error: 'rate_limited' },
        { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rlActor.retryAfterSec) } }
      );
    }
    const rlRoomActor = checkRateLimit(
      `duel_room_action_actor:${actorRateKey}:${code}`,
      60,
      60_000
    );
    if (!rlRoomActor.allowed) {
      return NextResponse.json(
        { ok: false, error: 'rate_limited' },
        {
          status: 429,
          headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rlRoomActor.retryAfterSec) },
        }
      );
    }
  }

  // High shared-NAT IP ceilings so 40-player classroom Arena matches behind one NAT succeed
  const rlIp = checkRateLimit(`duel_action_ip:${ip}`, 3_000, 60_000);
  if (!rlIp.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rlIp.retryAfterSec) } }
    );
  }
  const rlRoomIp = checkRateLimit(`duel_room_action_ip:${ip}:${code}`, 2_000, 60_000);
  if (!rlRoomIp.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rlRoomIp.retryAfterSec) } }
    );
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 16 * 1024);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status, headers: NO_STORE_HEADERS }
    );
  }
  const body = parsed.data;

  try {
    const action = String(body.action || '').trim();
    const playerId = typeof body.playerId === 'string' ? body.playerId.trim().slice(0, 128) : '';

    if (isDummyActorId(playerId)) {
      return NextResponse.json(
        { ok: false, error: 'missing_player_id' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const mintedActor =
      action === 'join' && !sessionActorKey && !cookieActorKey ? mintDuelActorId() : null;
    const effectiveActorKey =
      sessionActorKey || cookieActorKey || (mintedActor ? `a:${mintedActor}` : '');

    const result = await mutateScrollaRoomServer(code, (room, nowIso) => {
      const normalizedMode = normalizeRoomMode(room.mode);
      const isArena = normalizedMode === 'arena';
      const maxPlayers = sanitizeArenaMaxPlayers(normalizedMode, room.maxPlayers);
      const roundSeconds = sanitizeRoundSeconds(room.roundSeconds);

      if (action === 'join') {
        if (
          room.kickedIds.includes(playerId) ||
          isActorKeyKicked(room.kickedActorKeys, sessionActorKey, cookieActorKey)
        ) {
          return { next: room, errorStatus: 403, errorCode: 'kicked_by_host' };
        }
        const existing = room.players.find((p) => p.id === playerId);
        const hasExplicitName = typeof body.name === 'string' && body.name.trim().length > 0;
        const hasExplicitEmoji = typeof body.emoji === 'string' && body.emoji.trim().length > 0;

        if (existing) {
          if (room.status !== 'lobby' && !sessionActorKey && !cookieActorKey) {
            return { next: room, errorStatus: 403, errorCode: 'forbidden_player_identity' };
          }
          if (!matchesStoredActorKey(existing.actorKey, sessionActorKey, cookieActorKey)) {
            return { next: room, errorStatus: 403, errorCode: 'forbidden_player_identity' };
          }
          if (!existing.actorKey && effectiveActorKey) {
            existing.actorKey = effectiveActorKey;
          }
          if (room.status === 'lobby') {
            if (hasExplicitName) {
              existing.name = sanitizePlayerName(body.name as string);
            }
            if (hasExplicitEmoji) {
              existing.emoji = sanitizePlayerEmoji(body.emoji as string);
            }
          }
          return { next: room };
        }

        if (room.status !== 'lobby') {
          return { next: room, errorStatus: 409, errorCode: 'match_already_started' };
        }
        if (room.players.length >= maxPlayers) {
          return { next: room, errorStatus: 409, errorCode: 'room_full' };
        }

        room.players.push({
          id: playerId,
          name: sanitizePlayerName(hasExplicitName ? (body.name as string) : undefined),
          emoji: sanitizePlayerEmoji(hasExplicitEmoji ? (body.emoji as string) : undefined),
          ready: false,
          score: null,
          finishedAt: null,
          joinedAt: nowIso,
          elapsedSec: null,
          answers: null,
          reactionGif: null,
          lastAnsweredRound: null,
          actorKey: effectiveActorKey || undefined,
        });
        return { next: room };
      }

      const self = room.players.find((p) => p.id === playerId);
      if (!self) {
        return { next: room, errorStatus: 403, errorCode: 'not_in_room' };
      }
      if (!matchesStoredActorKey(self.actorKey, sessionActorKey, cookieActorKey)) {
        return { next: room, errorStatus: 403, errorCode: 'forbidden_player_identity' };
      }

      if (action === 'ready') {
        if (room.kickedIds.includes(playerId)) {
          return { next: room, errorStatus: 403, errorCode: 'kicked_by_host' };
        }
        if (room.status === 'started') {
          return { next: room, errorStatus: 409, errorCode: 'match_already_started' };
        }
        self.ready = Boolean(body.ready);
        if (!isArena && !self.ready && room.status === 'countdown') {
          room.status = 'lobby';
          room.startsAt = null;
          room.currentRound = 0;
        }
        return { next: room };
      }

      if (action === 'kick') {
        if (room.hostId !== playerId) {
          return { next: room, errorStatus: 403, errorCode: 'only_host_can_kick' };
        }
        if (room.status === 'started') {
          return { next: room, errorStatus: 409, errorCode: 'match_already_started' };
        }
        const targetId =
          typeof body.targetPlayerId === 'string' ? body.targetPlayerId.trim() : '';
        if (!targetId || targetId === room.hostId) {
          return { next: room, errorStatus: 400, errorCode: 'invalid_kick_target' };
        }
        const target = room.players.find((p) => p.id === targetId);
        if (!target) {
          return { next: room, errorStatus: 404, errorCode: 'player_not_found' };
        }
        room.players = room.players.filter((p) => p.id !== targetId);
        if (!room.kickedIds.includes(targetId)) {
          room.kickedIds.push(targetId);
        }
        if (target.actorKey) {
          if (!room.kickedActorKeys) room.kickedActorKeys = [];
          if (!room.kickedActorKeys.includes(target.actorKey)) {
            room.kickedActorKeys.push(target.actorKey);
          }
        }
        if (room.status === 'countdown' && room.players.length < 2) {
          room.status = 'lobby';
          room.startsAt = null;
          room.currentRound = 0;
        }
        return { next: room };
      }

      if (action === 'start') {
        if (room.hostId !== playerId) {
          return { next: room, errorStatus: 403, errorCode: 'only_host_can_start' };
        }
        if (room.players.length < 2) {
          return { next: room, errorStatus: 400, errorCode: 'waiting_for_opponent' };
        }
        if (!isArena && !room.players.every((p) => p.ready)) {
          return { next: room, errorStatus: 400, errorCode: 'players_not_ready' };
        }
        if (room.status === 'lobby') {
          const baseNow = Date.parse(nowIso) || Date.now();
          room.status = 'countdown';
          room.startsAt = new Date(baseNow + 5000).toISOString();
          room.currentRound = 1;
        }
        return { next: room };
      }

      if (action === 'round_answer') {
        if (room.kickedIds.includes(playerId)) {
          return { next: room, errorStatus: 403, errorCode: 'kicked_by_host' };
        }
        if (room.status === 'lobby') {
          return { next: room, errorStatus: 409, errorCode: 'match_not_started' };
        }
        const activeRound = Math.max(1, Number(room.currentRound) || 1);
        const rawRound = Number(body.roundIndex ?? activeRound);
        const roundIndex = Number.isFinite(rawRound)
          ? Math.max(1, Math.min(room.questionCount, Math.floor(rawRound)))
          : activeRound;

        if ((self.lastAnsweredRound ?? 0) >= roundIndex) {
          return { next: room };
        }

        // Server-side grading ONLY: ignore any client-submitted `correct` boolean
        const selectedOptionIndex = sanitizeSelectedOptionIndex(body.selectedOptionIndex);
        const answerLang = body.lang === 'en' ? 'en' : 'tr';
        const cardId = room.cardIds[roundIndex - 1];
        const expectedCorrectIndex = resolveCorrectIndexFromAnswerKey(
          room.answerKey,
          cardId,
          answerLang
        );
        const isCorrect =
          selectedOptionIndex !== null &&
          expectedCorrectIndex !== null &&
          selectedOptionIndex === expectedCorrectIndex;

        const nowMs = Date.parse(nowIso) || Date.now();
        const remaining = getArenaRoundRemainingSec(room, nowMs);
        const speedBonus = isCorrect ? Math.max(0, remaining) * 4 : 0;
        const roundPoints = isCorrect ? 100 + speedBonus : 0;

        const nextAnswers = Array.isArray(self.answers) ? [...self.answers] : [];
        nextAnswers[roundIndex - 1] = isCorrect;

        self.answers = nextAnswers;
        self.lastAnsweredRound = roundIndex;
        self.score = Math.min(10000, Math.max(0, (self.score ?? 0) + roundPoints));
        const cleanElapsed = sanitizeElapsedSec(body.elapsedSec);
        if (cleanElapsed !== null) {
          self.elapsedSec = (self.elapsedSec ?? 0) + Math.min(roundSeconds, cleanElapsed);
        }
        if (roundIndex >= room.questionCount) {
          self.finishedAt = nowIso;
        }
        room.status = 'started';
        return { next: room };
      }

      if (action === 'next_round') {
        if (room.hostId !== playerId) {
          return { next: room, errorStatus: 403, errorCode: 'only_host_can_advance' };
        }
        if (room.status === 'lobby') {
          return { next: room, errorStatus: 409, errorCode: 'match_not_started' };
        }
        const current = Math.max(1, Number(room.currentRound) || 1);
        const rawFromRound = Number(body.fromRound);
        if (Number.isFinite(rawFromRound) && rawFromRound >= 1 && current > Math.floor(rawFromRound)) {
          // Round already auto-advanced (or duplicate click); return current room idempotently.
          return { next: room };
        }
        const nextRound = Math.min(room.questionCount + 1, current + 1);
        room.status = 'started';
        room.currentRound = nextRound;
        room.startsAt = nowIso;
        if (nextRound > room.questionCount) {
          for (const p of room.players) {
            if (!p.finishedAt) {
              p.finishedAt = nowIso;
            }
            if (p.score === null) {
              p.score = 0;
            }
          }
        }
        return { next: room };
      }

      if (action === 'complete') {
        if (room.kickedIds.includes(playerId)) {
          return { next: room, errorStatus: 403, errorCode: 'kicked_by_host' };
        }
        if (room.status === 'lobby') {
          return { next: room, errorStatus: 409, errorCode: 'match_not_started' };
        }
        if (self.finishedAt !== null) {
          return { next: room, errorStatus: 409, errorCode: 'already_completed' };
        }
        if (room.startsAt && Date.parse(nowIso) < Date.parse(room.startsAt) - 1000) {
          return { next: room, errorStatus: 409, errorCode: 'match_not_started' };
        }

        const boundedQuestionCount = Math.min(
          15,
          Math.max(1, room.cardIds.length || room.questionCount)
        );
        // Server-side grading ONLY: ignore client-submitted `answers` booleans and `score`
        const selectedOptionIndices = sanitizeSelectedOptionIndices(
          body.selectedOptionIndices,
          boundedQuestionCount
        );
        const answerLang = body.lang === 'en' ? 'en' : 'tr';
        const cleanElapsed = sanitizeElapsedSec(body.elapsedSec);

        if (!selectedOptionIndices || selectedOptionIndices.length === 0) {
          self.score = 0;
          self.answers = [];
          if (cleanElapsed !== null) {
            self.elapsedSec = cleanElapsed;
          }
        } else {
          const gradedAnswers: boolean[] = [];
          let correctCount = 0;
          let streak = 0;
          let comboScore = 0;

          for (let i = 0; i < boundedQuestionCount; i += 1) {
            const chosen = selectedOptionIndices[i] ?? null;
            const expected = resolveCorrectIndexFromAnswerKey(
              room.answerKey,
              room.cardIds[i],
              answerLang
            );
            const ans = chosen !== null && expected !== null && chosen === expected;
            gradedAnswers.push(ans);
            if (ans) {
              correctCount += 1;
              streak += 1;
              comboScore += 100 + 25 * streak;
            } else {
              streak = 0;
            }
          }

          const serverElapsedSec = room.startsAt
            ? Math.max(2, Math.floor((Date.parse(nowIso) - Date.parse(room.startsAt)) / 1000))
            : 60;
          const effectiveElapsedSec =
            cleanElapsed !== null
              ? Math.max(Math.max(2, serverElapsedSec - 2), cleanElapsed)
              : serverElapsedSec;
          const speedBonus = correctCount > 0 ? Math.max(0, 60 - effectiveElapsedSec) * 5 : 0;

          self.score = correctCount === 0 ? 0 : Math.min(5000, comboScore + speedBonus);
          self.elapsedSec = effectiveElapsedSec;
          self.answers = gradedAnswers;
        }
        self.finishedAt = nowIso;
        room.status = 'started';
        return { next: room };
      }

      if (action === 'reaction') {
        if (room.kickedIds.includes(playerId)) {
          return { next: room, errorStatus: 403, errorCode: 'kicked_by_host' };
        }
        const cleanUrl = sanitizeReactionGifUrl(body.gifUrl);
        if (!cleanUrl) {
          return { next: room, errorStatus: 400, errorCode: 'invalid_gif_url' };
        }
        const cleanTitle = sanitizeDisplayText(body.title, 80);
        self.reactionGif = {
          url: cleanUrl,
          ...(cleanTitle ? { title: cleanTitle } : {}),
          sentAt: nowIso,
        };
        return { next: room };
      }

      if (action === 'leave') {
        room.players = room.players.filter((p) => p.id !== playerId);
        if (room.hostId === playerId && room.players.length > 0) {
          room.hostId = room.players[0].id;
        }
        if (room.status === 'countdown' && room.players.length < 2) {
          room.status = 'lobby';
          room.startsAt = null;
          room.currentRound = 0;
        }
        return { next: room };
      }

      return { next: room, errorStatus: 400, errorCode: 'unknown_action' };
    });

    if (!result.ok || !result.room) {
      return NextResponse.json(
        {
          ok: false,
          error: result.error || 'action_failed',
          room: result.room ? toPublicScrollaRoom(result.room) : null,
          serverNow: result.serverNow,
        },
        { status: result.status, headers: NO_STORE_HEADERS }
      );
    }

    const serverNowMs = Date.parse(result.serverNow) || Date.now();
    const response = NextResponse.json(
      {
        ok: true,
        room: toPublicScrollaRoom(result.room),
        roundRemainingSec: getArenaRoundRemainingSec(result.room, serverNowMs),
        revealRemainingSec: getArenaRevealRemainingSec(result.room, serverNowMs),
        serverNow: result.serverNow,
      },
      { headers: NO_STORE_HEADERS }
    );
    if (mintedActor) {
      setSignedDuelActorCookie(response, mintedActor, request);
    }
    return response;
  } catch (err) {
    console.error('[API /api/duels/[code] POST] Error:', err);
    return NextResponse.json(
      { ok: false, error: 'duel_action_failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
