import { NextResponse } from 'next/server';
import {
  fetchFactsWithSourceServer,
  fetchVocabularyWithSourceServer,
  hasDatabaseUrl,
} from '@/lib/db';
import { triggerSchedulerTickNonBlocking } from '@/lib/herokuCardScheduler';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import type { CategoryId } from '@/types/fact';
import { interleaveFactsByCategory } from '@/utils/factsData';

// Dynamic route handler backed by the 60s in-process feed snapshot cache and CDN Cache-Control.
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

const CACHEABLE_FACTS_HEADERS = {
  'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300',
};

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
    const rawOffset = Number(searchParams.get('offset') ?? '0');
    const rawLimitParam = searchParams.get('limit');
    const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
    const parsedLimit = rawLimitParam !== null ? Number(rawLimitParam) : NaN;
    const limit =
      Number.isFinite(parsedLimit) && parsedLimit > 0
        ? Math.min(500, Math.floor(parsedLimit))
        : 500;

    const includeVocabulary = searchParams.get('includeVocabulary') === '1';

    let source: 'postgres' | 'local';
    let entries: Awaited<ReturnType<typeof fetchFactsWithSourceServer>>['entries'];
    let vocabulary:
      Awaited<ReturnType<typeof fetchVocabularyWithSourceServer>>['vocabulary'] | undefined;

    if (includeVocabulary) {
      const [factsRes, vocabRes] = await Promise.all([
        fetchFactsWithSourceServer(),
        fetchVocabularyWithSourceServer(),
      ]);
      source = factsRes.source;
      entries = factsRes.entries;
      vocabulary = vocabRes.vocabulary;
    } else {
      const factsRes = await fetchFactsWithSourceServer();
      source = factsRes.source;
      entries = factsRes.entries;
    }
    if (hasDatabaseUrl()) {
      // Non-blocking throttled check for overdue 12h card runs & pending 90/hr GIF queue
      triggerSchedulerTickNonBlocking();
    }
    const allFacts = entries.map((entry) => entry.fact);

    const ordered =
      categoryParam !== null
        ? allFacts.filter((fact) => fact.category === categoryParam)
        : interleaveFactsByCategory(allFacts);

    const total = ordered.length;
    const sliced = ordered.slice(offset, offset + limit);
    const hasMore = offset + sliced.length < total;

    return NextResponse.json(
      {
        source,
        facts: sliced,
        ...(vocabulary !== undefined ? { vocabulary } : {}),
        total,
        offset,
        limit,
        hasMore,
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
