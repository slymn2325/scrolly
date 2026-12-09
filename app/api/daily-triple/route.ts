import { NextResponse } from 'next/server';
import {
  getAllFactsServer,
  incrementFactGuessBucketServer,
  loadSeedFactsFromDisk,
} from '@/lib/db';
import {
  getUtcTodayIso,
  isValidDailyTripleFact,
  selectDailyTripleFactsFromPool,
} from '@/lib/dailyTriple';
import { isValidDeviceId } from '@/lib/dbActions';
import { checkRateLimit, extractClientIp } from '@/lib/rateLimit';
import { getGamesRepository } from '@/lib/repositories/factory';
import type { DailyTripleAttemptDto, DailyTripleStepRecord } from '@/lib/repositories/types';
import {
  enforceSameOrigin,
  readJsonBodyWithLimit,
  readSignedDeviceIdFromRequest,
  setSignedDeviceCookie,
} from '@/lib/requestSecurity';
import type { FactCard } from '@/types/fact';
import { getFactPrimarySlug } from '@/utils/factsData';
import { dailyPuzzleNumber, parseIsoDate } from '@/utils/viralShare';

export const dynamic = 'force-dynamic';

export type { DailyTripleAttemptDto, DailyTripleStepRecord };

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

function shiftUtcDateIso(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

async function selectUtcDailyTripleFacts(utcDate: string): Promise<FactCard[]> {
  let pool = loadSeedFactsFromDisk().filter(isValidDailyTripleFact);
  if (pool.length < 3) {
    const allFacts = await getAllFactsServer();
    pool = allFacts.filter(isValidDailyTripleFact);
  }
  return selectDailyTripleFactsFromPool(pool, utcDate);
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
    const gamesRepo = getGamesRepository();
    const state = await gamesRepo.getDailyTriple(date, deviceId);

    const streak = deviceId ? computeStreakFromDates(state.completedDates, date) : 0;
    const attempt: DailyTripleAttemptDto | null = state.rawEntry
      ? state.rawEntry.attempt ??
        decodeSummaryFactId(
          state.rawEntry.factId,
          date,
          Math.max(0, Math.min(100, Number(state.rawEntry.accuracyPct) || 0)),
          facts,
          streak,
          state.rawEntry.createdAt
        )
      : null;

    return NextResponse.json(
      {
        ok: true,
        date,
        puzzleNumber,
        facts,
        totalParticipants: state.totalParticipants,
        avgIntuition: state.avgIntuition,
        streak: attempt?.streak ?? streak,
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
    const completedAt = new Date().toISOString();
    const encodedFactId = encodeSummaryFactId(puzzleNumber, emojis, stepRecords);

    const gamesRepo = getGamesRepository();
    const priorState = await gamesRepo.getDailyTriple(date, deviceId);
    const projectedStreak = Math.max(
      1,
      computeStreakFromDates([...priorState.completedDates, date], date)
    );
    const candidateAttempt: DailyTripleAttemptDto = {
      date,
      puzzleNumber,
      intuitionScore,
      emojis,
      steps: stepRecords,
      streak: projectedStreak,
      completedAt,
    };

    await gamesRepo.submitDailyTriple({
      date,
      deviceId,
      summaryFactId: encodedFactId,
      intuitionScore,
      attempt: candidateAttempt,
    });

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

    const updated = await gamesRepo.getDailyTriple(date, deviceId);
    const streak = Math.max(1, computeStreakFromDates(updated.completedDates, date));
    const attempt: DailyTripleAttemptDto = updated.rawEntry
      ? updated.rawEntry.attempt ??
        decodeSummaryFactId(
          updated.rawEntry.factId,
          date,
          Math.max(0, Math.min(100, Number(updated.rawEntry.accuracyPct) || 0)),
          facts,
          streak,
          updated.rawEntry.createdAt
        )
      : candidateAttempt;

    const response = NextResponse.json(
      {
        ok: true,
        date,
        puzzleNumber,
        totalParticipants: Math.max(1, updated.totalParticipants),
        avgIntuition: updated.avgIntuition ?? intuitionScore,
        streak: attempt.streak,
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
