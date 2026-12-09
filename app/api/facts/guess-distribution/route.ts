import { NextResponse } from 'next/server';
import {
  ensureSchema,
  getFactBySlugServer,
  getFactGuessHistogramServer,
  getPool,
  hasDatabaseUrl,
  incrementFactGuessBucketServer,
  type FactGuessBucket,
} from '@/lib/db';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import { enforceSameOrigin, readJsonBodyWithLimit } from '@/lib/requestSecurity';
import type { FactCard } from '@/types/fact';
import { getFactPrimarySlug } from '@/utils/factsData';
import { hashSeedString, mulberry32 } from '@/utils/seededRandom';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

const DEFAULT_BUCKET_COUNT = 12;
const MAX_MEMORY_STORE_ENTRIES = 1000;

export interface DistributionBucketDto {
  bucketIndex: number;
  bucketMin: number;
  bucketMax: number;
  count: number;
}

interface MemoryBucketMap {
  counts: Map<number, number>;
  min: number;
  max: number;
  bucketCount: number;
}

declare global {
  var __scrollyMemoryGuessHistogram: Map<string, MemoryBucketMap> | undefined;
}

function trimMemoryStore(store: Map<string, MemoryBucketMap>): void {
  while (store.size > MAX_MEMORY_STORE_ENTRIES) {
    const oldestKey = store.keys().next().value;
    if (oldestKey === undefined) break;
    store.delete(oldestKey);
  }
}

function getMemoryStore(): Map<string, MemoryBucketMap> {
  if (!globalThis.__scrollyMemoryGuessHistogram) {
    globalThis.__scrollyMemoryGuessHistogram = new Map<string, MemoryBucketMap>();
  }
  trimMemoryStore(globalThis.__scrollyMemoryGuessHistogram);
  return globalThis.__scrollyMemoryGuessHistogram;
}

function getMemoryStoreEntry(slug: string): MemoryBucketMap | undefined {
  const store = getMemoryStore();
  const entry = store.get(slug);
  if (!entry) return undefined;
  // Refresh LRU recency
  store.delete(slug);
  store.set(slug, entry);
  return entry;
}

function recordMemoryGuess(
  slug: string,
  bucketIndex: number,
  min: number,
  max: number,
  bucketCount: number
): void {
  const store = getMemoryStore();
  let entry = store.get(slug);
  if (entry) {
    store.delete(slug);
  } else {
    entry = { counts: new Map<number, number>(), min, max, bucketCount };
  }
  entry.counts.set(bucketIndex, (entry.counts.get(bucketIndex) ?? 0) + 1);
  store.set(slug, entry);
  trimMemoryStore(store);
}

function normalizeFactLookupKey(rawSlug: string): string {
  const clean = rawSlug.trim().slice(0, 180);
  const dailyPrefix = /^daily-guess-\d{4}-\d{2}-\d{2}-(.+)$/i.exec(clean);
  if (dailyPrefix?.[1]) {
    return dailyPrefix[1].trim();
  }
  const triplePrefix = /^daily-triple-\d{4}-\d{2}-\d{2}-(.+)$/i.exec(clean);
  if (triplePrefix?.[1]) {
    return triplePrefix[1].trim();
  }
  return clean;
}

function parseFiniteNumber(raw: unknown): number | undefined {
  if (raw === null || raw === undefined || typeof raw === 'boolean') return undefined;
  if (typeof raw === 'string' && raw.trim() === '') return undefined;
  const num = Number(raw);
  return Number.isFinite(num) ? num : undefined;
}

function clampBucketCount(raw: unknown): number {
  const num = parseFiniteNumber(raw);
  if (num === undefined) return DEFAULT_BUCKET_COUNT;
  return Math.max(6, Math.min(20, Math.round(num)));
}

function resolveChallengeBounds(
  fact: FactCard | undefined,
  rawMin: unknown,
  rawMax: unknown,
  rawCorrect: unknown
): { min: number; max: number; correctValue: number } {
  const challenge =
    fact?.en?.guessChallenge?.type === 'slider'
      ? fact.en.guessChallenge
      : fact?.tr?.guessChallenge?.type === 'slider'
        ? fact.tr.guessChallenge
        : undefined;

  const storedMin =
    typeof challenge?.min === 'number' && Number.isFinite(challenge.min)
      ? challenge.min
      : undefined;
  const storedMax =
    typeof challenge?.max === 'number' && Number.isFinite(challenge.max)
      ? challenge.max
      : undefined;
  const storedCorrect =
    typeof challenge?.correctValue === 'number' && Number.isFinite(challenge.correctValue)
      ? challenge.correctValue
      : undefined;

  const minCandidate = parseFiniteNumber(rawMin);
  const maxCandidate = parseFiniteNumber(rawMax);
  const correctCandidate = parseFiniteNumber(rawCorrect);

  const min = storedMin ?? minCandidate ?? 0;

  let max = storedMax ?? maxCandidate ?? 100;

  if (max <= min) {
    max = min + 100;
  }

  const rawResolvedCorrect = storedCorrect ?? correctCandidate ?? (min + max) / 2;
  const correctValue = Math.min(max, Math.max(min, rawResolvedCorrect));

  return { min, max, correctValue };
}

function computeBucketIndex(value: number, min: number, max: number, bucketCount: number): number {
  const span = Math.max(1e-9, max - min);
  const ratio = Math.min(0.999999, Math.max(0, (value - min) / span));
  return Math.min(bucketCount - 1, Math.max(0, Math.floor(ratio * bucketCount)));
}

function buildEmptyBuckets(min: number, max: number, bucketCount: number): DistributionBucketDto[] {
  const step = (max - min) / bucketCount;
  const buckets: DistributionBucketDto[] = [];
  for (let i = 0; i < bucketCount; i += 1) {
    const bMin = Number((min + i * step).toFixed(4));
    const bMax = i === bucketCount - 1 ? max : Number((min + (i + 1) * step).toFixed(4));
    buckets.push({
      bucketIndex: i,
      bucketMin: bMin,
      bucketMax: bMax,
      count: 0,
    });
  }
  return buckets;
}

function buildSyntheticCounts(
  slug: string,
  min: number,
  max: number,
  correctValue: number,
  bucketCount: number
): number[] {
  const rng = mulberry32(hashSeedString(`dist:${slug}`));
  const span = Math.max(1e-9, max - min);
  const mid = (min + max) / 2;
  // Community estimates tend to sit partway between midpoint and true value with slight anchor bias
  const anchorRatio = 0.35 + rng() * 0.4;
  const mu = mid + (correctValue - mid) * anchorRatio;
  const sigma = Math.max(span * 0.16, span * (0.17 + rng() * 0.08));
  const targetTotal = 54 + Math.floor(rng() * 68);

  const weights: number[] = [];
  let sumWeights = 0;
  for (let i = 0; i < bucketCount; i += 1) {
    const center = min + ((i + 0.5) / bucketCount) * span;
    const z = (center - mu) / sigma;
    const gaussian = Math.exp(-0.5 * z * z);
    const jitter = 0.88 + rng() * 0.24;
    const w = Math.max(0.03, gaussian * jitter);
    weights.push(w);
    sumWeights += w;
  }

  return weights.map((w) => Math.max(1, Math.round((w / sumWeights) * targetTotal)));
}

function computeMedianFromBuckets(buckets: DistributionBucketDto[]): number {
  const total = buckets.reduce((acc, b) => acc + Math.max(0, b.count), 0);
  if (total <= 0 || buckets.length === 0) {
    return buckets.length > 0
      ? (buckets[0].bucketMin + buckets[buckets.length - 1].bucketMax) / 2
      : 50;
  }
  const half = total / 2;
  let running = 0;
  for (const bucket of buckets) {
    const c = Math.max(0, bucket.count);
    if (running + c >= half) {
      const within = c > 0 ? (half - running) / c : 0.5;
      return Number((bucket.bucketMin + (bucket.bucketMax - bucket.bucketMin) * within).toFixed(2));
    }
    running += c;
  }
  const last = buckets[buckets.length - 1];
  return Number(((last.bucketMin + last.bucketMax) / 2).toFixed(2));
}

function computePercentileBetterThan(
  buckets: DistributionBucketDto[],
  userGuess: number,
  correctValue: number
): number {
  const total = buckets.reduce((acc, b) => acc + Math.max(0, b.count), 0);
  if (total <= 0) return 50;
  const userError = Math.abs(userGuess - correctValue);
  let worseOrEqualWeight = 0;

  for (const bucket of buckets) {
    const count = Math.max(0, bucket.count);
    if (count === 0) continue;
    const mid = (bucket.bucketMin + bucket.bucketMax) / 2;
    const bucketError = Math.abs(mid - correctValue);
    if (bucketError > userError) {
      worseOrEqualWeight += count;
    } else if (Math.abs(bucketError - userError) < 1e-6) {
      worseOrEqualWeight += count * 0.5;
    }
  }

  const raw = Math.round((worseOrEqualWeight / total) * 100);
  return Math.max(1, Math.min(99, raw));
}

function parseJsonbHistogram(raw: unknown): Map<number, number> {
  const map = new Map<number, number>();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return map;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const idx = Number.parseInt(k, 10);
    const count = Number(v);
    if (Number.isInteger(idx) && idx >= 0 && Number.isFinite(count) && count > 0) {
      map.set(idx, Math.floor(count));
    }
  }
  return map;
}

async function readFactsHistogramColumn(slug: string): Promise<Map<number, number>> {
  if (!hasDatabaseUrl()) return new Map();
  try {
    await ensureSchema();
    const pool = getPool();
    const res = await pool.query<{ guess_histogram: unknown }>(
      `SELECT guess_histogram FROM facts WHERE slug = $1 OR sketch_type = $1 LIMIT 1`,
      [slug]
    );
    return parseJsonbHistogram(res.rows[0]?.guess_histogram);
  } catch {
    return new Map();
  }
}

async function syncFactsHistogramColumn(
  slug: string,
  buckets: FactGuessBucket[]
): Promise<void> {
  if (!hasDatabaseUrl() || buckets.length === 0) return;
  const histogramObj: Record<string, number> = {};
  for (const bucket of buckets) {
    if (bucket.count > 0) {
      histogramObj[String(bucket.bucketIndex)] = bucket.count;
    }
  }
  try {
    await ensureSchema();
    const pool = getPool();
    await pool.query(
      `UPDATE facts
       SET guess_histogram = $2::jsonb
       WHERE slug = $1 OR sketch_type = $1`,
      [slug, JSON.stringify(histogramObj)]
    );
  } catch (err) {
    console.warn(`[guess-distribution] Failed to update facts.guess_histogram for ${slug}:`, err);
  }
}

async function buildDistributionPayload(params: {
  canonicalSlug: string;
  min: number;
  max: number;
  correctValue: number;
  bucketCount: number;
  userGuess: number | null;
  preloadedDbBuckets?: FactGuessBucket[];
}) {
  const { canonicalSlug, min, max, correctValue, bucketCount, userGuess, preloadedDbBuckets } =
    params;

  const realCounts = new Map<number, number>();
  let source: 'postgres' | 'memory' | 'synthetic' = 'synthetic';

  if (preloadedDbBuckets && preloadedDbBuckets.length > 0) {
    source = 'postgres';
    for (const row of preloadedDbBuckets) {
      if (row.bucketIndex >= 0 && row.bucketIndex < bucketCount && row.count > 0) {
        realCounts.set(row.bucketIndex, row.count);
      }
    }
  } else if (hasDatabaseUrl()) {
    const dbBuckets = await getFactGuessHistogramServer(canonicalSlug);
    if (dbBuckets.length > 0) {
      source = 'postgres';
      for (const row of dbBuckets) {
        if (row.bucketIndex >= 0 && row.bucketIndex < bucketCount && row.count > 0) {
          realCounts.set(row.bucketIndex, row.count);
        }
      }
    } else {
      const jsonbMap = await readFactsHistogramColumn(canonicalSlug);
      if (jsonbMap.size > 0) {
        source = 'postgres';
        for (const [idx, count] of jsonbMap.entries()) {
          if (idx >= 0 && idx < bucketCount) {
            realCounts.set(idx, count);
          }
        }
      }
    }
  }

  const memEntry = getMemoryStoreEntry(canonicalSlug);
  if (memEntry && memEntry.counts.size > 0 && realCounts.size === 0) {
    source = 'memory';
    for (const [idx, count] of memEntry.counts.entries()) {
      if (idx >= 0 && idx < bucketCount && count > 0) {
        realCounts.set(idx, count);
      }
    }
  }

  let realGuesses = 0;
  for (const c of realCounts.values()) realGuesses += c;

  const buckets = buildEmptyBuckets(min, max, bucketCount);
  const syntheticBaseline = buildSyntheticCounts(canonicalSlug, min, max, correctValue, bucketCount);

  if (realGuesses >= 10) {
    for (let i = 0; i < bucketCount; i += 1) {
      buckets[i].count = realCounts.get(i) ?? 0;
    }
  } else if (realGuesses > 0) {
    // Preserve full community baseline volume while layering real guesses on top until volume >= 10
    for (let i = 0; i < bucketCount; i += 1) {
      buckets[i].count = syntheticBaseline[i] + (realCounts.get(i) ?? 0);
    }
  } else {
    source = 'synthetic';
    for (let i = 0; i < bucketCount; i += 1) {
      buckets[i].count = syntheticBaseline[i];
    }
  }

  const totalGuesses = buckets.reduce((acc, b) => acc + b.count, 0);
  const median = computeMedianFromBuckets(buckets);
  const percentileBetterThan =
    userGuess !== null && Number.isFinite(userGuess)
      ? computePercentileBetterThan(buckets, userGuess, correctValue)
      : null;

  return {
    ok: true,
    slug: canonicalSlug,
    source,
    min,
    max,
    correctValue,
    buckets,
    totalGuesses,
    realGuesses,
    median,
    percentileBetterThan,
  };
}

export async function GET(request: Request) {
  const ip = extractClientIp(request);
  const rl = await checkRateLimit(`guess_dist_get:${ip}`, 120, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  const url = new URL(request.url);
  const rawSlug = url.searchParams.get('slug') || url.searchParams.get('factId') || '';
  const lookupKey = normalizeFactLookupKey(rawSlug);

  if (!lookupKey) {
    return NextResponse.json(
      { ok: false, error: 'missing_slug' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const bucketCount = clampBucketCount(url.searchParams.get('bucketCount'));
  const rawUserGuess = url.searchParams.get('userGuess');
  const userGuess =
    rawUserGuess !== null && rawUserGuess !== '' && Number.isFinite(Number(rawUserGuess))
      ? Number(rawUserGuess)
      : null;

  let fact: FactCard | undefined;
  try {
    fact = await getFactBySlugServer(lookupKey);
  } catch (err) {
    console.warn('[GET /api/facts/guess-distribution] Fact lookup failed:', err);
    return NextResponse.json(
      { ok: false, error: 'fact_lookup_failed' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  if (!fact) {
    return NextResponse.json(
      { ok: false, error: 'fact_not_found' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const canonicalSlug = getFactPrimarySlug(fact);
  const { min, max, correctValue } = resolveChallengeBounds(
    fact,
    url.searchParams.get('min'),
    url.searchParams.get('max'),
    url.searchParams.get('correctValue')
  );

  try {
    const payload = await buildDistributionPayload({
      canonicalSlug,
      min,
      max,
      correctValue,
      bucketCount,
      userGuess,
    });

    return NextResponse.json(payload, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.warn('[GET /api/facts/guess-distribution] Degraded cleanly:', err);
    const buckets = buildEmptyBuckets(min, max, bucketCount);
    const synth = buildSyntheticCounts(canonicalSlug, min, max, correctValue, bucketCount);
    buckets.forEach((b, idx) => {
      b.count = synth[idx];
    });
    const median = computeMedianFromBuckets(buckets);
    return NextResponse.json(
      {
        ok: true,
        slug: canonicalSlug,
        source: 'synthetic',
        min,
        max,
        correctValue,
        buckets,
        totalGuesses: buckets.reduce((acc, b) => acc + b.count, 0),
        realGuesses: 0,
        median,
        percentileBetterThan:
          userGuess !== null ? computePercentileBetterThan(buckets, userGuess, correctValue) : null,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(request: Request) {
  const originErr = enforceSameOrigin(request);
  if (originErr) return originErr;

  const ip = extractClientIp(request);
  const rl = await checkRateLimit(`guess_dist_post:${ip}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 8 * 1024);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status, headers: NO_STORE_HEADERS }
    );
  }

  const body = parsed.data;
  const rawSlug =
    typeof body.slug === 'string'
      ? body.slug
      : typeof body.factId === 'string'
        ? body.factId
        : '';
  const lookupKey = normalizeFactLookupKey(rawSlug);
  const guessValue = Number(body.guess);

  if (!lookupKey || !Number.isFinite(guessValue)) {
    return NextResponse.json(
      { ok: false, error: 'invalid_payload' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const bucketCount = clampBucketCount(body.bucketCount);

  let fact: FactCard | undefined;
  try {
    fact = await getFactBySlugServer(lookupKey);
  } catch (err) {
    console.warn('[POST /api/facts/guess-distribution] Fact lookup failed:', err);
    return NextResponse.json(
      { ok: false, error: 'fact_lookup_failed' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  if (!fact) {
    return NextResponse.json(
      { ok: false, error: 'fact_not_found' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const canonicalSlug = getFactPrimarySlug(fact);
  const { min, max, correctValue } = resolveChallengeBounds(
    fact,
    body.min,
    body.max,
    body.correctValue
  );
  const clampedGuess = Math.min(max, Math.max(min, guessValue));
  const bucketIndex = computeBucketIndex(clampedGuess, min, max, bucketCount);

  try {
    const step = (max - min) / bucketCount;
    const bucketMin = Number((min + bucketIndex * step).toFixed(4));
    const bucketMax =
      bucketIndex === bucketCount - 1 ? max : Number((min + (bucketIndex + 1) * step).toFixed(4));

    recordMemoryGuess(canonicalSlug, bucketIndex, min, max, bucketCount);

    let updatedDbBuckets: FactGuessBucket[] = [];
    if (hasDatabaseUrl()) {
      updatedDbBuckets = await incrementFactGuessBucketServer({
        factSlug: canonicalSlug,
        bucketIndex,
        bucketMin,
        bucketMax,
      });
      if (updatedDbBuckets.length > 0) {
        await syncFactsHistogramColumn(canonicalSlug, updatedDbBuckets);
      }
    }

    const payload = await buildDistributionPayload({
      canonicalSlug,
      min,
      max,
      correctValue,
      bucketCount,
      userGuess: clampedGuess,
      preloadedDbBuckets: updatedDbBuckets,
    });

    return NextResponse.json(payload, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.warn('[POST /api/facts/guess-distribution] Fallback to synthetic:', err);
    const buckets = buildEmptyBuckets(min, max, bucketCount);
    const synth = buildSyntheticCounts(canonicalSlug, min, max, correctValue, bucketCount);
    buckets.forEach((b, idx) => {
      b.count = synth[idx];
    });
    buckets[bucketIndex].count += 1;

    return NextResponse.json(
      {
        ok: true,
        slug: canonicalSlug,
        source: 'memory',
        min,
        max,
        correctValue,
        buckets,
        totalGuesses: buckets.reduce((acc, b) => acc + b.count, 0),
        realGuesses: 1,
        median: computeMedianFromBuckets(buckets),
        percentileBetterThan: computePercentileBetterThan(buckets, clampedGuess, correctValue),
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }
}
