import { randomUUID } from 'node:crypto';
import { normalizeEmail } from '@/lib/auth/crypto';
import { sanitizeDisplayText } from '@/lib/originPolicy';
import {
  isValidDeviceId,
  sanitizeCategoryAccuracy,
  sanitizeCategoryWeights,
  sanitizeDateStr,
  sanitizeNonNegInt,
  sanitizeStringArray,
  sanitizeVocabNotebook,
} from '@/lib/progress/sanitizers';
import type { PersistedProfileDto } from '@/lib/progress/types';
import type { AccountProgressSummary, AuthUserDto, LocalMemorySnapshot } from '@/types/auth';
import type { SavedVocabularyEntry } from '@/types/vocabulary';

const GENERIC_NICKNAME_PATTERN =
  /^(?:merak\s+k[aâ]şifi|meraklı\s+k[aâ]şif|curiosity\s+explorer|k[aâ]şif|explorer)(?:\s*#\s*\d+)?$/i;

export interface GuestExtraSignals {
  likedSlugs: string[];
  dailyBestScore: number;
  dailyQuizDate: string;
}

export function isGenericNickname(name: string): boolean {
  const clean = name.trim();
  if (!clean) return true;
  return GENERIC_NICKNAME_PATTERN.test(clean);
}

export function pickPreferredNickname(...candidates: Array<string | undefined | null>): string {
  const cleaned = candidates
    .map((c) => (typeof c === 'string' ? sanitizeDisplayText(c, 28) : ''))
    .filter(Boolean);
  const custom = cleaned.find((c) => !isGenericNickname(c));
  if (custom) return custom;
  return cleaned[0] || '';
}

export function normalizeBadgeList(raw: unknown): string[] {
  const items = sanitizeStringArray(raw, 60).map((b) =>
    b === 'weird_records' ? 'records' : b
  );
  return Array.from(new Set(items));
}

export function mergeCategoryWeights(
  ...maps: Array<Record<string, number> | undefined>
): Record<string, number> {
  const merged: Record<string, number> = {};
  for (const rawMap of maps) {
    const clean = sanitizeCategoryWeights(rawMap);
    for (const [k, v] of Object.entries(clean)) {
      merged[k] = Math.max(merged[k] ?? 0, v);
    }
  }
  return merged;
}

export function mergeCategoryAccuracy(
  ...maps: Array<Record<string, { attempts: number; totalPct: number }> | undefined>
): Record<string, { attempts: number; totalPct: number }> {
  const merged: Record<string, { attempts: number; totalPct: number }> = {};
  for (const rawMap of maps) {
    const clean = sanitizeCategoryAccuracy(rawMap);
    for (const [k, v] of Object.entries(clean)) {
      const existing = merged[k];
      if (
        !existing ||
        v.attempts > existing.attempts ||
        (v.attempts === existing.attempts && v.totalPct > existing.totalPct)
      ) {
        merged[k] = v;
      }
    }
  }
  return merged;
}

export function resolveMergedDailyBest(
  candidates: Array<{ date: string; score: number }>
): { lastDailyQuizDate: string; dailyBestScore: number } {
  let bestDate = '';
  let bestScore = 0;

  for (const item of candidates) {
    const cleanDate = sanitizeDateStr(item.date);
    const cleanScore = sanitizeNonNegInt(item.score, 0, 50_000);
    if (!cleanDate) continue;
    if (!bestDate || cleanDate > bestDate) {
      bestDate = cleanDate;
      bestScore = cleanScore;
    } else if (cleanDate === bestDate) {
      bestScore = Math.max(bestScore, cleanScore);
    }
  }

  return { lastDailyQuizDate: bestDate, dailyBestScore: bestScore };
}

export function resolveLatestDateStr(...dates: Array<string | undefined>): string {
  let latest = '';
  for (const d of dates) {
    const clean = sanitizeDateStr(d);
    if (clean && (!latest || clean > latest)) {
      latest = clean;
    }
  }
  return latest;
}

export function createZeroStartUserRecord(email: string, id = randomUUID()): AuthUserDto {
  const nowIso = new Date().toISOString();
  return {
    id,
    email: normalizeEmail(email),
    plan: 'starter',
    nickname: '',
    xp: 0,
    weeklyXp: 0,
    dailyBestScore: 0,
    lastDailyQuizDate: '',
    streak: 0,
    lastVisitDate: '',
    seenIds: [],
    favoriteIds: [],
    likedIds: [],
    vocabNotebook: [],
    categoryWeights: {},
    categoryAccuracy: {},
    badges: [],
    linkedDeviceIds: [],
    guestMergedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function hasAccountProgress(user: AuthUserDto): boolean {
  return (
    user.xp > 0 ||
    user.streak > 0 ||
    user.dailyBestScore > 0 ||
    user.seenIds.length > 0 ||
    user.favoriteIds.length > 0 ||
    user.likedIds.length > 0 ||
    user.vocabNotebook.length > 0 ||
    user.badges.length > 0
  );
}

export function hasGuestProgress(
  guestProfile: PersistedProfileDto | null,
  guestExtra: GuestExtraSignals,
  localSnapshot?: LocalMemorySnapshot
): boolean {
  const snap = localSnapshot ?? {};
  return Boolean(
    (guestProfile?.xp ?? 0) > 0 ||
      (guestProfile?.streak ?? 0) > 0 ||
      (guestProfile?.dailyBestScore ?? 0) > 0 ||
      guestExtra.dailyBestScore > 0 ||
      guestExtra.likedSlugs.length > 0 ||
      (guestProfile?.seenIds.length ?? 0) > 0 ||
      (guestProfile?.favoriteIds.length ?? 0) > 0 ||
      (guestProfile?.likedIds.length ?? 0) > 0 ||
      (guestProfile?.vocabNotebook.length ?? 0) > 0 ||
      (Array.isArray(snap.seenIds) && snap.seenIds.length > 0) ||
      (Array.isArray(snap.favoriteIds) && snap.favoriteIds.length > 0) ||
      (Array.isArray(snap.likedIds) && snap.likedIds.length > 0) ||
      (Array.isArray(snap.vocabNotebook) && snap.vocabNotebook.length > 0)
  );
}

export function buildProgressSummaryFromUser(user: AuthUserDto): AccountProgressSummary {
  return {
    nickname: user.nickname || 'Merak Kâşifi',
    xp: user.xp,
    streak: user.streak,
    savedCount: user.favoriteIds.length + user.vocabNotebook.length,
  };
}

export function buildProgressSummaryFromGuest(
  guestProfile: PersistedProfileDto | null,
  guestExtra: GuestExtraSignals,
  localSnapshot?: LocalMemorySnapshot
): AccountProgressSummary {
  const snap = localSnapshot ?? {};
  const favs = sanitizeStringArray(
    [...(guestProfile?.favoriteIds ?? []), ...(Array.isArray(snap.favoriteIds) ? snap.favoriteIds : [])],
    500
  );
  const vocab = sanitizeVocabNotebook(
    [...(guestProfile?.vocabNotebook ?? []), ...(Array.isArray(snap.vocabNotebook) ? snap.vocabNotebook : [])],
    250
  );

  return {
    nickname: guestProfile?.username || (typeof snap.nickname === 'string' ? snap.nickname : '') || 'Merak Kâşifi',
    xp: Math.max(0, guestProfile?.xp ?? 0),
    streak: Math.max(0, guestProfile?.streak ?? 0),
    savedCount: favs.length + vocab.length,
  };
}

export function mergeUserProgress(
  base: AuthUserDto,
  guestProfile: PersistedProfileDto | null,
  guestExtra: GuestExtraSignals,
  guestId?: string,
  localSnapshot?: LocalMemorySnapshot,
  options?: { trustedDailyBestScore?: boolean; addUnlinkedDeviceXp?: boolean }
): AuthUserDto {
  const snap = localSnapshot ?? {};
  const cleanGuestId = isValidDeviceId(guestId) ? guestId.trim().slice(0, 128) : null;
  const isNewDeviceForAccount = Boolean(
    cleanGuestId && !base.linkedDeviceIds.includes(cleanGuestId)
  );

  const mergedDaily = resolveMergedDailyBest([
    { date: base.lastDailyQuizDate, score: base.dailyBestScore },
    { date: guestProfile?.lastDailyQuizDate ?? '', score: guestProfile?.dailyBestScore ?? 0 },
    { date: guestExtra.dailyQuizDate, score: guestExtra.dailyBestScore },
    ...(options?.trustedDailyBestScore
      ? [{ date: snap.lastDailyQuizDate ?? '', score: snap.dailyBestScore ?? 0 }]
      : []),
  ]);

  const mergedSeen = sanitizeStringArray(
    [
      ...base.seenIds,
      ...(guestProfile?.seenIds ?? []),
      ...(Array.isArray(snap.seenIds) ? snap.seenIds : []),
    ],
    2500
  );

  const mergedFavorites = sanitizeStringArray(
    [
      ...base.favoriteIds,
      ...(guestProfile?.favoriteIds ?? []),
      ...(Array.isArray(snap.favoriteIds) ? snap.favoriteIds : []),
    ],
    500
  );

  const mergedLiked = sanitizeStringArray(
    [
      ...base.likedIds,
      ...(guestProfile?.likedIds ?? []),
      ...guestExtra.likedSlugs,
      ...(Array.isArray(snap.likedIds) ? snap.likedIds : []),
    ],
    500
  );

  const mergedVocab: SavedVocabularyEntry[] = sanitizeVocabNotebook(
    [
      ...base.vocabNotebook,
      ...(guestProfile?.vocabNotebook ?? []),
      ...(Array.isArray(snap.vocabNotebook) ? snap.vocabNotebook : []),
    ],
    250
  );

  const mergedBadges = normalizeBadgeList([
    ...base.badges,
    ...(guestProfile?.badges ?? []),
    ...(Array.isArray(snap.badges) ? snap.badges : []),
  ]);

  const mergedDeviceIds = sanitizeStringArray(
    [...base.linkedDeviceIds, ...(cleanGuestId ? [cleanGuestId] : [])],
    50
  );

  const verifiedGuestXp = Math.max(0, guestProfile?.xp ?? 0);
  const verifiedGuestWeeklyXp = Math.max(0, guestProfile?.weeklyXp ?? 0);
  const mergedXp =
    options?.addUnlinkedDeviceXp && isNewDeviceForAccount && base.xp > 0 && verifiedGuestXp > 0
      ? base.xp + verifiedGuestXp
      : Math.max(base.xp, verifiedGuestXp);
  const mergedWeeklyXp =
    options?.addUnlinkedDeviceXp && isNewDeviceForAccount && base.weeklyXp > 0 && verifiedGuestWeeklyXp > 0
      ? base.weeklyXp + verifiedGuestWeeklyXp
      : Math.max(base.weeklyXp, verifiedGuestWeeklyXp);
  const mergedStreak = Math.max(0, base.streak, guestProfile?.streak ?? 0);

  return {
    ...base,
    nickname: pickPreferredNickname(base.nickname, snap.nickname, guestProfile?.username),
    xp: mergedXp,
    weeklyXp: mergedWeeklyXp,
    dailyBestScore: mergedDaily.dailyBestScore,
    lastDailyQuizDate: mergedDaily.lastDailyQuizDate,
    streak: mergedStreak,
    lastVisitDate: resolveLatestDateStr(
      base.lastVisitDate,
      guestProfile?.lastVisitDate,
      snap.lastVisitDate
    ),
    seenIds: mergedSeen,
    favoriteIds: mergedFavorites,
    likedIds: mergedLiked,
    vocabNotebook: mergedVocab,
    categoryWeights: mergeCategoryWeights(
      base.categoryWeights,
      guestProfile?.categoryWeights,
      snap.categoryWeights
    ),
    categoryAccuracy: mergeCategoryAccuracy(
      base.categoryAccuracy,
      guestProfile?.categoryAccuracy,
      snap.categoryAccuracy
    ),
    badges: mergedBadges,
    linkedDeviceIds: mergedDeviceIds,
    updatedAt: new Date().toISOString(),
  };
}
