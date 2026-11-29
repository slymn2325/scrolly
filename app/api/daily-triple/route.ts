import { NextResponse } from 'next/server';
import {
  ensureSchema,
  getAllFactsServer,
  getPool,
  hasDatabaseUrl,
  incrementFactGuessBucketServer,
  loadSeedFactsFromDisk,
} from '@/lib/db';
import { isValidDeviceId } from '@/lib/dbActions';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import {
  enforceSameOrigin,
  readJsonBodyWithLimit,
  readSignedDeviceIdFromRequest,
  setSignedDeviceCookie,
} from '@/lib/requestSecurity';
import type { FactCard } from '@/types/fact';
import { getFactPrimarySlug } from '@/utils/factsData';
import { pickSeededFacts } from '@/utils/seededRandom';
import { dailyPuzzleNumber, parseIsoDate } from '@/utils/viralShare';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

const TRIPLE_DATE_PREFIX = 'triple:';

export interface DailyTripleStepRecord {
  factId: string;
  slug: string;
  guess: number;
  correctValue: number;
  accuracyPct: number;
  emoji: '🟩' | '🟨' | '🟥';
}

export interface DailyTripleAttemptDto {
  date: string;
  puzzleNumber: number;
  intuitionScore: number;
  emojis: Array<'🟩' | '🟨' | '🟥'>;
  steps: DailyTripleStepRecord[];
  streak: number;
  completedAt: string;
}

interface MemoryTripleEntry {
  attempt: DailyTripleAttemptDto;
}

declare global {
  var __scrollyMemoryDailyTriple: Map<string, Map<string, MemoryTripleEntry>> | undefined;
}

function getMemoryTripleMap(): Map<string, Map<string, MemoryTripleEntry>> {
  if (!globalThis.__scrollyMemoryDailyTriple) {
    globalThis.__scrollyMemoryDailyTriple = new Map();
  }
  return globalThis.__scrollyMemoryDailyTriple;
}

function getUtcTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function shiftUtcDateIso(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

async function selectUtcDailyTripleFacts(utcDate: string): Promise<FactCard[]> {
  let pool = loadSeedFactsFromDisk().filter(
    (fact) =>
      fact.tr?.guessChallenge?.type === 'slider' &&
      fact.en?.guessChallenge?.type === 'slider' &&
      typeof fact.en.guessChallenge.correctValue === 'number'
  );
  if (pool.length < 3) {
    const allFacts = await getAllFactsServer();
    pool = allFacts.filter(
      (fact) =>
        fact.tr?.guessChallenge?.type === 'slider' &&
        fact.en?.guessChallenge?.type === 'slider' &&
        typeof fact.en.guessChallenge.correctValue === 'number'
    );
  }
  if (pool.length <= 3) return pool;

  const candidates = pickSeededFacts(pool, Math.min(12, pool.length), `daily-triple-${utcDate}`);
  const picked: FactCard[] = [];
  const usedCats = new Set<string>();
  for (const fact of candidates) {
    if (!usedCats.has(fact.category)) {
      picked.push(fact);
      usedCats.add(fact.category);
      if (picked.length === 3) break;
    }
  }
  for (const fact of candidates) {
    if (picked.length >= 3) break;
    if (!picked.some((p) => p.id === fact.id)) {
      picked.push(fact);
    }
  }
  return picked.slice(0, 3);
}

function accuracyToEmoji(accuracyPct: number): '🟩' | '🟨' | '🟥' {
  if (accuracyPct >= 82) return '🟩';
  if (accuracyPct >= 55) return '🟨';
  return '🟥';
}

function computeSliderAccuracy(guess: number, min: number, max: number, correctValue: number): number {
  const span = Math.max(1e-6, max - min);
  const diff = Math.abs(guess - correctValue);
  return Math.max(0, Math.min(100, Math.round((1 - diff / span) * 100)));
}

function encodeSummaryFactId(
  puzzleNumber: number,
  emojis: Array<'🟩' | '🟨' | '🟥'>,
  steps: DailyTripleStepRecord[]
): string {
  const payload = {
    p: puzzleNumber,
    e: emojis.join(''),
    s: steps.map((st) => ({
      id: st.factId,
      g: st.guess,
      a: st.accuracyPct,
    })),
  };
  return JSON.stringify(payload);
}

function decodeSummaryFactId(
  raw: string,
  date: string,
  fallbackScore: number,
  facts: FactCard[],
  streak: number,
  createdAt: string
): DailyTripleAttemptDto {
  const puzzleNumber = Math.max(1, dailyPuzzleNumber(date));
  try {
    const parsed = JSON.parse(raw) as {
      p?: number;
      e?: string;
      s?: Array<{ id?: string; g?: number; a?: number }>;
    };
    const steps: DailyTripleStepRecord[] = facts.map((fact, idx) => {
      const savedStep = parsed.s?.[idx];
      const challenge = fact.en.guessChallenge ?? fact.tr.guessChallenge;
      const min = challenge?.min ?? 0;
      const max = challenge?.max ?? 100;
      const correctValue = challenge?.correctValue ?? (min + max) / 2;
      const guess = typeof savedStep?.g === 'number' ? savedStep.g : correctValue;
      const accuracyPct =
        typeof savedStep?.a === 'number'
          ? Math.max(0, Math.min(100, Math.round(savedStep.a)))
          : fallbackScore;
      return {
        factId: fact.id,
        slug: getFactPrimarySlug(fact),
        guess,
        correctValue,
        accuracyPct,
        emoji: accuracyToEmoji(accuracyPct),
      };
    });
    return {
      date,
      puzzleNumber: typeof parsed.p === 'number' ? parsed.p : puzzleNumber,
      intuitionScore: fallbackScore,
      emojis: steps.map((s) => s.emoji),
      steps,
      streak,
      completedAt: createdAt,
    };
  } catch {
    const emojis: Array<'🟩' | '🟨' | '🟥'> = [
      accuracyToEmoji(fallbackScore),
      accuracyToEmoji(fallbackScore),
      accuracyToEmoji(fallbackScore),
    ];
    return {
      date,
      puzzleNumber,
      intuitionScore: fallbackScore,
      emojis,
      steps: [],
      streak,
      completedAt: createdAt,
    };
  }
}

function computeStreakFromDates(datesDesc: string[], anchorDate: string): number {
  const dateSet = new Set(datesDesc);
  if (!dateSet.has(anchorDate)) {
    const yesterday = shiftUtcDateIso(anchorDate, -1);
    if (!dateSet.has(yesterday)) return 0;
    let count = 0;
    let cursor = yesterday;
    while (dateSet.has(cursor)) {
      count += 1;
      cursor = shiftUtcDateIso(cursor, -1);
    }
    return count;
  }
  let count = 0;
  let cursor = anchorDate;
  while (dateSet.has(cursor)) {
    count += 1;
    cursor = shiftUtcDateIso(cursor, -1);
  }
  return count;
}

export async function GET(request: Request) {
  const ip = extractClientIp(request);
  const rl = checkRateLimit(`daily_triple_get:${ip}`, 90, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  const url = new URL(request.url);
  const utcToday = getUtcTodayIso();
  const requestedDate = parseIsoDate(url.searchParams.get('date')) ?? utcToday;
  const date = requestedDate > utcToday ? utcToday : requestedDate;
  const puzzleNumber = Math.max(1, dailyPuzzleNumber(date));
  const rawQueryDevice = url.searchParams.get('deviceId');
  const boundDevice = readSignedDeviceIdFromRequest(request);
  const deviceId =
    boundDevice ??
    (isValidDeviceId(rawQueryDevice) ? rawQueryDevice.trim().slice(0, 128) : null);

  try {
    const facts = await selectUtcDailyTripleFacts(date);
    const dbDateKey = `${TRIPLE_DATE_PREFIX}${date}`;

    if (!hasDatabaseUrl()) {
      const memAll = getMemoryTripleMap();
      const dateMap = memAll.get(date);
      const scores = dateMap
        ? Array.from(dateMap.values()).map((v) => v.attempt.intuitionScore)
        : [];
      const avgIntuition =
        scores.length > 0
          ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
          : null;
      const existing = deviceId && dateMap ? dateMap.get(deviceId)?.attempt ?? null : null;

      let streak = existing?.streak ?? 0;
      if (deviceId && streak === 0) {
        const playedDates: string[] = [];
        for (const [dKey, dMap] of memAll.entries()) {
          if (dMap.has(deviceId)) playedDates.push(dKey);
        }
        streak = computeStreakFromDates(playedDates, date);
      }

      return NextResponse.json(
        {
          ok: true,
          date,
          puzzleNumber,
          facts,
          totalParticipants: scores.length,
          avgIntuition,
          streak,
          attempt: existing,
        },
        { headers: NO_STORE_HEADERS }
      );
    }

    await ensureSchema();
    const pool = getPool();
    const statsRes = await pool.query<{ total: number; avg_acc: string | null }>(
      `SELECT COUNT(*)::INT AS total, ROUND(AVG(accuracy_pct))::TEXT AS avg_acc
       FROM daily_guess_attempts
       WHERE guess_date = $1`,
      [dbDateKey]
    );
    const totalParticipants = Number(statsRes.rows[0]?.total ?? 0);
    const avgIntuition =
      statsRes.rows[0]?.avg_acc !== null && statsRes.rows[0]?.avg_acc !== undefined
        ? Number(statsRes.rows[0].avg_acc)
        : null;

    let attempt: DailyTripleAttemptDto | null = null;
    let streak = 0;

    if (deviceId) {
      const userRows = await pool.query<{
        guess_date: string;
        fact_id: string;
        accuracy_pct: number;
        created_at: Date | string;
      }>(
        `SELECT guess_date, fact_id, accuracy_pct, created_at
         FROM daily_guess_attempts
         WHERE device_id = $1 AND guess_date LIKE $2
         ORDER BY guess_date DESC
         LIMIT 90`,
        [deviceId, `${TRIPLE_DATE_PREFIX}%`]
      );
      const playedDates = userRows.rows.map((r) => r.guess_date.slice(TRIPLE_DATE_PREFIX.length));
      streak = computeStreakFromDates(playedDates, date);

      const todayRow = userRows.rows.find((r) => r.guess_date === dbDateKey);
      if (todayRow) {
        const createdAt =
          todayRow.created_at instanceof Date
            ? todayRow.created_at.toISOString()
            : String(todayRow.created_at || new Date().toISOString());
        attempt = decodeSummaryFactId(
          todayRow.fact_id,
          date,
          Math.max(0, Math.min(100, Number(todayRow.accuracy_pct) || 0)),
          facts,
          streak,
          createdAt
        );
      }
    }

    return NextResponse.json(
      {
        ok: true,
        date,
        puzzleNumber,
        facts,
        totalParticipants,
        avgIntuition,
        streak,
        attempt,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.warn('[GET /api/daily-triple] Degraded cleanly:', err);
    const facts = await selectUtcDailyTripleFacts(date).catch(() => []);
    return NextResponse.json(
      {
        ok: true,
        date,
        puzzleNumber,
        facts,
        totalParticipants: 0,
        avgIntuition: null,
        streak: 0,
        attempt: null,
      },
      { headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(request: Request) {
  const originErr = enforceSameOrigin(request);
  if (originErr) return originErr;

  const ip = extractClientIp(request);
  const rl = checkRateLimit(`daily_triple_post:${ip}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 12 * 1024);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status, headers: NO_STORE_HEADERS }
    );
  }
  const body = parsed.data;

  const utcToday = getUtcTodayIso();
  const requestedDate =
    parseIsoDate(typeof body.date === 'string' ? body.date : undefined) ?? utcToday;
  const date = requestedDate > utcToday ? utcToday : requestedDate;
  const puzzleNumber = Math.max(1, dailyPuzzleNumber(date));

  const boundDevice = readSignedDeviceIdFromRequest(request);
  const rawDeviceId = typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
  const deviceId =
    boundDevice ?? (isValidDeviceId(rawDeviceId) ? rawDeviceId.slice(0, 128) : '');

  if (!deviceId) {
    return NextResponse.json(
      { ok: false, error: 'invalid_device_id' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const rawSteps = Array.isArray(body.steps) ? body.steps : [];
  if (rawSteps.length === 0) {
    return NextResponse.json(
      { ok: false, error: 'invalid_steps' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const facts = await selectUtcDailyTripleFacts(date);
    if (facts.length === 0) {
      return NextResponse.json(
        { ok: false, error: 'no_daily_facts' },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    const stepRecords: DailyTripleStepRecord[] = facts.map((fact, idx) => {
      const incoming = (rawSteps.find(
        (item) =>
          item &&
          typeof item === 'object' &&
          (item as { factId?: unknown }).factId === fact.id
      ) ?? rawSteps[idx]) as { factId?: unknown; guess?: unknown } | undefined;

      const challenge = fact.en.guessChallenge ?? fact.tr.guessChallenge;
      const min = challenge?.min ?? 0;
      const max = challenge?.max ?? 100;
      const correctValue = challenge?.correctValue ?? (min + max) / 2;
      const rawGuess = Number(incoming?.guess);
      const clampedGuess = Number.isFinite(rawGuess)
        ? Math.min(max, Math.max(min, rawGuess))
        : (min + max) / 2;
      const accuracyPct = computeSliderAccuracy(clampedGuess, min, max, correctValue);

      return {
        factId: fact.id,
        slug: getFactPrimarySlug(fact),
        guess: clampedGuess,
        correctValue,
        accuracyPct,
        emoji: accuracyToEmoji(accuracyPct),
      };
    });

    const emojis = stepRecords.map((s) => s.emoji);
    const intuitionScore = Math.round(
      stepRecords.reduce((acc, s) => acc + s.accuracyPct, 0) / stepRecords.length
    );
    const dbDateKey = `${TRIPLE_DATE_PREFIX}${date}`;
    const completedAt = new Date().toISOString();

    if (!hasDatabaseUrl()) {
      const memAll = getMemoryTripleMap();
      let dateMap = memAll.get(date);
      if (!dateMap) {
        dateMap = new Map();
        memAll.set(date, dateMap);
      }
      const existing = dateMap.get(deviceId)?.attempt;
      const playedDates: string[] = [date];
      for (const [dKey, dMap] of memAll.entries()) {
        if (dKey !== date && dMap.has(deviceId)) playedDates.push(dKey);
      }
      const streak = Math.max(1, computeStreakFromDates(playedDates, date));
      const attempt: DailyTripleAttemptDto = existing ?? {
        date,
        puzzleNumber,
        intuitionScore,
        emojis,
        steps: stepRecords,
        streak,
        completedAt,
      };
      if (!existing) {
        dateMap.set(deviceId, { attempt });
      }
      const scores = Array.from(dateMap.values()).map((v) => v.attempt.intuitionScore);
      const avgIntuition = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);

      const response = NextResponse.json(
        {
          ok: true,
          date,
          puzzleNumber,
          totalParticipants: scores.length,
          avgIntuition,
          streak: attempt.streak,
          attempt,
        },
        { status: 200, headers: NO_STORE_HEADERS }
      );
      if (!boundDevice && isValidDeviceId(deviceId)) {
        setSignedDeviceCookie(response, deviceId, request);
      }
      return response;
    }

    await ensureSchema();
    const pool = getPool();
    const encodedFactId = encodeSummaryFactId(puzzleNumber, emojis, stepRecords);

    await pool.query(
      `INSERT INTO daily_guess_attempts (guess_date, fact_id, device_id, accuracy_pct)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (guess_date, device_id) DO NOTHING`,
      [dbDateKey, encodedFactId, deviceId, intuitionScore]
    );

    // Best-effort record each step into fact_guess_buckets for community bell curve
    for (let i = 0; i < facts.length; i += 1) {
      const fact = facts[i];
      const step = stepRecords[i];
      const challenge = fact.en.guessChallenge ?? fact.tr.guessChallenge;
      const min = challenge?.min ?? 0;
      const max = challenge?.max ?? 100;
      const span = Math.max(1e-6, max - min);
      const bucketCount = 12;
      const ratio = Math.min(0.999999, Math.max(0, (step.guess - min) / span));
      const bucketIndex = Math.min(bucketCount - 1, Math.max(0, Math.floor(ratio * bucketCount)));
      const bStep = span / bucketCount;
      await incrementFactGuessBucketServer({
        factSlug: step.slug,
        bucketIndex,
        bucketMin: Number((min + bucketIndex * bStep).toFixed(4)),
        bucketMax:
          bucketIndex === bucketCount - 1
            ? max
            : Number((min + (bucketIndex + 1) * bStep).toFixed(4)),
      }).catch(() => {});
    }

    const [statsRes, userRows] = await Promise.all([
      pool.query<{ total: number; avg_acc: string | null }>(
        `SELECT COUNT(*)::INT AS total, ROUND(AVG(accuracy_pct))::TEXT AS avg_acc
         FROM daily_guess_attempts
         WHERE guess_date = $1`,
        [dbDateKey]
      ),
      pool.query<{
        guess_date: string;
        fact_id: string;
        accuracy_pct: number;
        created_at: Date | string;
      }>(
        `SELECT guess_date, fact_id, accuracy_pct, created_at
         FROM daily_guess_attempts
         WHERE device_id = $1 AND guess_date LIKE $2
         ORDER BY guess_date DESC
         LIMIT 90`,
        [deviceId, `${TRIPLE_DATE_PREFIX}%`]
      ),
    ]);

    const playedDates = userRows.rows.map((r) => r.guess_date.slice(TRIPLE_DATE_PREFIX.length));
    const streak = Math.max(1, computeStreakFromDates(playedDates, date));
    const savedRow = userRows.rows.find((r) => r.guess_date === dbDateKey);
    const attempt: DailyTripleAttemptDto = savedRow
      ? decodeSummaryFactId(
          savedRow.fact_id,
          date,
          Math.max(0, Math.min(100, Number(savedRow.accuracy_pct) || 0)),
          facts,
          streak,
          savedRow.created_at instanceof Date
            ? savedRow.created_at.toISOString()
            : String(savedRow.created_at || completedAt)
        )
      : {
          date,
          puzzleNumber,
          intuitionScore,
          emojis,
          steps: stepRecords,
          streak,
          completedAt,
        };

    const response = NextResponse.json(
      {
        ok: true,
        date,
        puzzleNumber,
        totalParticipants: Number(statsRes.rows[0]?.total ?? 1),
        avgIntuition:
          statsRes.rows[0]?.avg_acc !== null && statsRes.rows[0]?.avg_acc !== undefined
            ? Number(statsRes.rows[0].avg_acc)
            : intuitionScore,
        streak,
        attempt,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
    if (!boundDevice && isValidDeviceId(deviceId)) {
      setSignedDeviceCookie(response, deviceId, request);
    }
    return response;
  } catch (err) {
    console.error('[POST /api/daily-triple] Failed:', err);
    return NextResponse.json(
      { ok: false, error: 'daily_triple_save_failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
