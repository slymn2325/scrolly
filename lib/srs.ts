export type SrsItemType = 'fact' | 'vocab';

export type SrsReviewGrade = 'again' | 'hard' | 'good' | 'easy';

export interface SrsCardState {
  itemType: SrsItemType;
  itemId: string;
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  nextReviewAt: string;
  lastReviewedAt: string | null;
  createdAt?: string;
}

/** Fixed early-stage SM-2 interval ladder (days): 1 -> 3 -> 7 -> 21. */
export const SRS_INTERVAL_LADDER = [1, 3, 7, 21] as const;

const DAY_MS = 24 * 60 * 60 * 1000;

export function normalizeSrsItemType(raw: unknown): SrsItemType {
  const clean = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (clean === 'vocab' || clean === 'vocabulary' || clean === 'word') {
    return 'vocab';
  }
  return 'fact';
}

export function gradeToQuality(gradeOrQuality: SrsReviewGrade | number): number {
  if (typeof gradeOrQuality === 'number' && Number.isFinite(gradeOrQuality)) {
    return Math.max(0, Math.min(5, Math.round(gradeOrQuality)));
  }
  switch (gradeOrQuality) {
    case 'again':
      return 1;
    case 'hard':
      return 3;
    case 'good':
      return 4;
    case 'easy':
      return 5;
    default:
      return 4;
  }
}

/**
 * Computes the next SM-2 spaced-repetition schedule using the 1 -> 3 -> 7 -> 21 day ladder
 * before transitioning to ease-factor multiplied intervals for mature cards.
 */
export function computeSm2NextState(
  prev: Partial<SrsCardState> | null | undefined,
  qualityOrGrade: number | SrsReviewGrade,
  now = new Date()
): SrsCardState {
  const quality = gradeToQuality(qualityOrGrade);
  const itemType = normalizeSrsItemType(prev?.itemType);
  const itemId = typeof prev?.itemId === 'string' ? prev.itemId.trim() : '';

  const prevEf =
    typeof prev?.easeFactor === 'number' && Number.isFinite(prev.easeFactor)
      ? Math.max(1.3, prev.easeFactor)
      : 2.5;
  const prevReps =
    typeof prev?.repetitions === 'number' &&
    Number.isFinite(prev.repetitions) &&
    prev.repetitions > 0
      ? Math.floor(prev.repetitions)
      : 0;
  const prevInterval =
    typeof prev?.intervalDays === 'number' &&
    Number.isFinite(prev.intervalDays) &&
    prev.intervalDays > 0
      ? Math.floor(prev.intervalDays)
      : 1;

  const nextEf = Math.max(
    1.3,
    Number((prevEf + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02))).toFixed(2))
  );

  let nextReps: number;
  let nextIntervalDays: number;

  if (quality < 3) {
    nextReps = 0;
    nextIntervalDays = SRS_INTERVAL_LADDER[0];
  } else {
    if (prevReps < SRS_INTERVAL_LADDER.length) {
      nextIntervalDays = SRS_INTERVAL_LADDER[prevReps];
    } else {
      nextIntervalDays = Math.max(21, Math.round(prevInterval * nextEf));
    }
    nextReps = prevReps + 1;
  }

  const nowIso = now.toISOString();
  const nextReviewAt = new Date(now.getTime() + nextIntervalDays * DAY_MS).toISOString();

  return {
    itemType,
    itemId,
    easeFactor: nextEf,
    intervalDays: nextIntervalDays,
    repetitions: nextReps,
    nextReviewAt,
    lastReviewedAt: nowIso,
    createdAt: prev?.createdAt || nowIso,
  };
}

export function isSrsItemDue(item: Pick<SrsCardState, 'nextReviewAt'>, now = new Date()): boolean {
  const ts = Date.parse(item.nextReviewAt);
  if (!Number.isFinite(ts)) return true;
  return ts <= now.getTime();
}
