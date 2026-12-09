import { NextResponse } from 'next/server';
import { resolveStudioOrSecretAuth } from '@/lib/aiCardGenerator';
import { getContentRepository } from '@/lib/repositories/factory';
import {
  matchMedia3Layer,
  type MediaMatchInput,
  type MediaProviderName,
} from '@/lib/mediaMatcher';
import { ALLOWED_MEDIA_HOSTS } from '@/lib/mediaProxyPolicy';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import { readJsonBodyWithLimit } from '@/lib/requestSecurity';
import type { MediaAlternative } from '@/types/fact';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

const VALID_PROVIDERS = new Set<MediaProviderName>(['giphy', 'pexels', 'pixabay', 'nasa']);

function parsePreferredProvider(raw: unknown): MediaProviderName | undefined {
  if (typeof raw !== 'string') return undefined;
  const clean = raw.trim().toLowerCase() as MediaProviderName;
  return VALID_PROVIDERS.has(clean) ? clean : undefined;
}

function isSafeHttpsMediaUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const clean = raw.trim();
  if (!clean.startsWith('https://') || /[\s"'<>]/.test(clean)) return false;
  try {
    const parsed = new URL(clean);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isAllowedHostOrStoredAlternative(
  urlStr: string,
  storedAlternatives: MediaAlternative[],
  includeStoredPosterUrls = false
): boolean {
  if (
    storedAlternatives.some(
      (alt) => alt.url === urlStr || (includeStoredPosterUrls && alt.posterUrl === urlStr)
    )
  ) {
    return true;
  }
  try {
    const parsed = new URL(urlStr);
    if (
      parsed.protocol !== 'https:' ||
      parsed.username !== '' ||
      parsed.password !== '' ||
      parsed.port !== ''
    ) {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_MEDIA_HOSTS.has(host);
  } catch {
    return false;
  }
}

function validateCandidatePosterUrl(
  rawPosterUrl: unknown,
  storedAlternatives: MediaAlternative[]
): { ok: true; posterUrl: string | undefined } | { ok: false } {
  if (rawPosterUrl === undefined || rawPosterUrl === null || typeof rawPosterUrl !== 'string') {
    return { ok: true, posterUrl: undefined };
  }
  const clean = rawPosterUrl.trim();
  if (!clean) {
    return { ok: true, posterUrl: undefined };
  }
  if (!isSafeHttpsMediaUrl(clean) || !isAllowedHostOrStoredAlternative(clean, storedAlternatives, true)) {
    return { ok: false };
  }
  return { ok: true, posterUrl: clean };
}

function normalizeStoredAlternatives(raw: unknown): MediaAlternative[] {
  let candidate = raw;
  if (typeof raw === 'string') {
    try {
      candidate = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(candidate)) return [];
  const out: MediaAlternative[] = [];
  for (const item of candidate) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<MediaAlternative>;
    if (!isSafeHttpsMediaUrl(obj.url)) continue;
    out.push({
      url: obj.url.trim(),
      ...(obj.provider ? { provider: String(obj.provider) } : {}),
      ...(obj.type ? { type: String(obj.type) } : {}),
      ...(isSafeHttpsMediaUrl(obj.posterUrl) ? { posterUrl: obj.posterUrl.trim() } : {}),
      ...(typeof obj.width === 'number' ? { width: obj.width } : {}),
      ...(typeof obj.height === 'number' ? { height: obj.height } : {}),
      ...(obj.aspectRatio ? { aspectRatio: String(obj.aspectRatio) } : {}),
      ...(obj.credit ? { credit: String(obj.credit) } : {}),
    });
  }
  return out;
}

function buildMatchInputFromParams(input: Record<string, unknown>): MediaMatchInput | null {
  const query = typeof input.query === 'string' ? input.query.trim() : '';
  const emotionQuery = typeof input.emotionQuery === 'string' ? input.emotionQuery.trim() : '';
  const actionQuery = typeof input.actionQuery === 'string' ? input.actionQuery.trim() : '';
  const cinematicQuery =
    typeof input.cinematicQuery === 'string' ? input.cinematicQuery.trim() : '';
  const topic = typeof input.topic === 'string' ? input.topic.trim() : '';
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const summary = typeof input.summary === 'string' ? input.summary.trim() : '';
  const word = typeof input.word === 'string' ? input.word.trim() : '';
  const category = typeof input.category === 'string' ? input.category.trim() : undefined;

  if (!query && !emotionQuery && !actionQuery && !cinematicQuery && !topic && !title && !word) {
    return null;
  }

  const excludeUrls = Array.isArray(input.excludeUrls)
    ? input.excludeUrls.filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
    : undefined;

  const rawMaxAlts = Number(input.maxAlternatives ?? input.limit ?? 3);
  const maxAlternatives = Number.isFinite(rawMaxAlts)
    ? Math.max(1, Math.min(6, Math.floor(rawMaxAlts)))
    : 3;

  return {
    query: query || undefined,
    emotionQuery: emotionQuery || undefined,
    actionQuery: actionQuery || undefined,
    cinematicQuery: cinematicQuery || undefined,
    topic: topic || undefined,
    title: title || undefined,
    summary: summary || undefined,
    word: word || undefined,
    category,
    excludeUrls,
    preferredProvider: parsePreferredProvider(input.preferredProvider),
    strategy: input.strategy === 'parallel' || input.parallel === true ? 'parallel' : 'prioritized',
    maxAlternatives,
  };
}

export async function GET(request: Request) {
  const ip = extractClientIp(request);
  const rl = checkRateLimit(`media_match_get:${ip}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  const url = new URL(request.url);
  const sp = url.searchParams;
  const excludeParam = sp.get('excludeUrls');
  const matchInput = buildMatchInputFromParams({
    query: sp.get('query'),
    emotionQuery: sp.get('emotionQuery'),
    actionQuery: sp.get('actionQuery'),
    cinematicQuery: sp.get('cinematicQuery'),
    topic: sp.get('topic'),
    title: sp.get('title'),
    summary: sp.get('summary'),
    word: sp.get('word'),
    category: sp.get('category'),
    preferredProvider: sp.get('preferredProvider'),
    strategy: sp.get('strategy'),
    limit: sp.get('limit'),
    excludeUrls: excludeParam ? excludeParam.split(',').map((s) => s.trim()) : undefined,
  });

  if (!matchInput) {
    return NextResponse.json(
      { ok: false, error: 'missing_query' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const result = await matchMedia3Layer(matchInput);
    const candidates = [result.primary, ...result.alternatives].filter(
      (c): c is NonNullable<typeof c> => Boolean(c)
    );
    return NextResponse.json(
      {
        ok: true,
        primary: result.primary,
        alternatives: result.alternatives,
        candidates,
        queries: result.queries,
        providerDiagnostics: result.providerDiagnostics,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[GET /api/media/match] Error:', err);
    return NextResponse.json(
      { ok: false, error: 'media_match_failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

async function handleMediaSwap(request: Request, body: Record<string, unknown>) {
  const auth = await resolveStudioOrSecretAuth(request);
  if (!auth.ok) return auth.response;

  const ip = extractClientIp(request);
  const actorKey = auth.mode === 'secret' ? 'secret' : auth.user.id;
  const rl = checkRateLimit(`media_swap:${actorKey}:${ip}`, 40, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  const candidateObj =
    body.candidate && typeof body.candidate === 'object' && !Array.isArray(body.candidate)
      ? (body.candidate as Partial<MediaAlternative>)
      : null;
  const selectedUrlRaw =
    typeof body.selectedUrl === 'string'
      ? body.selectedUrl.trim()
      : typeof candidateObj?.url === 'string'
        ? candidateObj.url.trim()
        : '';
  const altIdx =
    typeof body.alternativeIndex === 'number' && Number.isInteger(body.alternativeIndex)
      ? body.alternativeIndex
      : null;

  const storyId = typeof body.storyId === 'string' ? body.storyId.trim() : '';
  const slug = typeof body.slug === 'string' ? body.slug.trim() : '';
  const vocabId = typeof body.vocabId === 'string' ? body.vocabId.trim() : '';
  const cardId = typeof body.cardId === 'string' ? body.cardId.trim() : '';
  const word = typeof body.word === 'string' ? body.word.trim() : '';
  const targetTypeRaw = typeof body.targetType === 'string' ? body.targetType.trim().toLowerCase() : '';
  const targetType: 'fact' | 'vocab' | 'story' =
    targetTypeRaw === 'story' || storyId
      ? 'story'
      : targetTypeRaw === 'vocab' || targetTypeRaw === 'vocabulary' || vocabId || word
        ? 'vocab'
        : 'fact';

  const contentRepo = getContentRepository();
  const hasGlobalTargetId = Boolean(slug || cardId || vocabId || word);
  if ((targetType === 'fact' || targetType === 'vocab') && hasGlobalTargetId && auth.mode !== 'secret') {
    return NextResponse.json(
      { ok: false, error: 'forbidden' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  // Client-only preview swap when no persisted target ID is supplied or DB is unconfigured
  if ((!slug && !cardId && !vocabId && !word && !storyId) || !contentRepo.isPersistent()) {
    if (!isSafeHttpsMediaUrl(selectedUrlRaw) || !isAllowedHostOrStoredAlternative(selectedUrlRaw, [])) {
      return NextResponse.json(
        { ok: false, error: 'invalid_selected_media' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const posterValidation = validateCandidatePosterUrl(candidateObj?.posterUrl, []);
    if (!posterValidation.ok) {
      return NextResponse.json(
        { ok: false, error: 'forbidden_media_host' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      {
        ok: true,
        swapped: true,
        persisted: false,
        active: {
          url: selectedUrlRaw,
          posterUrl: posterValidation.posterUrl,
          provider: candidateObj?.provider || undefined,
          type: candidateObj?.type || (/\.mp4(\?|$)/i.test(selectedUrlRaw) ? 'video' : 'gif'),
          credit: candidateObj?.credit || undefined,
        },
      },
      { headers: NO_STORE_HEADERS }
    );
  }

  const pool = {
    query: <T = Record<string, unknown>>(sql: string, params?: unknown[]) =>
      contentRepo.queryRaw<T>(sql, params),
  };

  if (targetType === 'story') {
    if (!storyId) {
      return NextResponse.json(
        { ok: false, error: 'missing_story_id' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (!isSafeHttpsMediaUrl(selectedUrlRaw) || !isAllowedHostOrStoredAlternative(selectedUrlRaw, [])) {
      return NextResponse.json(
        { ok: false, error: 'invalid_selected_media' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const storyPosterValidation = validateCandidatePosterUrl(candidateObj?.posterUrl, []);
    if (!storyPosterValidation.ok) {
      return NextResponse.json(
        { ok: false, error: 'forbidden_media_host' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const storyRes = await pool.query<{ owner_user_id: string | null; cards: unknown }>(
      `SELECT owner_user_id, cards FROM stories WHERE id = $1 LIMIT 1`,
      [storyId]
    );
    const storyRow = storyRes.rows[0];
    if (!storyRow) {
      return NextResponse.json(
        { ok: false, error: 'story_not_found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
    if (auth.mode === 'session' && storyRow.owner_user_id !== auth.user.id) {
      return NextResponse.json(
        { ok: false, error: 'forbidden' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const cards = Array.isArray(storyRow.cards)
      ? [...(storyRow.cards as Array<Record<string, unknown>>)]
      : [];
    const slideId = typeof body.slideId === 'string' ? body.slideId.trim() : '';
    const slideIndexRaw = Number(body.slideIndex);
    const idx = slideId
      ? cards.findIndex((c) => String(c?.id || '') === slideId)
      : Number.isInteger(slideIndexRaw) && slideIndexRaw >= 0 && slideIndexRaw < cards.length
        ? slideIndexRaw
        : -1;

    if (idx < 0 || !cards[idx]) {
      return NextResponse.json(
        { ok: false, error: 'slide_not_found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    cards[idx] = { ...cards[idx], mediaUrl: selectedUrlRaw };
    await pool.query(
      `UPDATE stories SET cards = $2::jsonb, updated_at = NOW() WHERE id = $1`,
      [storyId, JSON.stringify(cards)]
    );

    return NextResponse.json(
      {
        ok: true,
        swapped: true,
        persisted: true,
        targetType: 'story',
        storyId,
        slideIndex: idx,
        active: { url: selectedUrlRaw },
      },
      { headers: NO_STORE_HEADERS }
    );
  }

  if (targetType === 'vocab') {
    if (auth.mode !== 'secret') {
      return NextResponse.json(
        { ok: false, error: 'forbidden' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }
    const lookupKey = vocabId || cardId || word;
    if (!lookupKey) {
      return NextResponse.json(
        { ok: false, error: 'missing_vocab_identifier' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const vocabRes = await pool.query<{
      id: string;
      gif_url: string | null;
      media_mp4_url: string | null;
      poster_url: string | null;
      media_poster_url: string | null;
      media_type: string | null;
      media_source: string | null;
      media_provider: string | null;
      media_credit: string | null;
      media_aspect_ratio: string | null;
      media_alternatives: unknown;
    }>(
      `SELECT id, gif_url, media_mp4_url, poster_url, media_poster_url,
              media_type, media_source, media_provider, media_credit,
              media_aspect_ratio, media_alternatives
       FROM vocabulary_cards
       WHERE id = $1 OR LOWER(word) = LOWER($1)
       LIMIT 1`,
      [lookupKey]
    );
    const row = vocabRes.rows[0];
    if (!row) {
      return NextResponse.json(
        { ok: false, error: 'vocab_not_found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const storedAlts = normalizeStoredAlternatives(row.media_alternatives);
    let chosen: MediaAlternative | null = null;
    if (altIdx !== null && altIdx >= 0 && altIdx < storedAlts.length) {
      chosen = storedAlts[altIdx];
    } else if (isSafeHttpsMediaUrl(selectedUrlRaw)) {
      if (!isAllowedHostOrStoredAlternative(selectedUrlRaw, storedAlts)) {
        return NextResponse.json(
          { ok: false, error: 'forbidden_media_host' },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
      const posterValidation = validateCandidatePosterUrl(candidateObj?.posterUrl, storedAlts);
      if (!posterValidation.ok) {
        return NextResponse.json(
          { ok: false, error: 'forbidden_media_host' },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
      const existingAlt = storedAlts.find((a) => a.url === selectedUrlRaw);
      chosen = existingAlt ?? {
        url: selectedUrlRaw,
        ...(candidateObj?.provider ? { provider: String(candidateObj.provider) } : {}),
        ...(candidateObj?.type
          ? { type: String(candidateObj.type) }
          : { type: /\.mp4(\?|$)/i.test(selectedUrlRaw) ? 'video' : 'gif' }),
        ...(posterValidation.posterUrl ? { posterUrl: posterValidation.posterUrl } : {}),
        ...(candidateObj?.aspectRatio ? { aspectRatio: String(candidateObj.aspectRatio) } : {}),
        ...(candidateObj?.credit ? { credit: String(candidateObj.credit) } : {}),
      };
    }

    if (!chosen) {
      return NextResponse.json(
        { ok: false, error: 'no_replacement_media_selected' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const nextAlts = storedAlts.filter((a) => a.url !== chosen!.url);
    const prevUrl = row.media_mp4_url || row.gif_url;
    if (isSafeHttpsMediaUrl(prevUrl) && prevUrl !== chosen.url) {
      nextAlts.unshift({
        url: prevUrl,
        ...(row.media_provider || row.media_source
          ? { provider: row.media_provider || row.media_source || undefined }
          : {}),
        ...(row.media_type ? { type: row.media_type } : {}),
        ...(isSafeHttpsMediaUrl(row.media_poster_url || row.poster_url)
          ? { posterUrl: (row.media_poster_url || row.poster_url)!.trim() }
          : {}),
        ...(row.media_aspect_ratio ? { aspectRatio: row.media_aspect_ratio } : {}),
        ...(row.media_credit ? { credit: row.media_credit } : {}),
      });
    }

    const mediaType = chosen.type || (/\.mp4(\?|$)/i.test(chosen.url) ? 'video' : 'gif');
    const mp4Url = mediaType === 'video' || /\.mp4(\?|$)/i.test(chosen.url) ? chosen.url : null;

    await pool.query(
      `UPDATE vocabulary_cards
       SET gif_url = $2,
           media_mp4_url = $3,
           poster_url = $4,
           media_poster_url = $4,
           media_type = $5,
           media_source = $6,
           media_provider = $6,
           media_credit = $7,
           media_aspect_ratio = $8,
           media_alternatives = $9::jsonb
       WHERE id = $1`,
      [
        row.id,
        chosen.url,
        mp4Url,
        chosen.posterUrl || null,
        mediaType,
        chosen.provider || null,
        chosen.credit || null,
        chosen.aspectRatio || null,
        JSON.stringify(nextAlts.slice(0, 6)),
      ]
    );

    return NextResponse.json(
      {
        ok: true,
        swapped: true,
        persisted: true,
        targetType: 'vocab',
        id: row.id,
        active: chosen,
        alternatives: nextAlts.slice(0, 6),
      },
      { headers: NO_STORE_HEADERS }
    );
  }

  // Fact card swap
  if (auth.mode !== 'secret') {
    return NextResponse.json(
      { ok: false, error: 'forbidden' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }
  const factSlug = slug || cardId;
  if (!factSlug) {
    return NextResponse.json(
      { ok: false, error: 'missing_fact_slug' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const factRes = await pool.query<{
    slug: string;
    gif_url: string | null;
    poster_url: string | null;
    media_type: string | null;
    media_source: string | null;
    media_credit: string | null;
    media_alternatives: unknown;
  }>(
    `SELECT slug, gif_url, poster_url, media_type, media_source, media_credit, media_alternatives
     FROM facts
     WHERE slug = $1
     LIMIT 1`,
    [factSlug]
  );
  const factRow = factRes.rows[0];
  if (!factRow) {
    return NextResponse.json(
      { ok: false, error: 'fact_not_found' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const storedAlts = normalizeStoredAlternatives(factRow.media_alternatives);
  let chosen: MediaAlternative | null = null;
  if (altIdx !== null && altIdx >= 0 && altIdx < storedAlts.length) {
    chosen = storedAlts[altIdx];
  } else if (isSafeHttpsMediaUrl(selectedUrlRaw)) {
    if (!isAllowedHostOrStoredAlternative(selectedUrlRaw, storedAlts)) {
      return NextResponse.json(
        { ok: false, error: 'forbidden_media_host' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }
    const posterValidation = validateCandidatePosterUrl(candidateObj?.posterUrl, storedAlts);
    if (!posterValidation.ok) {
      return NextResponse.json(
        { ok: false, error: 'forbidden_media_host' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }
    const existingAlt = storedAlts.find((a) => a.url === selectedUrlRaw);
    chosen = existingAlt ?? {
      url: selectedUrlRaw,
      ...(candidateObj?.provider ? { provider: String(candidateObj.provider) } : {}),
      ...(candidateObj?.type
        ? { type: String(candidateObj.type) }
        : { type: /\.mp4(\?|$)/i.test(selectedUrlRaw) ? 'video' : 'gif' }),
      ...(posterValidation.posterUrl ? { posterUrl: posterValidation.posterUrl } : {}),
      ...(candidateObj?.aspectRatio ? { aspectRatio: String(candidateObj.aspectRatio) } : {}),
      ...(candidateObj?.credit ? { credit: String(candidateObj.credit) } : {}),
    };
  }

  if (!chosen) {
    return NextResponse.json(
      { ok: false, error: 'no_replacement_media_selected' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const nextAlts = storedAlts.filter((a) => a.url !== chosen!.url);
  if (isSafeHttpsMediaUrl(factRow.gif_url) && factRow.gif_url !== chosen.url) {
    nextAlts.unshift({
      url: factRow.gif_url,
      ...(factRow.media_source ? { provider: factRow.media_source } : {}),
      ...(factRow.media_type ? { type: factRow.media_type } : {}),
      ...(isSafeHttpsMediaUrl(factRow.poster_url) ? { posterUrl: factRow.poster_url.trim() } : {}),
      ...(factRow.media_credit ? { credit: factRow.media_credit } : {}),
    });
  }

  const mediaType = chosen.type || (/\.mp4(\?|$)/i.test(chosen.url) ? 'video' : 'gif');

  await pool.query(
    `UPDATE facts
     SET gif_url = $2,
         poster_url = $3,
         media_type = $4,
         media_source = $5,
         media_credit = $6,
         media_alternatives = $7::jsonb
     WHERE slug = $1`,
    [
      factRow.slug,
      chosen.url,
      chosen.posterUrl || null,
      mediaType,
      chosen.provider || null,
      chosen.credit || null,
      JSON.stringify(nextAlts.slice(0, 6)),
    ]
  );

  return NextResponse.json(
    {
      ok: true,
      swapped: true,
      persisted: true,
      targetType: 'fact',
      slug: factRow.slug,
      active: chosen,
      alternatives: nextAlts.slice(0, 6),
    },
    { headers: NO_STORE_HEADERS }
  );
}

export async function POST(request: Request) {
  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 32 * 1024);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status, headers: NO_STORE_HEADERS }
    );
  }

  const body = parsed.data;
  const action = typeof body.action === 'string' ? body.action.trim().toLowerCase() : 'match';

  try {
    if (action === 'swap') {
      return await handleMediaSwap(request, body);
    }

    const ip = extractClientIp(request);
    const rl = checkRateLimit(`media_match_post:${ip}`, 60, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { ok: false, error: 'rate_limited' },
        { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
      );
    }

    const matchInput = buildMatchInputFromParams(body);
    if (!matchInput) {
      return NextResponse.json(
        { ok: false, error: 'missing_query' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const result = await matchMedia3Layer(matchInput);
    const candidates = [result.primary, ...result.alternatives].filter(
      (c): c is NonNullable<typeof c> => Boolean(c)
    );
    return NextResponse.json(
      {
        ok: true,
        primary: result.primary,
        alternatives: result.alternatives,
        candidates,
        queries: result.queries,
        providerDiagnostics: result.providerDiagnostics,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[POST /api/media/match] Error:', err);
    return NextResponse.json(
      { ok: false, error: 'media_match_failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
