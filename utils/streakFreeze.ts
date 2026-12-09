export const MAX_STREAK_FREEZES = 2;
export const FREEZE_XP_INTERVAL = 200;
export const FREEZE_STREAK_MILESTONE = 3;
export const MAX_FROZEN_DATES = 60;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(value: unknown): value is string {
  return typeof value === 'string' && ISO_DATE_RE.test(value.trim());
}

export function sanitizeStreakFreezes(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(MAX_STREAK_FREEZES, Math.floor(value)));
}

export function sanitizeFrozenDates(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const valid = new Set<string>();
  for (const item of value) {
    if (isValidIsoDate(item)) {
      valid.add(item.trim());
    }
  }
  return Array.from(valid).sort().slice(-MAX_FROZEN_DATES);
}

/**
 * Computes exact calendar day difference (toIso - fromIso) using UTC midnight
 * so daylight saving transitions never skew day counts.
 */
export function diffIsoDays(fromIso: string, toIso: string): number {
  if (!isValidIsoDate(fromIso) || !isValidIsoDate(toIso)) return Number.NaN;
  const [y1, m1, d1] = fromIso.split('-').map(Number);
  const [y2, m2, d2] = toIso.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86_400_000);
}

export function shiftIsoDate(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export interface StreakLoadInput {
  streakDays: number;
  lastActiveDate: string;
  today: string;
  hasRealActivity: boolean;
  streakFreezes: number;
  frozenDates: string[];
  lastFreezeUsedDate: string;
}

export interface StreakLoadResult {
  streakDays: number;
  streakFreezes: number;
  frozenDates: string[];
  lastFreezeUsedDate: string;
  freezeConsumed: boolean;
}

/**
 * Resolves a returning learner's streak on load.
 * - Same day or yesterday: keeps streak with no freeze consumed.
 * - 1..MAX_STREAK_FREEZES missed days: automatically consumes one freeze per
 *   unfrozen missed day when enough shields are held (idempotent across reloads).
 * - More missed days than shields (or > MAX_STREAK_FREEZES): resets streak to 0.
 */
export function resolveStreakOnLoad(input: StreakLoadInput): StreakLoadResult {
  const storedStreak = Math.max(0, Math.floor(input.streakDays));
  const freezes = sanitizeStreakFreezes(input.streakFreezes);
  const frozenDates = sanitizeFrozenDates(input.frozenDates);
  const lastFreezeUsedDate = isValidIsoDate(input.lastFreezeUsedDate)
    ? input.lastFreezeUsedDate
    : '';

  if (!input.hasRealActivity || storedStreak <= 0 || !isValidIsoDate(input.lastActiveDate)) {
    return {
      streakDays: 0,
      streakFreezes: freezes,
      frozenDates,
      lastFreezeUsedDate,
      freezeConsumed: false,
    };
  }

  const gapDays = diffIsoDays(input.lastActiveDate, input.today);
  if (!Number.isFinite(gapDays)) {
    return {
      streakDays: 0,
      streakFreezes: freezes,
      frozenDates,
      lastFreezeUsedDate,
      freezeConsumed: false,
    };
  }

  if (gapDays <= 1) {
    return {
      streakDays: storedStreak,
      streakFreezes: freezes,
      frozenDates,
      lastFreezeUsedDate,
      freezeConsumed: false,
    };
  }

  const missedCount = gapDays - 1;
  if (missedCount > MAX_STREAK_FREEZES) {
    return {
      streakDays: 0,
      streakFreezes: freezes,
      frozenDates,
      lastFreezeUsedDate,
      freezeConsumed: false,
    };
  }

  const frozenSet = new Set(frozenDates);
  const newlyFrozen: string[] = [];
  for (let offset = 1; offset <= missedCount; offset += 1) {
    const missedDate = shiftIsoDate(input.lastActiveDate, offset);
    if (!frozenSet.has(missedDate)) {
      newlyFrozen.push(missedDate);
    }
  }

  if (newlyFrozen.length > freezes) {
    return {
      streakDays: 0,
      streakFreezes: freezes,
      frozenDates,
      lastFreezeUsedDate,
      freezeConsumed: false,
    };
  }

  if (newlyFrozen.length === 0) {
    return {
      streakDays: storedStreak,
      streakFreezes: freezes,
      frozenDates,
      lastFreezeUsedDate,
      freezeConsumed: false,
    };
  }

  const nextFrozenDates = sanitizeFrozenDates([...frozenDates, ...newlyFrozen]);
  return {
    streakDays: storedStreak,
    streakFreezes: freezes - newlyFrozen.length,
    frozenDates: nextFrozenDates,
    lastFreezeUsedDate: newlyFrozen[newlyFrozen.length - 1],
    freezeConsumed: true,
  };
}

export interface ActivityStreakInput {
  streakDays: number;
  lastActiveDate?: string;
  today: string;
  streakFreezes: number;
  frozenDates: string[];
  lastFreezeUsedDate?: string;
}

export interface ActivityStreakResult {
  streakDays: number;
  lastActiveDate: string;
  streakFreezes: number;
  frozenDates: string[];
  lastFreezeUsedDate: string;
}

/**
 * Advances a learner's streak on a real XP / discovery action today.
 * Bridges 1..MAX_STREAK_FREEZES missed days using existing frozenDates or
 * available Streak Freezes before incrementing; otherwise restarts at 1.
 */
export function applyActivityStreakWithFreezes(
  input: ActivityStreakInput
): ActivityStreakResult {
  const currentStreak = Math.max(0, Math.floor(input.streakDays));
  const freezes = sanitizeStreakFreezes(input.streakFreezes);
  const frozenDates = sanitizeFrozenDates(input.frozenDates);
  const lastFreezeUsedDate = isValidIsoDate(input.lastFreezeUsedDate)
    ? input.lastFreezeUsedDate
    : '';
  const lastActive = isValidIsoDate(input.lastActiveDate) ? input.lastActiveDate : '';

  if (lastActive === input.today && currentStreak >= 1) {
    return {
      streakDays: currentStreak,
      lastActiveDate: input.today,
      streakFreezes: freezes,
      frozenDates,
      lastFreezeUsedDate,
    };
  }

  if (lastActive === input.today) {
    return {
      streakDays: Math.max(1, currentStreak),
      lastActiveDate: input.today,
      streakFreezes: freezes,
      frozenDates,
      lastFreezeUsedDate,
    };
  }

  if (!lastActive || currentStreak <= 0) {
    return {
      streakDays: 1,
      lastActiveDate: input.today,
      streakFreezes: freezes,
      frozenDates,
      lastFreezeUsedDate,
    };
  }

  const gapDays = diffIsoDays(lastActive, input.today);
  if (gapDays === 1) {
    return {
      streakDays: currentStreak + 1,
      lastActiveDate: input.today,
      streakFreezes: freezes,
      frozenDates,
      lastFreezeUsedDate,
    };
  }

  if (gapDays >= 2 && gapDays - 1 <= MAX_STREAK_FREEZES) {
    const missedCount = gapDays - 1;
    const frozenSet = new Set(frozenDates);
    const newlyFrozen: string[] = [];
    for (let offset = 1; offset <= missedCount; offset += 1) {
      const missedDate = shiftIsoDate(lastActive, offset);
      if (!frozenSet.has(missedDate)) {
        newlyFrozen.push(missedDate);
      }
    }

    if (newlyFrozen.length <= freezes) {
      const nextFrozenDates =
        newlyFrozen.length > 0
          ? sanitizeFrozenDates([...frozenDates, ...newlyFrozen])
          : frozenDates;
      return {
        streakDays: currentStreak + 1,
        lastActiveDate: input.today,
        streakFreezes: freezes - newlyFrozen.length,
        frozenDates: nextFrozenDates,
        lastFreezeUsedDate:
          newlyFrozen.length > 0
            ? newlyFrozen[newlyFrozen.length - 1]
            : lastFreezeUsedDate,
      };
    }
  }

  return {
    streakDays: 1,
    lastActiveDate: input.today,
    streakFreezes: freezes,
    frozenDates,
    lastFreezeUsedDate,
  };
}

export interface FreezeAwardInput {
  prevStreak: number;
  nextStreak: number;
  nextXp: number;
  streakFreezes: number;
  lastFreezeEarnedAtXp: number;
}

export interface FreezeAwardResult {
  streakFreezes: number;
  lastFreezeEarnedAtXp: number;
  earnedCount: number;
}

/**
 * Awards automatic Streak Freezes (capped at MAX_STREAK_FREEZES = 2):
 * - +1 shield when reaching the 3-day active streak milestone (prev < 3 && next >= 3)
 * - +1 shield per 200 XP accumulated since lastFreezeEarnedAtXp
 */
export function applyFreezeAwards(input: FreezeAwardInput): FreezeAwardResult {
  let freezes = sanitizeStreakFreezes(input.streakFreezes);
  const safeXp = Math.max(0, Math.floor(input.nextXp));
  let lastAwardXp =
    typeof input.lastFreezeEarnedAtXp === 'number' && Number.isFinite(input.lastFreezeEarnedAtXp)
      ? Math.max(0, Math.floor(input.lastFreezeEarnedAtXp))
      : 0;

  let earnedCount = 0;

  if (input.prevStreak < FREEZE_STREAK_MILESTONE && input.nextStreak >= FREEZE_STREAK_MILESTONE) {
    if (freezes < MAX_STREAK_FREEZES) {
      freezes += 1;
      earnedCount += 1;
    }
  }

  if (safeXp >= lastAwardXp + FREEZE_XP_INTERVAL) {
    const xpMilestones = Math.floor((safeXp - lastAwardXp) / FREEZE_XP_INTERVAL);
    if (xpMilestones > 0) {
      lastAwardXp += xpMilestones * FREEZE_XP_INTERVAL;
      const room = MAX_STREAK_FREEZES - freezes;
      if (room > 0) {
        const added = Math.min(room, xpMilestones);
        freezes += added;
        earnedCount += added;
      }
    }
  }

  return {
    streakFreezes: freezes,
    lastFreezeEarnedAtXp: lastAwardXp,
    earnedCount,
  };
}

export function getXpUntilNextFreeze(
  streakFreezes: number,
  xp: number,
  lastFreezeEarnedAtXp: number
): number {
  if (sanitizeStreakFreezes(streakFreezes) >= MAX_STREAK_FREEZES) {
    return 0;
  }
  const safeXp = Math.max(0, Math.floor(xp));
  const safeAnchor = Math.max(0, Math.floor(lastFreezeEarnedAtXp));
  const progress = Math.max(0, safeXp - safeAnchor);
  const remainder = progress % FREEZE_XP_INTERVAL;
  return FREEZE_XP_INTERVAL - remainder;
}

/**
 * Calculates consecutive Daily Triple participation streak anchored at `anchorDate`,
 * bridging missed calendar days that appear in `frozenDates` (without adding
 * frozen days to the active streak count).
 */
export function computeStreakFromDates(
  datesDesc: string[],
  anchorDate: string,
  frozenDates?: string[]
): number {
  const dateSet = new Set(datesDesc);
  const frozenSet = new Set(sanitizeFrozenDates(frozenDates));

  let cursor = anchorDate;
  if (!dateSet.has(anchorDate)) {
    cursor = shiftIsoDate(anchorDate, -1);
    let bridged = 0;
    while (!dateSet.has(cursor) && frozenSet.has(cursor) && bridged < MAX_STREAK_FREEZES) {
      cursor = shiftIsoDate(cursor, -1);
      bridged += 1;
    }
    if (!dateSet.has(cursor)) {
      return 0;
    }
  }

  let count = 0;
  let consecutiveFrozen = 0;
  while (true) {
    if (dateSet.has(cursor)) {
      count += 1;
      consecutiveFrozen = 0;
      cursor = shiftIsoDate(cursor, -1);
    } else if (frozenSet.has(cursor) && consecutiveFrozen < MAX_STREAK_FREEZES) {
      consecutiveFrozen += 1;
      cursor = shiftIsoDate(cursor, -1);
    } else {
      break;
    }
  }

  return count;
}
