import type { FeedFactCard } from '@/lib/factProjection';
import type { FactCard } from '@/types/fact';
import { pickSeededFacts } from '@/utils/seededRandom';
import { dailyPuzzleNumber } from '@/utils/viralShare';

export interface DailyTripleBundle {
  date: string;
  puzzleNumber: number;
  facts: (FeedFactCard | FactCard)[];
}

export function isValidDailyTripleFact(fact: FeedFactCard | FactCard): boolean {
  const trVal = fact.tr?.guessChallenge?.correctValue;
  const enVal = fact.en?.guessChallenge?.correctValue;
  return (
    fact.tr?.guessChallenge?.type === 'slider' &&
    fact.en?.guessChallenge?.type === 'slider' &&
    typeof trVal === 'number' &&
    Number.isFinite(trVal) &&
    typeof enVal === 'number' &&
    Number.isFinite(enVal)
  );
}

export function getUtcTodayIso(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function getDailyTriplePuzzleNumber(utcDate: string): number {
  return Math.max(1, dailyPuzzleNumber(utcDate));
}

export function selectDailyTripleFactsFromPool<T extends FeedFactCard | FactCard>(
  pool: T[],
  utcDate: string
): T[] {
  const validPool = pool.filter(isValidDailyTripleFact);
  if (validPool.length <= 3) return validPool;

  const candidates = pickSeededFacts(
    validPool,
    Math.min(12, validPool.length),
    `daily-triple-${utcDate}`
  );
  const picked: T[] = [];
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
