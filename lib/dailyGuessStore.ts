import { computeDailyGuessPercentile, getDailyGuessNumber } from '@/lib/dailyGuess';
import { isValidDeviceId } from '@/lib/dbActions';
import { sanitizeDisplayText } from '@/lib/originPolicy';
import { getGamesRepository } from '@/lib/repositories/factory';

export interface DailyGuessAttemptSummary {
  accuracyPct: number;
  topPct: number;
}

export interface DailyGuessStatsResult {
  date: string;
  puzzleNumber: number;
  totalParticipants: number;
  attempt: DailyGuessAttemptSummary | null;
}

export async function getDailyGuessStats(params: {
  date: string;
  deviceId?: string | null;
}): Promise<DailyGuessStatsResult> {
  const cleanDate = params.date.trim();
  const puzzleNumber = getDailyGuessNumber(cleanDate);
  const cleanDevice = isValidDeviceId(params.deviceId) ? params.deviceId!.trim().slice(0, 128) : null;

  const { attempts } = await getGamesRepository().listDailyGuessAttemptsForDate(cleanDate);
  const accuracies = attempts.map((r) => Math.max(0, Math.min(100, Number(r.accuracyPct) || 0)));
  const mine = cleanDevice ? attempts.find((r) => r.deviceId === cleanDevice) ?? null : null;
  const myAcc = mine ? Math.max(0, Math.min(100, Number(mine.accuracyPct) || 0)) : null;

  return {
    date: cleanDate,
    puzzleNumber,
    totalParticipants: attempts.length,
    attempt:
      myAcc !== null
        ? {
            accuracyPct: myAcc,
            topPct: computeDailyGuessPercentile(myAcc, accuracies),
          }
        : null,
  };
}

export async function submitDailyGuessAttempt(params: {
  date: string;
  factId: string;
  deviceId: string;
  accuracyPct: number;
}): Promise<DailyGuessStatsResult & { accuracyPct: number; topPct: number }> {
  const cleanDate = params.date.trim();
  const cleanFactId = sanitizeDisplayText(params.factId, 120);
  const cleanDevice = params.deviceId.trim().slice(0, 128);
  const accuracyPct = Math.max(0, Math.min(100, Math.round(params.accuracyPct)));

  await getGamesRepository().recordDailyGuessAttempt({
    guessDate: cleanDate,
    factId: cleanFactId,
    deviceId: cleanDevice,
    accuracyPct,
  });

  const stats = await getDailyGuessStats({ date: cleanDate, deviceId: cleanDevice });
  const resolvedAcc = stats.attempt?.accuracyPct ?? accuracyPct;
  const resolvedTop = stats.attempt?.topPct ?? computeDailyGuessPercentile(resolvedAcc, []);

  return {
    ...stats,
    accuracyPct: resolvedAcc,
    topPct: resolvedTop,
    attempt: { accuracyPct: resolvedAcc, topPct: resolvedTop },
  };
}
