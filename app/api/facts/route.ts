import { NextResponse } from 'next/server';
import {
  fetchPaginatedFactsWithSourceServer,
  fetchPaginatedVocabularyWithSourceServer,
  hasDatabaseUrl,
} from '@/lib/db';
import { projectFactForFeed } from '@/lib/factProjection';
import { triggerSchedulerTickNonBlocking } from '@/lib/herokuCardScheduler';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import type { CategoryId } from '@/types/fact';

// Dynamic route handler backed by paginated SQL loaders and CDN Cache-Control.
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

const CACHEABLE_FACTS_HEADERS = {
  'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300',
};

const DEFAULT_FACTS_LIMIT = 30;
const MAX_FACTS_LIMIT = 500;
const DEFAULT_VOCAB_LIMIT = 24;
const MAX_VOCAB_LIMIT = 100;

const VALID_CATEGORIES = new Set<CategoryId>([
  'space',
  'nature',
  'human_body',
  'history',
  'science',
  'records',
  'statistics',
  'psychology',
  'tech_ai',
  'economics',
  'art_design',
  'philosophy',
  'food_science',
  'geography',
  'mythology',
  'etymology',
  'everyday_physics',
]);

function normalizeCategoryParam(raw: string | null): CategoryId | null {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === 'weird_records' || cleaned === 'weird-records') return 'records';
  if (cleaned === 'human-body') return 'human_body';
  if (cleaned === 'tech-ai') return 'tech_ai';
  if (cleaned === 'art-design') return 'art_design';
  if (cleaned === 'food-science') return 'food_science';
  if (cleaned === 'everyday-physics') return 'everyday_physics';
  if (cleaned === 'istatistik') return 'statistics';
  if (VALID_CATEGORIES.has(cleaned as CategoryId)) {
    return cleaned as CategoryId;
  }
  return null;
}

function normalizeLangParam(raw: string | null): 'tr' | 'en' | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === 'tr' || cleaned === 'en') return cleaned;
  return undefined;
}

function parseIdsParam(raw: string | null): string[] {
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(',')
        .map((id) => id.trim())
        .filter((id) => id.length > 0)
    )
  ).slice(0, 50);
}

export async function GET(request: Request) {
  const ip = extractClientIp(request);
  const rl = checkRateLimit(`facts_get:${ip}`, 120, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const categoryParam = normalizeCategoryParam(searchParams.get('category'));
    const rawOffset = Number(searchParams.get('offset') ?? '0');
    const rawLimitParam = searchParams.get('limit');
    const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
    const parsedLimit = rawLimitParam !== null ? Number(rawLimitParam) : NaN;
    const limit =
      Number.isFinite(parsedLimit) && parsedLimit > 0
        ? Math.min(MAX_FACTS_LIMIT, Math.floor(parsedLimit))
        : DEFAULT_FACTS_LIMIT;

    const viewParam = searchParams.get('view')?.trim().toLowerCase();
    const isFeedView = viewParam === 'feed';
    const langParam = normalizeLangParam(searchParams.get('lang'));
    const requestedIds = parseIdsParam(searchParams.get('ids'));

    const includeVocabulary = searchParams.get('includeVocabulary') === '1';
    const rawVocabOffset = Number(searchParams.get('vocabOffset') ?? '0');
    const rawVocabLimitParam = searchParams.get('vocabLimit');
    const vocabOffset =
      Number.isFinite(rawVocabOffset) && rawVocabOffset >= 0 ? Math.floor(rawVocabOffset) : 0;
    const parsedVocabLimit = rawVocabLimitParam !== null ? Number(rawVocabLimitParam) : NaN;
    const vocabLimit =
      Number.isFinite(parsedVocabLimit) && parsedVocabLimit > 0
        ? Math.min(MAX_VOCAB_LIMIT, Math.floor(parsedVocabLimit))
        : DEFAULT_VOCAB_LIMIT;

    const factsPromise = fetchPaginatedFactsWithSourceServer({
      offset,
      limit,
      category: categoryParam,
      ...(requestedIds.length > 0 ? { ids: requestedIds } : {}),
    });

    const [factsRes, vocabRes] = includeVocabulary
      ? await Promise.all([
          factsPromise,
          fetchPaginatedVocabularyWithSourceServer({
            offset: vocabOffset,
            limit: vocabLimit,
          }),
        ])
      : [await factsPromise, undefined];

    if (hasDatabaseUrl()) {
      // Non-blocking throttled check for overdue 12h card runs & pending 90/hr GIF queue
      triggerSchedulerTickNonBlocking();
    }

    const factsPayload = isFeedView
      ? factsRes.facts.map((fact) => projectFactForFeed(fact, langParam))
      : factsRes.facts;

    return NextResponse.json(
      {
        source: factsRes.source,
        facts: factsPayload,
        ...(vocabRes !== undefined
          ? {
              vocabulary: vocabRes.vocabulary,
              vocabOffset: vocabRes.offset,
              vocabLimit: vocabRes.limit,
              vocabTotal: vocabRes.total,
              vocabHasMore: vocabRes.hasMore,
            }
          : {}),
        total: factsRes.total,
        offset: factsRes.offset,
        limit: factsRes.limit,
        hasMore: factsRes.hasMore,
      },
      { status: 200, headers: CACHEABLE_FACTS_HEADERS }
    );
  } catch (err) {
    console.error('[GET /api/facts] Error:', err);
    return NextResponse.json(
      { ok: false, error: 'facts_unavailable' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
