import { NextResponse } from 'next/server';
import { fetchFactsWithSourceServer, fetchVocabularyWithSourceServer, hasDatabaseUrl } from '@/lib/db';
import { triggerSchedulerTickNonBlocking } from '@/lib/herokuCardScheduler';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import {
  projectFactCardFull,
  projectFactCardSummary,
  type CategoryId,
  type FactCard,
  type FactProjectionLang,
} from '@/types/fact';
import { interleaveFactsByCategory } from '@/utils/factsData';

// Always read fresh Postgres rows so generated cards appear without a redeploy.
export const dynamic = 'force-dynamic';

const FACTS_CACHE_HEADERS = {
  'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=120',
};

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

const MAX_IDS_PER_REQUEST = 100;

function normalizeLangParam(raw: string | null): FactProjectionLang {
  if (!raw) return 'tr';
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === 'en') return 'en';
  if (cleaned === 'all') return 'all';
  return 'tr';
}

function normalizeFieldsParam(raw: string | null): 'summary' | 'full' {
  if (!raw) return 'summary';
  return raw.trim().toLowerCase() === 'full' ? 'full' : 'summary';
}

function parseIncludeVocabulary(raw: string | null): boolean {
  if (!raw) return false;
  const cleaned = raw.trim().toLowerCase();
  return cleaned === '1' || cleaned === 'true';
}

function parseIdsParam(raw: string | null): string[] | null {
  if (!raw) return null;
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    ids.push(trimmed);
    if (ids.length >= MAX_IDS_PER_REQUEST) break;
  }
  return ids.length > 0 ? ids : null;
}

function resolveFactsByRequestedIds(allFacts: FactCard[], requestedIds: string[]): FactCard[] {
  const byKey = new Map<string, FactCard>();
  for (const fact of allFacts) {
    byKey.set(fact.id, fact);
    if (fact.slug) byKey.set(fact.slug, fact);
    if (fact.en?.slug) byKey.set(fact.en.slug, fact);
    if (fact.tr?.slug) byKey.set(fact.tr.slug, fact);
  }
  const matched: FactCard[] = [];
  const seenIds = new Set<string>();
  for (const token of requestedIds) {
    const found = byKey.get(token);
    if (found && !seenIds.has(found.id)) {
      seenIds.add(found.id);
      matched.push(found);
    }
  }
  return matched;
}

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
    const requestedIds = parseIdsParam(searchParams.get('ids'));
    const fieldsParam = normalizeFieldsParam(searchParams.get('fields'));
    const langParam = normalizeLangParam(searchParams.get('lang'));
    const includeVocabulary = parseIncludeVocabulary(searchParams.get('includeVocabulary'));
    const rawOffset = Number(searchParams.get('offset') ?? '0');
    const rawLimitParam = searchParams.get('limit');
    const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
    const parsedLimit = rawLimitParam !== null ? Number(rawLimitParam) : NaN;
    const limit =
      Number.isFinite(parsedLimit) && parsedLimit > 0
        ? Math.min(500, Math.floor(parsedLimit))
        : 30;

    const [{ source, entries }, vocabResult] = await Promise.all([
      fetchFactsWithSourceServer(),
      includeVocabulary ? fetchVocabularyWithSourceServer() : Promise.resolve(null),
    ]);
    if (hasDatabaseUrl()) {
      // Non-blocking throttled check for overdue 12h card runs & pending 90/hr GIF queue
      triggerSchedulerTickNonBlocking();
    }
    const allFacts = entries.map((entry) => entry.fact);
    const projectFact = (fact: FactCard) =>
      fieldsParam === 'full'
        ? projectFactCardFull(fact, langParam)
        : projectFactCardSummary(fact, langParam);

    if (requestedIds) {
      const matched = resolveFactsByRequestedIds(allFacts, requestedIds);
      const projected = matched.map(projectFact);
      return NextResponse.json(
        {
          source,
          facts: projected,
          ...(includeVocabulary && vocabResult ? { vocabulary: vocabResult.vocabulary } : {}),
          total: projected.length,
          offset: 0,
          limit: projected.length,
          hasMore: false,
        },
        { status: 200, headers: FACTS_CACHE_HEADERS }
      );
    }

    const ordered =
      categoryParam !== null
        ? allFacts.filter((fact) => fact.category === categoryParam)
        : interleaveFactsByCategory(allFacts);

    const total = ordered.length;
    const sliced = ordered.slice(offset, offset + limit).map(projectFact);
    const hasMore = offset + sliced.length < total;

    return NextResponse.json(
      {
        source,
        facts: sliced,
        ...(includeVocabulary && vocabResult ? { vocabulary: vocabResult.vocabulary } : {}),
        total,
        offset,
        limit,
        hasMore,
      },
      { status: 200, headers: FACTS_CACHE_HEADERS }
    );
  } catch (err) {
    console.error('[GET /api/facts] Error:', err);
    return NextResponse.json(
      { ok: false, error: 'facts_unavailable' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
