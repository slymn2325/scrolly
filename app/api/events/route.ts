import { NextResponse } from 'next/server';
import { getVocabularyFacts } from '@/data/vocabularyFacts';
import { getSessionUserFromRequest } from '@/lib/auth';
import { loadSeedFactsFromDisk } from '@/lib/db';
import { getProfileByDeviceId, isValidDeviceId } from '@/lib/dbActions';
import { sanitizeDisplayText } from '@/lib/originPolicy';
import { checkRateLimit, consumeXpBudget, extractClientIp } from '@/lib/rateLimit';
import { getProgressRepository } from '@/lib/repositories/factory';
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

const ALLOWED_EVENT_TYPES = new Set(Object.keys(EVENT_XP_WEIGHTS));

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

  const bodyDeviceId = isValidDeviceId(body.device_id)
    ? body.device_id.trim().slice(0, 128)
    : '';
  const firstItemDeviceId =
    rawList
      .map((item) => (typeof item.device_id === 'string' ? item.device_id.trim().slice(0, 128) : ''))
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

  const topLevelUsername =
    typeof body.username === 'string'
      ? sanitizeDisplayText(body.username, 28) || undefined
      : undefined;

  const validEvents = rawList
    .filter((item) => {
      if (typeof item.device_id === 'string' && item.device_id.trim().length > 0) {
        return item.device_id.trim().slice(0, 128) === targetDeviceId;
      }
      return true;
    })
    .map((item) => ({
      fact_slug: String(item.fact_slug || '').trim().slice(0, 200),
      category: String(item.category || 'general').trim().slice(0, 64),
      event_type: String(item.event_type || '').trim(),
      rawMeta:
        item.meta && typeof item.meta === 'object' && !Array.isArray(item.meta)
          ? (item.meta as Record<string, unknown>)
          : undefined,
      metaJson: sanitizeEventMeta(item.meta),
      username:
        typeof item.username === 'string'
          ? sanitizeDisplayText(item.username, 28) || undefined
          : topLevelUsername,
    }))
    .filter((ev) => ALLOWED_EVENT_TYPES.has(ev.event_type));

  const resolvedUserId = sessionUser?.id ?? existing.profile?.userId ?? null;
  const knownSlugs = new Set<string>(getStaticKnownSlugs());

  try {
    const progressRepo = getProgressRepository();
    const result = await progressRepo.applyEventsBatch({
      deviceId: targetDeviceId,
      userId: resolvedUserId,
      existingProfile: existing.profile,
      skipDeviceLinkLookup: true,
      events: validEvents,
      knownSlugs,
      xpWeights: EVENT_XP_WEIGHTS,
      xpOnceTypes: XP_ONCE_EVENT_TYPES,
      maxXpPerBatch: MAX_XP_PER_BATCH,
      consumeXpBudgetFn: (actorKey, requestedXp) => consumeXpBudget(actorKey, requestedXp),
    });

    const response = NextResponse.json(
      {
        ok: true,
        processed: result.inserted,
        likesMap: result.likesMap ?? {},
        xpAwarded: result.xpAwarded,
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
