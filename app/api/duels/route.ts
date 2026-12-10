import { NextResponse } from 'next/server';
import { getVocabularyFacts } from '@/data/vocabularyFacts';
import type { CategoryFilter } from '@/i18n/translations';
import { getSessionUserFromRequest } from '@/lib/auth';
import { getAllFactsServer } from '@/lib/db';
import { createScrollaRoomServer, listPublicScrollaRoomsServer } from '@/lib/duelServer';
import {
  isDummyActorId,
  normalizeDuelCategory,
  normalizeRoomMode,
  sanitizeArenaMaxPlayers,
  sanitizeRoundSeconds,
  toPublicScrollaRoom,
  type DuelAnswerKeyMap,
} from '@/lib/duelStore';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import {
  enforceSameOrigin,
  mintDuelActorId,
  readJsonBodyWithLimit,
  readSignedDuelActorFromRequest,
  setSignedDuelActorCookie,
} from '@/lib/requestSecurity';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

function fisherYatesShuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function pickDuelCardIds(
  facts: Awaited<ReturnType<typeof getAllFactsServer>>,
  category: CategoryFilter,
  count: number,
  explicitIds?: string[]
): string[] {
  const vocabPool = category === 'vocabulary' ? getVocabularyFacts() : [];
  const knownIds = new Set(
    category === 'vocabulary' ? vocabPool.map((item) => item.id) : facts.map((item) => item.id)
  );

  if (Array.isArray(explicitIds) && explicitIds.length >= 2) {
    const validExplicit = Array.from(
      new Set(
        explicitIds
          .map((id) => String(id).trim().slice(0, 140))
          .filter((id) => Boolean(id) && knownIds.has(id))
      )
    ).slice(0, count);
    if (validExplicit.length >= 2) {
      return validExplicit;
    }
  }

  if (category === 'vocabulary' && vocabPool.length > 0) {
    return fisherYatesShuffle(vocabPool)
      .slice(0, count)
      .map((item) => item.id);
  }

  const pool =
    category === 'all' || category === 'vocabulary'
      ? facts
      : facts.filter((f) => f.category === category);
  const source = pool.length >= count ? pool : facts;
  return fisherYatesShuffle(source)
    .slice(0, count)
    .map((f) => f.id);
}

function buildAuthoritativeAnswerKey(
  cardIds: string[],
  facts: Awaited<ReturnType<typeof getAllFactsServer>>,
  vocabPool: ReturnType<typeof getVocabularyFacts>
): DuelAnswerKeyMap {
  const factById = new Map<string, (typeof facts)[number]>();
  for (const fact of facts) {
    factById.set(fact.id, fact);
    if (fact.slug) factById.set(fact.slug, fact);
    if (fact.tr?.slug) factById.set(fact.tr.slug, fact);
    if (fact.en?.slug) factById.set(fact.en.slug, fact);
  }

  const vocabById = new Map<string, (typeof vocabPool)[number]>();
  for (const vocab of vocabPool) {
    vocabById.set(vocab.id, vocab);
  }

  const answerKey: DuelAnswerKeyMap = {};
  for (const cardId of cardIds) {
    const fact = factById.get(cardId);
    if (fact) {
      const trIdx = typeof fact.tr?.quiz?.correctIndex === 'number' ? fact.tr.quiz.correctIndex : 0;
      const enIdx =
        typeof fact.en?.quiz?.correctIndex === 'number' ? fact.en.quiz.correctIndex : trIdx;
      answerKey[cardId] = { tr: trIdx, en: enIdx };
      continue;
    }
    const vocab = vocabById.get(cardId);
    if (vocab) {
      const trIdx = vocab.correctIndex <= 2 ? vocab.correctIndex : 0;
      answerKey[cardId] = { tr: trIdx, en: 0 };
    }
  }
  return answerKey;
}

export async function GET(request: Request) {
  const ip = extractClientIp(request);
  const sessionUser = await getSessionUserFromRequest(request).catch(() => null);
  const existingCookieActor = readSignedDuelActorFromRequest(request);
  const actorKey = sessionUser
    ? `u:${sessionUser.id}`
    : existingCookieActor
      ? `a:${existingCookieActor}`
      : null;

  if (actorKey) {
    const rlActor = checkRateLimit(`duel_public_list_actor:${actorKey}`, 120, 60_000);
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
  const rlIp = checkRateLimit(`duel_public_list_ip:${ip}`, 2000, 60_000);
  if (!rlIp.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rlIp.retryAfterSec) } }
    );
  }

  const url = new URL(request.url);
  const wantsPublic = url.searchParams.get('public') === 'true';
  if (!wantsPublic) {
    return NextResponse.json(
      { ok: false, error: 'missing_public_filter' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const rawMode = url.searchParams.get('mode');
  const mode = rawMode === 'arena' || rawMode === '1v1' ? rawMode : undefined;
  const category = url.searchParams.get('category') || undefined;
  const rawLimit = Number(url.searchParams.get('limit') || 20);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(30, Math.floor(rawLimit))) : 20;

  try {
    const { rooms, serverNow } = await listPublicScrollaRoomsServer({
      mode,
      category,
      limit,
    });
    return NextResponse.json(
      {
        ok: true,
        rooms: rooms.map(toPublicScrollaRoom),
        serverNow,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[API /api/duels GET] Failed to list public rooms:', err);
    return NextResponse.json(
      { ok: false, error: 'list_rooms_failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(request: Request) {
  const originErr = enforceSameOrigin(request);
  if (originErr) return originErr;

  const ip = extractClientIp(request);
  const sessionUser = await getSessionUserFromRequest(request).catch(() => null);
  const existingCookieActor = readSignedDuelActorFromRequest(request);
  const actorKey = sessionUser
    ? `u:${sessionUser.id}`
    : existingCookieActor
      ? `a:${existingCookieActor}`
      : null;

  if (actorKey) {
    const rlActorMinute = checkRateLimit(`duel_create_1m_actor:${actorKey}`, 15, 60_000);
    if (!rlActorMinute.allowed) {
      return NextResponse.json(
        { ok: false, error: 'rate_limited' },
        {
          status: 429,
          headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rlActorMinute.retryAfterSec) },
        }
      );
    }
  }
  const rlIpMinute = checkRateLimit(`duel_create_1m_ip:${ip}`, 120, 60_000);
  if (!rlIpMinute.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      {
        status: 429,
        headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rlIpMinute.retryAfterSec) },
      }
    );
  }
  const rlIpTenMin = checkRateLimit(`duel_create_10m_ip:${ip}`, 360, 10 * 60_000);
  if (!rlIpTenMin.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      {
        status: 429,
        headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rlIpTenMin.retryAfterSec) },
      }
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
    const hostId = typeof body.hostId === 'string' ? body.hostId.trim() : '';
    const hostName = typeof body.hostName === 'string' ? body.hostName.trim() : 'Kâşif';
    const hostEmoji = typeof body.hostEmoji === 'string' ? body.hostEmoji.trim() : '⚡';
    const mode = normalizeRoomMode(body.mode);
    const maxPlayers = sanitizeArenaMaxPlayers(mode, body.maxPlayers);
    const roundSeconds = sanitizeRoundSeconds(body.roundSeconds);
    const category = normalizeDuelCategory(body.category);
    const rawCount = Number(body.questionCount || 5);
    const questionCount = [3, 5, 7, 10].includes(rawCount) ? rawCount : 5;
    const explicitCardIds = Array.isArray(body.cardIds) ? (body.cardIds as string[]) : undefined;
    const isPublic = Boolean(body.isPublic);

    if (isDummyActorId(hostId)) {
      return NextResponse.json(
        { ok: false, error: 'invalid_host_id' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const mintedActor = !sessionUser && !existingCookieActor ? mintDuelActorId() : null;
    const hostActorKey = sessionUser
      ? `u:${sessionUser.id}`
      : `a:${existingCookieActor || mintedActor}`;

    const facts = category === 'vocabulary' ? [] : await getAllFactsServer();
    const vocabPool = getVocabularyFacts();
    const cardIds = pickDuelCardIds(facts, category, questionCount, explicitCardIds);
    const answerKey = buildAuthoritativeAnswerKey(cardIds, facts, vocabPool);

    const { room, serverNow } = await createScrollaRoomServer({
      hostId,
      hostActorKey,
      hostName,
      hostEmoji,
      mode,
      maxPlayers,
      roundSeconds,
      category,
      questionCount: cardIds.length || questionCount,
      cardIds,
      answerKey,
      isPublic,
    });

    const response = NextResponse.json(
      {
        ok: true,
        code: room.code,
        room: toPublicScrollaRoom(room),
        serverNow,
      },
      { headers: NO_STORE_HEADERS }
    );
    if (mintedActor) {
      setSignedDuelActorCookie(response, mintedActor, request);
    }
    return response;
  } catch (err) {
    console.error('[API /api/duels POST] Failed to create room:', err);
    return NextResponse.json(
      { ok: false, error: 'create_room_failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
