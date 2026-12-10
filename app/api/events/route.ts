import { NextResponse } from 'next/server';
import { getVocabularyFacts } from '@/data/vocabularyFacts';
import { resolveRequestAttribution, toDbAttributionFields } from '@/lib/attribution';
import { getSessionUserFromRequest, syncAuthenticatedUserFromEvents } from '@/lib/auth';
import { getChallengeByCode } from '@/lib/challenges';
import { ensureSchema, getPool, hasDatabaseUrl, loadSeedFactsFromDisk } from '@/lib/db';
import {
  getMemoryGrowthEvents,
  getMemoryProfileMap,
  getProfileByDeviceId,
  isValidDeviceId,
} from '@/lib/dbActions';
import { sanitizeDisplayText } from '@/lib/originPolicy';
import { checkRateLimit, consumeXpBudget, extractClientIp } from '@/lib/rateLimit';
import {
  enforceSameOrigin,
  readJsonBodyWithLimit,
  readSignedDeviceIdFromRequest,
  setSignedDeviceCookie,
} from '@/lib/requestSecurity';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

const MAX_BATCH_EVENTS = 50;
const MAX_META_BYTES = 2048;
const MAX_XP_PER_BATCH = 150;

let cachedStaticSlugs: Set<string> | null = null;

function getStaticKnownSlugs(): Set<string> {
  if (cachedStaticSlugs) return cachedStaticSlugs;
  const out = new Set<string>();
  for (const fact of loadSeedFactsFromDisk()) {
    if (fact.id) out.add(fact.id);
    if (fact.slug) out.add(fact.slug);
    if (fact.sketchType) out.add(fact.sketchType);
    if (fact.tr?.slug) out.add(fact.tr.slug);
    if (fact.en?.slug) out.add(fact.en.slug);
  }
  for (const vocab of getVocabularyFacts()) {
    if (vocab.id) out.add(vocab.id);
    if (vocab.word) out.add(vocab.word);
  }
  cachedStaticSlugs = out;
  return out;
}

const EVENT_XP_WEIGHTS: Record<string, number> = {
  view: 15,
  card_dwell: 15,
  like: 5,
  unlike: 0,
  save: 10,
  unsave: 0,
  expand: 0,
  quick_guess: 20,
  guess: 20,
  quiz_answer: 15,
  detail_open: 5,
  share: 15,
  duel: 25,
  profile_sync: 0,
};

/** Event types that award XP at most once per (device, fact_slug, type). */
const XP_ONCE_EVENT_TYPES = new Set([
  'view',
  'card_dwell',
  'save',
  'quick_guess',
  'guess',
  'quiz_answer',
  'detail_open',
  'share',
  'duel',
]);

const GROWTH_LIFECYCLE_EVENT_TYPES = new Set(['session_landing', 'challenge_complete']);

const ALLOWED_EVENT_TYPES = new Set([
  ...Object.keys(EVENT_XP_WEIGHTS),
  ...GROWTH_LIFECYCLE_EVENT_TYPES,
]);

const CHALLENGE_SLUG_RE = /^challenge-([A-Za-z0-9]{6,8})$/;
const DUEL_SLUG_RE = /^duel-([A-Za-z0-9_-]{3,40})$/;
const LEAGUE_SLUG_RE = /^league-([A-Za-z0-9_-]{3,40})$/;

type GrowthClassification =
  | { kind: 'challenge'; code: string; slug: string }
  | { kind: 'duel'; slug: string }
  | { kind: 'league'; slug: string }
  | { kind: 'lifecycle'; slug: string };

function classifyGrowthEvent(eventType: string, factSlug: string): GrowthClassification | null {
  const challengeMatch = CHALLENGE_SLUG_RE.exec(factSlug);
  if (challengeMatch?.[1]) {
    const code = challengeMatch[1].toUpperCase();
    return { kind: 'challenge', code, slug: `challenge-${code}` };
  }
  if (DUEL_SLUG_RE.test(factSlug)) {
    return { kind: 'duel', slug: factSlug };
  }
  if (LEAGUE_SLUG_RE.test(factSlug)) {
    return { kind: 'league', slug: factSlug };
  }
  if (eventType === 'session_landing') {
    return { kind: 'lifecycle', slug: factSlug || 'session_landing' };
  }
  return null;
}

interface IncomingEventItem {
  device_id?: string;
  fact_slug?: string;
  category?: string;
  event_type?: string;
  meta?: Record<string, unknown>;
  xp?: number;
  streak?: number;
  username?: string;
}

interface IncomingEventsPayload {
  device_id?: string;
  fact_slug?: string;
  category?: string;
  event_type?: string;
  meta?: Record<string, unknown>;
  xp?: number;
  streak?: number;
  username?: string;
  attribution?: unknown;
  events?: IncomingEventItem[];
}

function sanitizeEventMeta(raw: unknown): string {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return '{}';
  }
  const serialized = JSON.stringify(raw);
  if (Buffer.byteLength(serialized, 'utf8') <= MAX_META_BYTES) {
    return serialized;
  }
  return JSON.stringify({ truncated: true });
}

export async function POST(request: Request) {
  const originErr = enforceSameOrigin(request);
  if (originErr) return originErr;

  const clientIp = extractClientIp(request);
  const limitResult = checkRateLimit(`events:${clientIp}`, 120, 60_000);
  if (!limitResult.allowed) {
    return NextResponse.json(
      { ok: false, error: 'Too many event requests. Please slow down.' },
      {
        status: 429,
        headers: { ...NO_STORE_HEADERS, 'Retry-After': String(limitResult.retryAfterSec) },
      }
    );
  }

  const parsed = await readJsonBodyWithLimit<IncomingEventsPayload>(request, 64 * 1024);
  if (!parsed.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: parsed.status === 413 ? 'Events payload too large.' : 'Invalid JSON request body.',
      },
      { status: parsed.status, headers: NO_STORE_HEADERS }
    );
  }
  const body = parsed.data;

  const rawList: IncomingEventItem[] = (
    Array.isArray(body.events)
      ? body.events
      : [
          {
            device_id: body.device_id,
            fact_slug: body.fact_slug,
            category: body.category,
            event_type: body.event_type,
            meta: body.meta,
            username: body.username,
          },
        ]
  ).slice(0, MAX_BATCH_EVENTS);

  const bodyDeviceId = isValidDeviceId(body.device_id) ? body.device_id.trim().slice(0, 128) : '';
  const firstItemDeviceId =
    rawList
      .map((item) =>
        typeof item.device_id === 'string' ? item.device_id.trim().slice(0, 128) : ''
      )
      .find((id) => isValidDeviceId(id)) || '';
  const targetDeviceId = bodyDeviceId || firstItemDeviceId;

  if (!isValidDeviceId(targetDeviceId)) {
    return NextResponse.json(
      { ok: false, error: 'invalid_device_id' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const boundDeviceId = readSignedDeviceIdFromRequest(request);
  const [sessionUser, existing] = await Promise.all([
    getSessionUserFromRequest(request).catch(() => null),
    getProfileByDeviceId(targetDeviceId).catch(() => ({
      persisted: false,
      profile: null,
    })),
  ]);

  if (
    (existing.profile?.userId && sessionUser?.id !== existing.profile.userId) ||
    (boundDeviceId &&
      boundDeviceId !== targetDeviceId &&
      !(
        sessionUser &&
        (existing.profile?.userId === sessionUser.id ||
          sessionUser.linkedDeviceIds.includes(targetDeviceId))
      ))
  ) {
    return NextResponse.json(
      { ok: false, error: 'forbidden' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const shouldBindCookie =
    !boundDeviceId && (!existing.profile?.userId || existing.profile.userId === sessionUser?.id);

  const validEvents = rawList
    .filter((item) => {
      if (typeof item.device_id === 'string' && item.device_id.trim().length > 0) {
        return item.device_id.trim().slice(0, 128) === targetDeviceId;
      }
      return true;
    })
    .map((item) => ({
      device_id: targetDeviceId,
      fact_slug: String(item.fact_slug || '')
        .trim()
        .slice(0, 200),
      category: String(item.category || 'general')
        .trim()
        .slice(0, 64),
      event_type: String(item.event_type || '').trim(),
      rawMeta:
        item.meta && typeof item.meta === 'object' && !Array.isArray(item.meta)
          ? (item.meta as Record<string, unknown>)
          : undefined,
      metaJson: sanitizeEventMeta(item.meta),
      username:
        typeof item.username === 'string'
          ? sanitizeDisplayText(item.username, 28) || undefined
          : undefined,
    }))
    .filter((ev) => ALLOWED_EVENT_TYPES.has(ev.event_type));

  let latestUsername =
    typeof body.username === 'string'
      ? sanitizeDisplayText(body.username, 28) || undefined
      : undefined;

  const resolvedUserId = sessionUser?.id ?? existing.profile?.userId ?? null;
  const requestAttribution = resolveRequestAttribution(request, body.attribution);
  const attrFields = toDbAttributionFields(requestAttribution);
  const preFilteredDropped = Math.max(0, rawList.length - validEvents.length);
  const knownSlugs = new Set<string>(getStaticKnownSlugs());
  const addedLikes: string[] = [];
  const removedLikes: string[] = [];
  const addedSaves: string[] = [];
  const removedSaves: string[] = [];
  const viewedSlugs: string[] = [];

  if (!hasDatabaseUrl()) {
    let memXpDelta = 0;
    let memProcessed = 0;
    let memDropped = preFilteredDropped;
    const seenInBatch = new Set<string>();
    const memGrowthEvents = getMemoryGrowthEvents();
    const profileMap = getMemoryProfileMap();
    const prevMemProfile = profileMap.get(targetDeviceId) ?? existing.profile ?? null;
    const effectiveSource = prevMemProfile?.acquisitionSource ?? attrFields.acquisitionSource;
    const effectiveMedium = prevMemProfile?.acquisitionMedium ?? attrFields.acquisitionMedium;
    const effectiveCampaign = prevMemProfile?.acquisitionCampaign ?? attrFields.acquisitionCampaign;

    for (const ev of validEvents) {
      if (ev.username) latestUsername = ev.username;

      if (ev.event_type === 'profile_sync') {
        memProcessed += 1;
        continue;
      }

      const growthClass = classifyGrowthEvent(ev.event_type, ev.fact_slug);
      if (growthClass) {
        if (growthClass.kind === 'challenge') {
          const foundChallenge = await getChallengeByCode(growthClass.code);
          if (!foundChallenge) {
            memDropped += 1;
            continue;
          }
        }
        memGrowthEvents.push({
          deviceId: ev.device_id,
          userId: resolvedUserId,
          eventSlug: growthClass.slug,
          category: ev.category,
          eventType: ev.event_type,
          meta: ev.rawMeta ?? {},
          acquisitionSource: effectiveSource,
          acquisitionMedium: effectiveMedium,
          acquisitionCampaign: effectiveCampaign,
          createdAt: new Date().toISOString(),
        });
        if (memGrowthEvents.length > 5000) {
          memGrowthEvents.splice(0, memGrowthEvents.length - 5000);
        }
        memProcessed += 1;
        continue;
      }

      if (GROWTH_LIFECYCLE_EVENT_TYPES.has(ev.event_type)) {
        memDropped += 1;
        continue;
      }

      const isKnownSlug = Boolean(ev.fact_slug && knownSlugs.has(ev.fact_slug));
      if (!isKnownSlug) {
        memDropped += 1;
        continue;
      }

      memProcessed += 1;

      if (ev.event_type === 'like') {
        addedLikes.push(ev.fact_slug);
        if (!seenInBatch.has(`like:${ev.fact_slug}`)) {
          seenInBatch.add(`like:${ev.fact_slug}`);
          memXpDelta += EVENT_XP_WEIGHTS.like ?? 0;
        }
      } else if (ev.event_type === 'unlike') {
        removedLikes.push(ev.fact_slug);
      } else if (ev.event_type === 'save') {
        addedSaves.push(ev.fact_slug);
        if (!seenInBatch.has(`save:${ev.fact_slug}`)) {
          seenInBatch.add(`save:${ev.fact_slug}`);
          memXpDelta += EVENT_XP_WEIGHTS.save ?? 0;
        }
      } else if (ev.event_type === 'unsave') {
        removedSaves.push(ev.fact_slug);
      } else if (ev.event_type === 'view' || ev.event_type === 'card_dwell') {
        viewedSlugs.push(ev.fact_slug);
        if (!seenInBatch.has(`view:${ev.fact_slug}`)) {
          seenInBatch.add(`view:${ev.fact_slug}`);
          memXpDelta += EVENT_XP_WEIGHTS.view ?? 0;
        }
      } else if (ev.event_type === 'quiz_answer') {
        const shouldAward = ev.rawMeta?.correct === true && ev.rawMeta?.award_xp === true;
        if (shouldAward && !seenInBatch.has(`quiz_answer:${ev.fact_slug}`)) {
          seenInBatch.add(`quiz_answer:${ev.fact_slug}`);
          memXpDelta += EVENT_XP_WEIGHTS.quiz_answer ?? 0;
        }
      } else if (ev.event_type === 'quick_guess' || ev.event_type === 'guess') {
        if (!seenInBatch.has(`guess:${ev.fact_slug}`)) {
          seenInBatch.add(`guess:${ev.fact_slug}`);
          const rawAward = Number(ev.rawMeta?.xp_awarded);
          const guessXp =
            Number.isFinite(rawAward) && rawAward >= 0
              ? Math.min(20, Math.floor(rawAward))
              : EVENT_XP_WEIGHTS.quick_guess;
          memXpDelta += guessXp;
        }
      } else if (ev.event_type !== 'expand') {
        const key = `${ev.event_type}:${ev.fact_slug}`;
        if (!XP_ONCE_EVENT_TYPES.has(ev.event_type) || !seenInBatch.has(key)) {
          seenInBatch.add(key);
          memXpDelta += EVENT_XP_WEIGHTS[ev.event_type] ?? 0;
        }
      }
    }
    const boundedMemXp = Math.min(MAX_XP_PER_BATCH, consumeXpBudget(targetDeviceId, memXpDelta));

    if (memProcessed > 0 || attrFields.firstTouchAttribution) {
      const todayStr = new Date().toISOString().slice(0, 10);
      const removedLikeSet = new Set(removedLikes);
      const removedSaveSet = new Set(removedSaves);
      profileMap.set(targetDeviceId, {
        deviceId: targetDeviceId,
        userId: prevMemProfile?.userId ?? resolvedUserId,
        username: latestUsername || prevMemProfile?.username || 'Merak Kâşifi',
        handle: prevMemProfile?.handle || '',
        xp: (prevMemProfile?.xp ?? 0) + boundedMemXp,
        weeklyXp: (prevMemProfile?.weeklyXp ?? 0) + boundedMemXp,
        dailyBestScore: prevMemProfile?.dailyBestScore ?? 0,
        lastDailyQuizDate: prevMemProfile?.lastDailyQuizDate ?? '',
        streak:
          boundedMemXp > 0
            ? Math.max(prevMemProfile?.streak ?? 0, 1)
            : (prevMemProfile?.streak ?? 0),
        lastVisitDate: todayStr,
        seenIds: Array.from(new Set([...(prevMemProfile?.seenIds ?? []), ...viewedSlugs])).slice(
          -2500
        ),
        favoriteIds: Array.from(
          new Set([
            ...(prevMemProfile?.favoriteIds ?? []).filter((id) => !removedSaveSet.has(id)),
            ...addedSaves,
          ])
        ).slice(-500),
        likedIds: Array.from(
          new Set([
            ...(prevMemProfile?.likedIds ?? []).filter((id) => !removedLikeSet.has(id)),
            ...addedLikes,
          ])
        ).slice(-500),
        vocabNotebook: prevMemProfile?.vocabNotebook ?? [],
        categoryWeights: prevMemProfile?.categoryWeights ?? {},
        categoryAccuracy: prevMemProfile?.categoryAccuracy ?? {},
        badges: prevMemProfile?.badges ?? [],
        uiLang: prevMemProfile?.uiLang ?? null,
        nativeLang: prevMemProfile?.nativeLang ?? null,
        learningLangs: prevMemProfile?.learningLangs ?? ['en'],
        activeTargetLang: prevMemProfile?.activeTargetLang ?? 'en',
        weeklyDigestOptIn: prevMemProfile?.weeklyDigestOptIn ?? false,
        acquisitionSource: prevMemProfile?.acquisitionSource ?? attrFields.acquisitionSource,
        acquisitionMedium: prevMemProfile?.acquisitionMedium ?? attrFields.acquisitionMedium,
        acquisitionCampaign: prevMemProfile?.acquisitionCampaign ?? attrFields.acquisitionCampaign,
        acquisitionRef: prevMemProfile?.acquisitionRef ?? attrFields.acquisitionRef,
        landingPath: prevMemProfile?.landingPath ?? attrFields.landingPath,
        referrerHost: prevMemProfile?.referrerHost ?? attrFields.referrerHost,
        firstTouchAttribution:
          prevMemProfile?.firstTouchAttribution ?? attrFields.firstTouchAttribution,
        createdAt: prevMemProfile?.createdAt ?? new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }

    if (
      sessionUser &&
      (boundedMemXp > 0 ||
        addedLikes.length > 0 ||
        removedLikes.length > 0 ||
        addedSaves.length > 0 ||
        removedSaves.length > 0 ||
        viewedSlugs.length > 0 ||
        Boolean(latestUsername))
    ) {
      await syncAuthenticatedUserFromEvents({
        userId: sessionUser.id,
        deviceId: targetDeviceId,
        xpDelta: boundedMemXp,
        username: latestUsername,
        addedLikes,
        removedLikes,
        addedFavorites: addedSaves,
        removedFavorites: removedSaves,
        addedSeenIds: viewedSlugs,
      }).catch(() => {});
    }

    const response = NextResponse.json(
      {
        ok: true,
        processed: memProcessed,
        dropped: memDropped,
        likesMap: {},
        xpAwarded: boundedMemXp,
      },
      { headers: NO_STORE_HEADERS }
    );
    if (shouldBindCookie) {
      setSignedDeviceCookie(response, targetDeviceId, request);
    }
    return response;
  }

  try {
    await ensureSchema();
    const pool = getPool();

    const candidateChallengeCodes = Array.from(
      new Set(
        validEvents
          .map((ev) => classifyGrowthEvent(ev.event_type, ev.fact_slug))
          .filter(
            (c): c is { kind: 'challenge'; code: string; slug: string } => c?.kind === 'challenge'
          )
          .map((c) => c.code)
      )
    );
    const validChallengeCodes = new Set<string>();
    if (candidateChallengeCodes.length > 0) {
      const challengeRows = await pool.query<{ code: string }>(
        `SELECT code FROM challenges WHERE code = ANY($1::text[])`,
        [candidateChallengeCodes]
      );
      for (const row of challengeRows.rows) {
        if (row.code) validChallengeCodes.add(row.code.toUpperCase());
      }
    }

    const unknownSlugs = Array.from(
      new Set(
        validEvents
          .filter((ev) => !classifyGrowthEvent(ev.event_type, ev.fact_slug))
          .map((ev) => ev.fact_slug)
          .filter((slug) => Boolean(slug) && !knownSlugs.has(slug))
      )
    );
    if (unknownSlugs.length > 0) {
      const [dbFacts, dbVocab] = await Promise.all([
        pool.query<{ matched: string }>(
          `SELECT slug AS matched FROM facts WHERE slug = ANY($1::text[])
           UNION
           SELECT sketch_type AS matched FROM facts WHERE sketch_type = ANY($1::text[])
           UNION
           SELECT id::text AS matched FROM facts WHERE id::text = ANY($1::text[])`,
          [unknownSlugs]
        ),
        pool.query<{ matched: string }>(
          `SELECT id AS matched FROM vocabulary_cards WHERE id = ANY($1::text[])
           UNION
           SELECT word AS matched FROM vocabulary_cards WHERE word = ANY($1::text[])`,
          [unknownSlugs]
        ),
      ]);
      for (const row of [...dbFacts.rows, ...dbVocab.rows]) {
        if (row.matched) knownSlugs.add(row.matched);
      }
    }

    const likesMap: Record<string, number> = {};
    let processed = 0;
    let dropped = preFilteredDropped;
    let computedXpDelta = 0;
    const effectiveSource = existing.profile?.acquisitionSource ?? attrFields.acquisitionSource;
    const effectiveMedium = existing.profile?.acquisitionMedium ?? attrFields.acquisitionMedium;
    const effectiveCampaign =
      existing.profile?.acquisitionCampaign ?? attrFields.acquisitionCampaign;

    // Collect distinct known non-profile_sync slugs, growth events, dropped counts, and latestUsername from all valid events.
    const batchSlugSet = new Set<string>();
    const growthEventsToInsert: Array<{
      event_slug: string;
      category: string;
      event_type: string;
      metaJson: string;
    }> = [];

    for (const ev of validEvents) {
      if (ev.username) latestUsername = ev.username;

      if (ev.event_type === 'profile_sync') {
        processed += 1;
        continue;
      }

      const growthClass = classifyGrowthEvent(ev.event_type, ev.fact_slug);
      if (growthClass) {
        if (growthClass.kind === 'challenge' && !validChallengeCodes.has(growthClass.code)) {
          dropped += 1;
          continue;
        }
        growthEventsToInsert.push({
          event_slug: growthClass.slug,
          category: ev.category,
          event_type: ev.event_type,
          metaJson: ev.metaJson,
        });
        continue;
      }

      if (GROWTH_LIFECYCLE_EVENT_TYPES.has(ev.event_type) || !ev.fact_slug) {
        dropped += 1;
        continue;
      }

      if (!knownSlugs.has(ev.fact_slug)) {
        dropped += 1;
        continue;
      }

      batchSlugSet.add(ev.fact_slug);
    }

    if (growthEventsToInsert.length > 0) {
      await pool.query(
        `INSERT INTO growth_events (
           device_id, user_id, event_slug, category, event_type, meta,
           acquisition_source, acquisition_medium, acquisition_campaign
         )
         SELECT $1, $2, u.event_slug, u.category, u.event_type, u.meta::jsonb, $3, $4, $5
         FROM UNNEST($6::text[], $7::text[], $8::text[], $9::text[])
           AS u(event_slug, category, event_type, meta)`,
        [
          targetDeviceId,
          resolvedUserId,
          effectiveSource,
          effectiveMedium,
          effectiveCampaign,
          growthEventsToInsert.map((e) => e.event_slug),
          growthEventsToInsert.map((e) => e.category),
          growthEventsToInsert.map((e) => e.event_type),
          growthEventsToInsert.map((e) => e.metaJson),
        ]
      );
      processed += growthEventsToInsert.length;
    }

    const batchSlugs = Array.from(batchSlugSet);
    if (batchSlugs.length > 0) {
      // 1. Single pre-fetch query on fact_events using idx_fact_events_device_slug_type.
      const existingEventsRes = await pool.query<{
        fact_slug: string;
        event_type: string;
        has_qualifying_quiz: boolean;
      }>(
        `SELECT
           fact_slug,
           event_type,
           BOOL_OR(
             event_type = 'quiz_answer'
             AND (meta->>'correct') = 'true'
             AND (meta->>'award_xp') = 'true'
           ) AS has_qualifying_quiz
         FROM fact_events
         WHERE device_id = $1
           AND fact_slug = ANY($2::text[])
         GROUP BY fact_slug, event_type`,
        [targetDeviceId, batchSlugs]
      );

      const existingEventKeys = new Set<string>();
      const existingLikedSlugs = new Set<string>();
      const existingViewedSlugs = new Set<string>();
      const existingQuizXpSlugs = new Set<string>();

      for (const row of existingEventsRes.rows) {
        existingEventKeys.add(`${row.fact_slug}\0${row.event_type}`);
        if (row.event_type === 'like') {
          existingLikedSlugs.add(row.fact_slug);
        }
        if (row.event_type === 'view' || row.event_type === 'card_dwell') {
          existingViewedSlugs.add(row.fact_slug);
        }
        if (row.event_type === 'quiz_answer' && row.has_qualifying_quiz === true) {
          existingQuizXpSlugs.add(row.fact_slug);
        }
      }

      // 2. Walk validEvents in arrival order in memory to classify inserts, XP eligibility, and like transitions.
      const seenConditionalKeys = new Set<string>(existingEventKeys);
      const seenViewedSlugs = new Set<string>(existingViewedSlugs);
      const seenQualifyingQuizSlugs = new Set<string>(existingQuizXpSlugs);

      const unconditionalEvents: Array<{
        fact_slug: string;
        category: string;
        event_type: string;
        metaJson: string;
      }> = [];
      const conditionalEvents: Array<{
        fact_slug: string;
        category: string;
        event_type: string;
        metaJson: string;
        potentialXp: number;
      }> = [];
      const likeStateBySlug = new Map<
        string,
        {
          hasLikeInBatch: boolean;
          finalState: 'liked' | 'unliked';
          hadPriorLikeEvent: boolean;
        }
      >();

      for (const ev of validEvents) {
        if (ev.event_type === 'profile_sync' || !ev.fact_slug) continue;
        if (classifyGrowthEvent(ev.event_type, ev.fact_slug)) continue;
        if (GROWTH_LIFECYCLE_EVENT_TYPES.has(ev.event_type)) continue;
        if (!knownSlugs.has(ev.fact_slug)) continue;

        if (XP_ONCE_EVENT_TYPES.has(ev.event_type) && ev.event_type !== 'quiz_answer') {
          if (ev.event_type === 'save') {
            addedSaves.push(ev.fact_slug);
          } else if (ev.event_type === 'view' || ev.event_type === 'card_dwell') {
            viewedSlugs.push(ev.fact_slug);
          }

          const key = `${ev.fact_slug}\0${ev.event_type}`;
          if (!seenConditionalKeys.has(key)) {
            seenConditionalKeys.add(key);

            let potentialXp = 0;
            if (ev.event_type === 'save') {
              potentialXp = EVENT_XP_WEIGHTS.save;
            } else if (ev.event_type === 'view' || ev.event_type === 'card_dwell') {
              if (!seenViewedSlugs.has(ev.fact_slug)) {
                seenViewedSlugs.add(ev.fact_slug);
                potentialXp = EVENT_XP_WEIGHTS.view;
              }
            } else if (ev.event_type === 'quick_guess' || ev.event_type === 'guess') {
              const rawAward = Number(ev.rawMeta?.xp_awarded);
              potentialXp =
                Number.isFinite(rawAward) && rawAward >= 0
                  ? Math.min(20, Math.floor(rawAward))
                  : EVENT_XP_WEIGHTS.quick_guess;
            } else {
              potentialXp = EVENT_XP_WEIGHTS[ev.event_type] ?? 0;
            }

            conditionalEvents.push({
              fact_slug: ev.fact_slug,
              category: ev.category,
              event_type: ev.event_type,
              metaJson: ev.metaJson,
              potentialXp,
            });
          }
        } else {
          unconditionalEvents.push({
            fact_slug: ev.fact_slug,
            category: ev.category,
            event_type: ev.event_type,
            metaJson: ev.metaJson,
          });

          if (ev.event_type === 'like') {
            addedLikes.push(ev.fact_slug);
            const prev = likeStateBySlug.get(ev.fact_slug);
            if (prev) {
              prev.hasLikeInBatch = true;
              prev.finalState = 'liked';
            } else {
              likeStateBySlug.set(ev.fact_slug, {
                hasLikeInBatch: true,
                finalState: 'liked',
                hadPriorLikeEvent: existingLikedSlugs.has(ev.fact_slug),
              });
            }
          } else if (ev.event_type === 'unlike') {
            removedLikes.push(ev.fact_slug);
            const prev = likeStateBySlug.get(ev.fact_slug);
            if (prev) {
              prev.finalState = 'unliked';
            } else {
              likeStateBySlug.set(ev.fact_slug, {
                hasLikeInBatch: false,
                finalState: 'unliked',
                hadPriorLikeEvent: existingLikedSlugs.has(ev.fact_slug),
              });
            }
          } else if (ev.event_type === 'unsave') {
            removedSaves.push(ev.fact_slug);
          } else if (ev.event_type === 'quiz_answer') {
            const shouldAward = ev.rawMeta?.correct === true && ev.rawMeta?.award_xp === true;
            if (shouldAward && !seenQualifyingQuizSlugs.has(ev.fact_slug)) {
              seenQualifyingQuizSlugs.add(ev.fact_slug);
              computedXpDelta += EVENT_XP_WEIGHTS.quiz_answer;
            }
          }
        }
      }

      // 3. Bulk insert unconditional fact_events rows.
      if (unconditionalEvents.length > 0) {
        await pool.query(
          `INSERT INTO fact_events (device_id, user_id, fact_slug, category, event_type, meta)
           SELECT $1, $2, u.fact_slug, u.category, u.event_type, u.meta::jsonb
           FROM UNNEST($3::text[], $4::text[], $5::text[], $6::text[])
             AS u(fact_slug, category, event_type, meta)`,
          [
            targetDeviceId,
            resolvedUserId,
            unconditionalEvents.map((e) => e.fact_slug),
            unconditionalEvents.map((e) => e.category),
            unconditionalEvents.map((e) => e.event_type),
            unconditionalEvents.map((e) => e.metaJson),
          ]
        );
        processed += unconditionalEvents.length;
      }

      // 4. Bulk conditional insert for XP_ONCE_EVENT_TYPES (excluding quiz_answer) and reconcile XP/processed.
      if (conditionalEvents.length > 0) {
        const insertedConditional = await pool.query<{ fact_slug: string; event_type: string }>(
          `INSERT INTO fact_events (device_id, user_id, fact_slug, category, event_type, meta)
           SELECT $1, $2, u.fact_slug, u.category, u.event_type, u.meta::jsonb
           FROM UNNEST($3::text[], $4::text[], $5::text[], $6::text[])
             AS u(fact_slug, category, event_type, meta)
           WHERE NOT EXISTS (
             SELECT 1 FROM fact_events fe
             WHERE fe.device_id = $1
               AND fe.fact_slug = u.fact_slug
               AND fe.event_type = u.event_type
           )
           ON CONFLICT DO NOTHING
           RETURNING fact_slug, event_type`,
          [
            targetDeviceId,
            resolvedUserId,
            conditionalEvents.map((e) => e.fact_slug),
            conditionalEvents.map((e) => e.category),
            conditionalEvents.map((e) => e.event_type),
            conditionalEvents.map((e) => e.metaJson),
          ]
        );

        const potentialXpByKey = new Map<string, number>();
        for (const item of conditionalEvents) {
          potentialXpByKey.set(`${item.fact_slug}\0${item.event_type}`, item.potentialXp);
        }
        for (const row of insertedConditional.rows) {
          const key = `${row.fact_slug}\0${row.event_type}`;
          if (potentialXpByKey.has(key)) {
            processed += 1;
            computedXpDelta += potentialXpByKey.get(key) ?? 0;
          }
        }
      }

      // 5. Bulk fact_likes mutations based on final desired state per slug.
      const slugsToLike: string[] = [];
      const slugsToUnlike: string[] = [];
      for (const [slug, state] of likeStateBySlug.entries()) {
        if (state.finalState === 'liked') {
          slugsToLike.push(slug);
        } else {
          slugsToUnlike.push(slug);
        }
      }

      const likeDeltaSlugs: string[] = [];
      const likeDeltas: number[] = [];

      if (slugsToLike.length > 0) {
        const insertedLikes = await pool.query<{ fact_slug: string }>(
          `INSERT INTO fact_likes (fact_slug, device_id)
           SELECT u.fact_slug, $2
           FROM UNNEST($1::text[]) AS u(fact_slug)
           ON CONFLICT (fact_slug, device_id) DO NOTHING
           RETURNING fact_slug`,
          [slugsToLike, targetDeviceId]
        );
        for (const row of insertedLikes.rows) {
          likeDeltaSlugs.push(row.fact_slug);
          likeDeltas.push(1);
          const state = likeStateBySlug.get(row.fact_slug);
          if (state && !state.hadPriorLikeEvent) {
            computedXpDelta += EVENT_XP_WEIGHTS.like;
          }
        }
      }

      if (slugsToUnlike.length > 0) {
        const deletedLikes = await pool.query<{ fact_slug: string }>(
          `DELETE FROM fact_likes
           WHERE device_id = $1 AND fact_slug = ANY($2::text[])
           RETURNING fact_slug`,
          [targetDeviceId, slugsToUnlike]
        );
        const deletedSlugSet = new Set(deletedLikes.rows.map((r) => r.fact_slug));
        for (const slug of deletedSlugSet) {
          likeDeltaSlugs.push(slug);
          likeDeltas.push(-1);
        }
        // If a slug had [like, unlike] in the same batch and was NOT previously in fact_likes
        // (so DELETE returned no row), the earlier like in the batch would have inserted and awarded XP.
        for (const slug of slugsToUnlike) {
          const state = likeStateBySlug.get(slug);
          if (
            state &&
            state.hasLikeInBatch &&
            !state.hadPriorLikeEvent &&
            !deletedSlugSet.has(slug)
          ) {
            computedXpDelta += EVENT_XP_WEIGHTS.like;
          }
        }
      }

      // 6. Single set-based UPDATE facts for net likes_count changes.
      if (likeDeltaSlugs.length > 0) {
        const updatedFacts = await pool.query<{
          input_slug: string;
          slug: string;
          likes_count: number;
        }>(
          `UPDATE facts AS f
           SET likes_count = GREATEST(COALESCE(f.likes_count, 0) + v.delta, 0)
           FROM UNNEST($1::text[], $2::int[]) AS v(input_slug, delta)
           WHERE f.slug = v.input_slug OR f.sketch_type = v.input_slug
           RETURNING v.input_slug, f.slug, f.likes_count`,
          [likeDeltaSlugs, likeDeltas]
        );
        for (const row of updatedFacts.rows) {
          const count = Number(row.likes_count ?? 0);
          if (row.input_slug) likesMap[row.input_slug] = count;
          if (row.slug) likesMap[row.slug] = count;
        }
      }
    }

    const boundedXpDelta = Math.min(
      MAX_XP_PER_BATCH,
      consumeXpBudget(targetDeviceId, computedXpDelta)
    );
    const hasStateMutations =
      boundedXpDelta > 0 ||
      Boolean(latestUsername) ||
      addedLikes.length > 0 ||
      removedLikes.length > 0 ||
      addedSaves.length > 0 ||
      removedSaves.length > 0 ||
      viewedSlugs.length > 0 ||
      processed > 0 ||
      Boolean(attrFields.firstTouchAttribution);

    if (hasStateMutations) {
      const nextSeenIds = Array.from(
        new Set([...(existing.profile?.seenIds ?? []), ...viewedSlugs])
      ).slice(-2500);
      const removedLikeSet = new Set(removedLikes);
      const nextLikedIds = Array.from(
        new Set([
          ...(existing.profile?.likedIds ?? []).filter((id) => !removedLikeSet.has(id)),
          ...addedLikes,
        ])
      ).slice(-500);
      const removedSaveSet = new Set(removedSaves);
      const nextFavoriteIds = Array.from(
        new Set([
          ...(existing.profile?.favoriteIds ?? []).filter((id) => !removedSaveSet.has(id)),
          ...addedSaves,
        ])
      ).slice(-500);

      await pool.query(
        `INSERT INTO profiles (
           device_id, user_id, username, xp, weekly_xp, streak,
           last_visit_date, last_active_date, seen_ids, favorite_ids, liked_ids,
           acquisition_source, acquisition_medium, acquisition_campaign, acquisition_ref,
           landing_path, referrer_host, first_touch_attribution,
           updated_at
         )
         VALUES (
           $1,
           $2,
           COALESCE($3, 'Merak Kâşifi'),
           $4,
           $4,
           CASE WHEN $4 > 0 THEN 1 ELSE 0 END,
           TO_CHAR(CURRENT_DATE, 'YYYY-MM-DD'),
           CASE WHEN $4 > 0 THEN CURRENT_DATE ELSE NULL END,
           $5::jsonb,
           $6::jsonb,
           $7::jsonb,
           $8,
           $9,
           $10,
           $11,
           $12,
           $13,
           $14::jsonb,
           NOW()
         )
         ON CONFLICT (device_id) DO UPDATE SET
           user_id = COALESCE(profiles.user_id, EXCLUDED.user_id),
           username = COALESCE($3, NULLIF(TRIM(profiles.username), ''), 'Merak Kâşifi'),
           xp = COALESCE(profiles.xp, 0) + $4,
           weekly_xp = COALESCE(profiles.weekly_xp, 0) + $4,
           streak = CASE
             WHEN $4 <= 0 THEN COALESCE(profiles.streak, 0)
             WHEN profiles.last_active_date = CURRENT_DATE THEN GREATEST(COALESCE(profiles.streak, 0), 1)
             WHEN profiles.last_active_date = (CURRENT_DATE - 1) THEN COALESCE(profiles.streak, 0) + 1
             ELSE 1
           END,
           last_visit_date = TO_CHAR(CURRENT_DATE, 'YYYY-MM-DD'),
           last_active_date = CASE
             WHEN $4 > 0 THEN CURRENT_DATE
             ELSE profiles.last_active_date
           END,
           seen_ids = $5::jsonb,
           favorite_ids = $6::jsonb,
           liked_ids = $7::jsonb,
           acquisition_source = COALESCE(profiles.acquisition_source, EXCLUDED.acquisition_source),
           acquisition_medium = COALESCE(profiles.acquisition_medium, EXCLUDED.acquisition_medium),
           acquisition_campaign = COALESCE(profiles.acquisition_campaign, EXCLUDED.acquisition_campaign),
           acquisition_ref = COALESCE(profiles.acquisition_ref, EXCLUDED.acquisition_ref),
           landing_path = COALESCE(profiles.landing_path, EXCLUDED.landing_path),
           referrer_host = COALESCE(profiles.referrer_host, EXCLUDED.referrer_host),
           first_touch_attribution = COALESCE(profiles.first_touch_attribution, EXCLUDED.first_touch_attribution),
           updated_at = NOW()`,
        [
          targetDeviceId,
          resolvedUserId,
          latestUsername || null,
          boundedXpDelta,
          JSON.stringify(nextSeenIds),
          JSON.stringify(nextFavoriteIds),
          JSON.stringify(nextLikedIds),
          attrFields.acquisitionSource,
          attrFields.acquisitionMedium,
          attrFields.acquisitionCampaign,
          attrFields.acquisitionRef,
          attrFields.landingPath,
          attrFields.referrerHost,
          attrFields.firstTouchAttribution
            ? JSON.stringify(attrFields.firstTouchAttribution)
            : null,
        ]
      );
    }

    if (
      sessionUser &&
      (boundedXpDelta > 0 ||
        addedLikes.length > 0 ||
        removedLikes.length > 0 ||
        addedSaves.length > 0 ||
        removedSaves.length > 0 ||
        viewedSlugs.length > 0 ||
        Boolean(latestUsername))
    ) {
      await syncAuthenticatedUserFromEvents({
        userId: sessionUser.id,
        deviceId: targetDeviceId,
        xpDelta: boundedXpDelta,
        username: latestUsername,
        addedLikes,
        removedLikes,
        addedFavorites: addedSaves,
        removedFavorites: removedSaves,
        addedSeenIds: viewedSlugs,
        existingUser: sessionUser,
        skipProfileLinkUpdate: true,
      }).catch((err) => {
        console.warn('[POST /api/events] User session sync skipped:', err);
      });
    }

    const response = NextResponse.json(
      {
        ok: true,
        processed,
        dropped,
        likesMap,
        xpAwarded: boundedXpDelta,
      },
      { headers: NO_STORE_HEADERS }
    );
    if (shouldBindCookie) {
      setSignedDeviceCookie(response, targetDeviceId, request);
    }
    return response;
  } catch (err) {
    console.error('[POST /api/events] Error recording events:', err);
    return NextResponse.json(
      { ok: false, error: 'Database event write failed.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
