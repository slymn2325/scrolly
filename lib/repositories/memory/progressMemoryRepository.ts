import {
  deduplicateLeaderboardRows,
  getDailyLookupDates,
  isDuplicateRecentSubmission,
  isValidDeviceId,
  sanitizeCategoryAccuracy,
  sanitizeCategoryWeights,
  sanitizeDateStr,
  sanitizeHandle,
  sanitizeLearningLangs,
  sanitizeNonNegInt,
  sanitizeOptionalLang,
  sanitizeStringArray,
  sanitizeUsername,
  sanitizeVocabNotebook,
} from '@/lib/progress/sanitizers';
import type {
  DbLeaderboardRow,
  MemoryQuizSubmission,
  PersistedProfileDto,
  ProfileUpsertInput,
} from '@/lib/progress/types';
import { consumeXpBudget } from '@/lib/rateLimit';
import type {
  ApplyEventsBatchInput,
  ApplyEventsBatchResult,
  ProgressRepository,
  RecordQuizSubmissionInput,
  WeeklyDigestRecipient,
} from '@/lib/repositories/types';
import type { MemoryAuthStores } from '@/lib/repositories/memory/authMemoryRepository';
import type { AuthUserDto } from '@/types/auth';

declare global {
  var __scrollyMemoryProfiles: Map<string, PersistedProfileDto> | undefined;
  var __scrollyMemoryQuizSubmissions: MemoryQuizSubmission[] | undefined;
}

export interface MemoryProgressStores {
  profilesMap: Map<string, PersistedProfileDto>;
  quizSubmissions: MemoryQuizSubmission[];
  contactMessages: Array<{
    name: string;
    email: string;
    subject: string;
    message: string;
    lang: string;
    createdAt: string;
  }>;
}

export function getGlobalProgressStores(): MemoryProgressStores {
  const contactMessages: MemoryProgressStores['contactMessages'] = [];
  return {
    get profilesMap(): Map<string, PersistedProfileDto> {
      if (!globalThis.__scrollyMemoryProfiles) {
        globalThis.__scrollyMemoryProfiles = new Map<string, PersistedProfileDto>();
      }
      return globalThis.__scrollyMemoryProfiles;
    },
    get quizSubmissions(): MemoryQuizSubmission[] {
      if (!globalThis.__scrollyMemoryQuizSubmissions) {
        globalThis.__scrollyMemoryQuizSubmissions = [];
      }
      return globalThis.__scrollyMemoryQuizSubmissions;
    },
    contactMessages,
  };
}

export function createIsolatedProgressStores(): MemoryProgressStores {
  return {
    profilesMap: new Map<string, PersistedProfileDto>(),
    quizSubmissions: [],
    contactMessages: [],
  };
}

export function createProgressMemoryRepository(
  authStoresRef: { current: MemoryAuthStores | null },
  options?: { isolated?: boolean; stores?: MemoryProgressStores }
): { repo: ProgressRepository; stores: MemoryProgressStores } {
  const stores =
    options?.stores ??
    (options?.isolated ? createIsolatedProgressStores() : getGlobalProgressStores());

  const resolveUserIdForDevice = (deviceId: string): string | null => {
    const authStores = authStoresRef.current;
    if (authStores) {
      const mapped = authStores.deviceToUser.get(deviceId);
      if (mapped) return mapped;
      for (const u of authStores.usersById.values()) {
        const userProg = stores.profilesMap.get(`user:${u.id}`);
        if (
          u.linkedDeviceIds.includes(deviceId) ||
          userProg?.linkedDeviceIds?.includes(deviceId)
        ) {
          return u.id;
        }
      }
    }
    const direct = stores.profilesMap.get(deviceId);
    return direct?.userId ?? null;
  };

  const getCanonicalKey = (deviceId: string, explicitUserId?: string | null): string => {
    const uid = explicitUserId || resolveUserIdForDevice(deviceId);
    return uid ? `user:${uid}` : deviceId;
  };

  const repo: ProgressRepository = {
    mode: 'memory',

    async getProgressByDeviceId(
      deviceId: string
    ): Promise<{ profile: PersistedProfileDto | null; source: 'memory' }> {
      if (!isValidDeviceId(deviceId)) {
        return { profile: null, source: 'memory' };
      }
      const clean = deviceId.trim().slice(0, 128);
      const linkedUserId = resolveUserIdForDevice(clean);
      if (linkedUserId) {
        const canonical = stores.profilesMap.get(`user:${linkedUserId}`);
        if (canonical) {
          return { profile: { ...canonical, deviceId: clean }, source: 'memory' };
        }
      }
      return { profile: stores.profilesMap.get(clean) ?? null, source: 'memory' };
    },

    async getProgressByUserId(
      userId: string
    ): Promise<{ profile: PersistedProfileDto | null; source: 'memory' }> {
      const clean = userId.trim();
      if (!clean) return { profile: null, source: 'memory' };
      return { profile: stores.profilesMap.get(`user:${clean}`) ?? null, source: 'memory' };
    },

    async upsertProgress(input: ProfileUpsertInput): Promise<{
      profile: PersistedProfileDto | null;
      persisted: boolean;
      source: 'memory';
      xpAwarded?: number;
    }> {
      if (!isValidDeviceId(input.deviceId)) {
        return { profile: null, persisted: false, source: 'memory' };
      }
      const cleanDeviceId = input.deviceId.trim().slice(0, 128);
      const resolvedUserId = input.userId || resolveUserIdForDevice(cleanDeviceId) || null;
      const storageKey = resolvedUserId ? `user:${resolvedUserId}` : cleanDeviceId;

      if (resolvedUserId && authStoresRef.current) {
        authStoresRef.current.deviceToUser.set(cleanDeviceId, resolvedUserId);
      }

      const existing =
        stores.profilesMap.get(storageKey) ?? stores.profilesMap.get(cleanDeviceId) ?? null;

      if (input.reset) {
        const cleanProfile: PersistedProfileDto = {
          deviceId: cleanDeviceId,
          userId: resolvedUserId,
          username: sanitizeUsername(input.username),
          handle: sanitizeHandle(input.handle),
          xp: 0,
          weeklyXp: 0,
          dailyBestScore: 0,
          lastDailyQuizDate: '',
          streak: 0,
          lastVisitDate: sanitizeDateStr(input.lastVisitDate),
          seenIds: [],
          favoriteIds: [],
          likedIds: [],
          vocabNotebook: [],
          categoryWeights: {},
          categoryAccuracy: {},
          badges: [],
          linkedDeviceIds: resolvedUserId ? [cleanDeviceId] : [],
          uiLang: sanitizeOptionalLang(input.uiLang) ?? existing?.uiLang ?? null,
          nativeLang: sanitizeOptionalLang(input.nativeLang) ?? existing?.nativeLang ?? null,
          learningLangs: input.learningLangs
            ? sanitizeLearningLangs(input.learningLangs, sanitizeOptionalLang(input.activeTargetLang))
            : existing?.learningLangs ?? ['en'],
          activeTargetLang:
            sanitizeOptionalLang(input.activeTargetLang) ?? existing?.activeTargetLang ?? 'en',
          weeklyDigestOptIn:
            typeof input.weeklyDigestOptIn === 'boolean'
              ? input.weeklyDigestOptIn
              : Boolean(existing?.weeklyDigestOptIn),
          updatedAt: new Date().toISOString(),
        };
        stores.profilesMap.set(storageKey, cleanProfile);
        return { profile: cleanProfile, persisted: false, source: 'memory' };
      }

      const nextActiveTargetLang =
        input.activeTargetLang !== undefined
          ? sanitizeOptionalLang(input.activeTargetLang) ?? existing?.activeTargetLang ?? 'en'
          : existing?.activeTargetLang ?? 'en';

      const incomingSeen =
        input.seenIds !== undefined
          ? sanitizeStringArray(input.seenIds, 2500)
          : existing?.seenIds ?? [];
      const incomingFavs =
        input.favoriteIds !== undefined
          ? sanitizeStringArray(input.favoriteIds, 500)
          : existing?.favoriteIds ?? [];
      const incomingLikes =
        input.likedIds !== undefined
          ? sanitizeStringArray(input.likedIds, 500)
          : existing?.likedIds ?? [];
      const incomingVocab =
        input.vocabNotebook !== undefined
          ? sanitizeVocabNotebook(input.vocabNotebook, 250)
          : existing?.vocabNotebook ?? [];
      const incomingWeights =
        input.categoryWeights !== undefined
          ? sanitizeCategoryWeights(input.categoryWeights)
          : existing?.categoryWeights ?? {};
      const incomingAccuracy =
        input.categoryAccuracy !== undefined
          ? sanitizeCategoryAccuracy(input.categoryAccuracy)
          : existing?.categoryAccuracy ?? {};
      const incomingBadges =
        input.badges !== undefined
          ? sanitizeStringArray(input.badges, 60)
          : existing?.badges ?? [];

      const existingLinked = existing?.linkedDeviceIds ?? [];
      const nextLinked = resolvedUserId
        ? sanitizeStringArray([...existingLinked, cleanDeviceId], 50)
        : existingLinked;

      const merged: PersistedProfileDto = {
        deviceId: cleanDeviceId,
        userId: resolvedUserId,
        username:
          input.username !== undefined && input.username.trim()
            ? sanitizeUsername(input.username)
            : existing?.username || 'Merak Kâşifi',
        handle:
          input.handle !== undefined ? sanitizeHandle(input.handle) : existing?.handle || '',
        xp: existing?.xp ?? 0,
        weeklyXp: existing?.weeklyXp ?? 0,
        dailyBestScore: existing?.dailyBestScore ?? 0,
        lastDailyQuizDate: existing?.lastDailyQuizDate ?? '',
        streak: existing?.streak ?? 0,
        lastVisitDate:
          sanitizeDateStr(input.lastVisitDate) || existing?.lastVisitDate || '',
        seenIds: incomingSeen,
        favoriteIds: incomingFavs,
        likedIds: incomingLikes,
        vocabNotebook: incomingVocab,
        categoryWeights: incomingWeights,
        categoryAccuracy: incomingAccuracy,
        badges: incomingBadges,
        linkedDeviceIds: nextLinked,
        uiLang:
          input.uiLang !== undefined
            ? sanitizeOptionalLang(input.uiLang)
            : existing?.uiLang ?? null,
        nativeLang:
          input.nativeLang !== undefined
            ? sanitizeOptionalLang(input.nativeLang)
            : existing?.nativeLang ?? null,
        learningLangs:
          input.learningLangs !== undefined
            ? sanitizeLearningLangs(input.learningLangs, nextActiveTargetLang)
            : existing?.learningLangs ?? sanitizeLearningLangs(undefined, nextActiveTargetLang),
        activeTargetLang: nextActiveTargetLang,
        weeklyDigestOptIn:
          typeof input.weeklyDigestOptIn === 'boolean'
            ? input.weeklyDigestOptIn
            : Boolean(existing?.weeklyDigestOptIn),
        updatedAt: new Date().toISOString(),
      };

      stores.profilesMap.set(storageKey, merged);
      return { profile: merged, persisted: false, source: 'memory' };
    },

    async saveUserCanonicalProgress(
      user: AuthUserDto,
      linkedGuestId?: string | null,
      options?: { deleteGuestRow?: boolean }
    ): Promise<AuthUserDto> {
      const validGuest =
        linkedGuestId && isValidDeviceId(linkedGuestId) ? linkedGuestId.trim().slice(0, 128) : null;
      const linkedDevices = sanitizeStringArray(
        [...(user.linkedDeviceIds || []), ...(validGuest ? [validGuest] : [])],
        50
      );
      const existingCanonical = stores.profilesMap.get(`user:${user.id}`);
      const existingGuest = validGuest ? stores.profilesMap.get(validGuest) : null;

      const canonicalProfile: PersistedProfileDto = {
        deviceId: validGuest || existingCanonical?.deviceId || linkedDevices[0] || `user-${user.id}`,
        userId: user.id,
        username: user.nickname || existingCanonical?.username || existingGuest?.username || '',
        handle: existingCanonical?.handle || existingGuest?.handle || '',
        xp: user.xp,
        weeklyXp: user.weeklyXp,
        dailyBestScore: user.dailyBestScore,
        lastDailyQuizDate: user.lastDailyQuizDate,
        streak: user.streak,
        lastVisitDate: user.lastVisitDate,
        seenIds: [...user.seenIds],
        favoriteIds: [...user.favoriteIds],
        likedIds: [...user.likedIds],
        vocabNotebook: [...user.vocabNotebook],
        categoryWeights: { ...user.categoryWeights },
        categoryAccuracy: { ...user.categoryAccuracy },
        badges: [...user.badges],
        linkedDeviceIds: linkedDevices,
        uiLang: existingCanonical?.uiLang ?? existingGuest?.uiLang ?? null,
        nativeLang: existingCanonical?.nativeLang ?? existingGuest?.nativeLang ?? null,
        learningLangs: existingCanonical?.learningLangs ?? existingGuest?.learningLangs ?? ['en'],
        activeTargetLang: existingCanonical?.activeTargetLang ?? existingGuest?.activeTargetLang ?? 'en',
        weeklyDigestOptIn:
          existingCanonical?.weeklyDigestOptIn ?? existingGuest?.weeklyDigestOptIn ?? false,
        updatedAt: new Date().toISOString(),
      };

      stores.profilesMap.set(`user:${user.id}`, canonicalProfile);

      if (authStoresRef.current) {
        const updatedUser: AuthUserDto = {
          ...user,
          linkedDeviceIds: linkedDevices,
          updatedAt: canonicalProfile.updatedAt,
        };
        authStoresRef.current.usersById.set(user.id, updatedUser);
        for (const devId of linkedDevices) {
          authStoresRef.current.deviceToUser.set(devId, user.id);
        }
      }

      if (validGuest && options?.deleteGuestRow !== false) {
        stores.profilesMap.delete(validGuest);
      }

      return {
        ...user,
        linkedDeviceIds: linkedDevices,
        updatedAt: canonicalProfile.updatedAt,
      };
    },

    async applyEventsBatch(input: ApplyEventsBatchInput): Promise<ApplyEventsBatchResult> {
      const cleanDeviceId = input.deviceId.trim().slice(0, 128);
      const storageKey = getCanonicalKey(cleanDeviceId, input.userId);
      const resolvedUserId = input.userId || resolveUserIdForDevice(cleanDeviceId) || null;

      let memXpDelta = 0;
      const seenInBatch = new Set<string>();
      const addedLikes: string[] = [];
      const removedLikes: string[] = [];
      const addedSaves: string[] = [];
      const removedSaves: string[] = [];
      const viewedSlugs: string[] = [];
      let latestUsername = '';

      for (const ev of input.events) {
        if (ev.username) latestUsername = ev.username;
        const isKnownSlug = Boolean(ev.fact_slug && input.knownSlugs.has(ev.fact_slug));
        if (!isKnownSlug) continue;

        if (ev.event_type === 'like') {
          addedLikes.push(ev.fact_slug);
          if (!seenInBatch.has(`like:${ev.fact_slug}`)) {
            seenInBatch.add(`like:${ev.fact_slug}`);
            memXpDelta += input.xpWeights.like ?? 0;
          }
        } else if (ev.event_type === 'unlike') {
          removedLikes.push(ev.fact_slug);
        } else if (ev.event_type === 'save') {
          addedSaves.push(ev.fact_slug);
          if (!seenInBatch.has(`save:${ev.fact_slug}`)) {
            seenInBatch.add(`save:${ev.fact_slug}`);
            memXpDelta += input.xpWeights.save ?? 0;
          }
        } else if (ev.event_type === 'unsave') {
          removedSaves.push(ev.fact_slug);
        } else if (ev.event_type === 'view' || ev.event_type === 'card_dwell') {
          viewedSlugs.push(ev.fact_slug);
          if (!seenInBatch.has(`view:${ev.fact_slug}`)) {
            seenInBatch.add(`view:${ev.fact_slug}`);
            memXpDelta += input.xpWeights.view ?? 0;
          }
        } else if (ev.event_type === 'quiz_answer') {
          const shouldAward = ev.rawMeta?.correct === true && ev.rawMeta?.award_xp === true;
          if (shouldAward && !seenInBatch.has(`quiz_answer:${ev.fact_slug}`)) {
            seenInBatch.add(`quiz_answer:${ev.fact_slug}`);
            memXpDelta += input.xpWeights.quiz_answer ?? 0;
          }
        } else if (ev.event_type === 'quick_guess' || ev.event_type === 'guess') {
          if (!seenInBatch.has(`guess:${ev.fact_slug}`)) {
            seenInBatch.add(`guess:${ev.fact_slug}`);
            const rawAward = Number(ev.rawMeta?.xp_awarded);
            const guessXp =
              Number.isFinite(rawAward) && rawAward >= 0
                ? Math.min(20, Math.floor(rawAward))
                : input.xpWeights.quick_guess ?? 15;
            memXpDelta += guessXp;
          }
        } else if (ev.event_type !== 'profile_sync' && ev.event_type !== 'expand') {
          const key = `${ev.event_type}:${ev.fact_slug}`;
          if (!input.xpOnceTypes.has(ev.event_type) || !seenInBatch.has(key)) {
            seenInBatch.add(key);
            memXpDelta += input.xpWeights[ev.event_type] ?? 0;
          }
        }
      }

      const boundedXp = Math.min(
        input.maxXpPerBatch,
        input.consumeXpBudgetFn(resolvedUserId || cleanDeviceId, memXpDelta)
      );

      const existing = stores.profilesMap.get(storageKey);
      const removedLikeSet = new Set(removedLikes);
      const likedSet = new Set((existing?.likedIds ?? []).filter((id) => !removedLikeSet.has(id)));
      for (const s of addedLikes) if (!removedLikeSet.has(s)) likedSet.add(s);

      const removedSaveSet = new Set(removedSaves);
      const favSet = new Set((existing?.favoriteIds ?? []).filter((id) => !removedSaveSet.has(id)));
      for (const s of addedSaves) if (!removedSaveSet.has(s)) favSet.add(s);

      const seenSet = new Set(existing?.seenIds ?? []);
      for (const s of viewedSlugs) seenSet.add(s);

      const today = new Date().toISOString().slice(0, 10);
      const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
      let nextStreak = existing?.streak ?? 0;
      if (boundedXp > 0) {
        const lastVisit = existing?.lastVisitDate || '';
        if (lastVisit === today) {
          nextStreak = Math.max(nextStreak, 1);
        } else if (lastVisit === yesterday) {
          nextStreak = nextStreak + 1;
        } else {
          nextStreak = 1;
        }
      }

      const nextProfile: PersistedProfileDto = {
        deviceId: existing?.deviceId || cleanDeviceId,
        userId: resolvedUserId,
        username: latestUsername ? sanitizeUsername(latestUsername) : existing?.username || 'Merak Kâşifi',
        handle: existing?.handle || '',
        xp: (existing?.xp ?? 0) + boundedXp,
        weeklyXp: (existing?.weeklyXp ?? 0) + boundedXp,
        dailyBestScore: existing?.dailyBestScore ?? 0,
        lastDailyQuizDate: existing?.lastDailyQuizDate ?? '',
        streak: nextStreak,
        lastVisitDate: boundedXp > 0 ? today : existing?.lastVisitDate || '',
        seenIds: Array.from(seenSet).slice(-2500),
        favoriteIds: Array.from(favSet).slice(0, 500),
        likedIds: Array.from(likedSet).slice(0, 500),
        vocabNotebook: existing?.vocabNotebook ?? [],
        categoryWeights: existing?.categoryWeights ?? {},
        categoryAccuracy: existing?.categoryAccuracy ?? {},
        badges: existing?.badges ?? [],
        linkedDeviceIds: resolvedUserId
          ? sanitizeStringArray([...(existing?.linkedDeviceIds ?? []), cleanDeviceId], 50)
          : existing?.linkedDeviceIds ?? [],
        uiLang: existing?.uiLang ?? null,
        nativeLang: existing?.nativeLang ?? null,
        learningLangs: existing?.learningLangs ?? ['en'],
        activeTargetLang: existing?.activeTargetLang ?? 'en',
        weeklyDigestOptIn: existing?.weeklyDigestOptIn ?? false,
        updatedAt: new Date().toISOString(),
      };

      stores.profilesMap.set(storageKey, nextProfile);

      return { inserted: input.events.length, xpAwarded: boundedXp, source: 'memory' };
    },

    async getLeaderboardRows(
      mode: 'daily' | 'weekly' | 'all',
      limit = 25,
      clientDate?: string
    ): Promise<{ rows: DbLeaderboardRow[]; source: 'memory' }> {
      const safeLimit = Math.min(50, Math.max(5, Math.floor(limit)));
      const lookupDates = getDailyLookupDates(clientDate);
      const lookupDateSet = new Set(lookupDates);
      const profiles = Array.from(stores.profilesMap.values());
      const submissions = stores.quizSubmissions;

      if (mode === 'daily') {
        const bestByActor = new Map<string, DbLeaderboardRow>();

        for (const sub of submissions) {
          if (sub.mode !== 'daily' || !lookupDateSet.has(sub.quizDate)) continue;
          const uid = resolveUserIdForDevice(sub.deviceId);
          const prof = uid ? stores.profilesMap.get(`user:${uid}`) : stores.profilesMap.get(sub.deviceId);
          const actorKey = uid ? `u:${uid}` : `d:${sub.deviceId}`;
          const prev = bestByActor.get(actorKey);
          if (!prev || sub.score > prev.score) {
            bestByActor.set(actorKey, {
              deviceId: sub.deviceId,
              userId: uid,
              username: prof?.username || sub.username || 'Merak Kâşifi',
              handle: prof?.handle || '',
              score: sub.score,
              xp: prof?.xp ?? 0,
              weeklyXp: prof?.weeklyXp ?? 0,
              streak: prof?.streak ?? 0,
              updatedAt: new Date(sub.createdAtMs).toISOString(),
            });
          }
        }

        for (const p of profiles) {
          if (lookupDateSet.has(p.lastDailyQuizDate) && p.dailyBestScore > 0) {
            const actorKey = p.userId ? `u:${p.userId}` : `d:${p.deviceId}`;
            const prev = bestByActor.get(actorKey);
            if (!prev || p.dailyBestScore > prev.score) {
              bestByActor.set(actorKey, {
                deviceId: p.deviceId,
                userId: p.userId ?? null,
                username: p.username || 'Merak Kâşifi',
                handle: p.handle || '',
                score: p.dailyBestScore,
                xp: p.xp,
                weeklyXp: p.weeklyXp,
                streak: p.streak,
                updatedAt: p.updatedAt,
              });
            }
          }
        }

        const rows = deduplicateLeaderboardRows(Array.from(bestByActor.values()))
          .sort((a, b) => b.score - a.score || b.xp - a.xp)
          .slice(0, safeLimit);

        return { rows, source: 'memory' };
      }

      if (mode === 'weekly') {
        const rows = deduplicateLeaderboardRows(
          profiles
            .filter((p) => p.weeklyXp > 0 || p.xp > 0)
            .map((p) => ({
              deviceId: p.deviceId,
              userId: p.userId ?? null,
              username: p.username || 'Merak Kâşifi',
              handle: p.handle || '',
              score: p.weeklyXp > 0 ? p.weeklyXp : p.xp,
              xp: p.xp,
              weeklyXp: p.weeklyXp,
              streak: p.streak,
              updatedAt: p.updatedAt,
            }))
        )
          .sort((a, b) => b.score - a.score || b.xp - a.xp)
          .slice(0, safeLimit);
        return { rows, source: 'memory' };
      }

      const rows = deduplicateLeaderboardRows(
        profiles
          .filter((p) => p.xp > 0)
          .map((p) => ({
            deviceId: p.deviceId,
            userId: p.userId ?? null,
            username: p.username || 'Merak Kâşifi',
            handle: p.handle || '',
            score: p.xp,
            xp: p.xp,
            weeklyXp: p.weeklyXp,
            streak: p.streak,
            updatedAt: p.updatedAt,
          }))
      )
        .sort((a, b) => b.score - a.score)
        .slice(0, safeLimit);
      return { rows, source: 'memory' };
    },

    async recordQuizSubmission(input: RecordQuizSubmissionInput): Promise<{
      persisted: boolean;
      xpAwarded: number;
      safeScore: number;
      source: 'memory';
    }> {
      if (!isValidDeviceId(input.deviceId)) {
        return { persisted: false, xpAwarded: 0, safeScore: 0, source: 'memory' };
      }
      const cleanDeviceId = input.deviceId.trim().slice(0, 128);
      const resolvedUserId = input.userId || resolveUserIdForDevice(cleanDeviceId) || null;
      const storageKey = resolvedUserId ? `user:${resolvedUserId}` : cleanDeviceId;

      const cleanTotal = sanitizeNonNegInt(input.totalQuestions, 5, 25);
      const cleanCorrect = Math.min(cleanTotal, sanitizeNonNegInt(input.correctCount, 0, 25));
      const maxTheoreticalScore =
        input.mode === 'daily'
          ? Math.max(120, cleanCorrect * 140)
          : input.mode === 'weekly'
            ? Math.max(120, cleanCorrect * 140)
            : input.mode === 'memory'
              ? Math.max(80, cleanCorrect * 120)
              : Math.max(100, cleanCorrect * 130);
      const rawScore = sanitizeNonNegInt(input.score, 0, 50_000);
      const safeScore = Math.min(rawScore, maxTheoreticalScore);
      const safeUsername = sanitizeUsername(input.username);
      const safeQuizDate = sanitizeDateStr(input.quizDate) || new Date().toISOString().slice(0, 10);

      const dedupeKey = `${cleanDeviceId}:${input.mode}:${safeQuizDate}:${safeScore}:${cleanCorrect}`;
      if (isDuplicateRecentSubmission(dedupeKey, 8_000)) {
        return { persisted: false, xpAwarded: 0, safeScore, source: 'memory' };
      }

      const rawXp =
        input.mode === 'daily'
          ? Math.min(90, Math.round(safeScore * 0.25))
          : Math.min(75, Math.round(safeScore * 0.2));

      const alreadySubmittedDaily =
        input.mode === 'daily' &&
        stores.quizSubmissions.some(
          (s) => s.deviceId === cleanDeviceId && s.mode === 'daily' && s.quizDate === safeQuizDate
        );

      const xpAwarded = alreadySubmittedDaily
        ? 0
        : consumeXpBudget(resolvedUserId || cleanDeviceId, rawXp);

      if (!alreadySubmittedDaily) {
        stores.quizSubmissions.push({
          deviceId: cleanDeviceId,
          username: safeUsername,
          mode: input.mode,
          score: safeScore,
          correctCount: cleanCorrect,
          totalQuestions: cleanTotal,
          quizDate: safeQuizDate,
          createdAtMs: Date.now(),
        });
      }

      const existing = stores.profilesMap.get(storageKey);
      const nextDailyBest =
        input.mode === 'daily'
          ? existing?.lastDailyQuizDate === safeQuizDate
            ? Math.max(existing.dailyBestScore, safeScore)
            : safeScore
          : existing?.dailyBestScore ?? 0;

      const updated: PersistedProfileDto = {
        deviceId: existing?.deviceId || cleanDeviceId,
        userId: resolvedUserId,
        username: safeUsername || existing?.username || 'Merak Kâşifi',
        handle: existing?.handle || '',
        xp: (existing?.xp ?? 0) + xpAwarded,
        weeklyXp: (existing?.weeklyXp ?? 0) + xpAwarded,
        dailyBestScore: nextDailyBest,
        lastDailyQuizDate:
          input.mode === 'daily' ? safeQuizDate : existing?.lastDailyQuizDate ?? '',
        streak: existing?.streak ?? 0,
        lastVisitDate: existing?.lastVisitDate ?? '',
        seenIds: existing?.seenIds ?? [],
        favoriteIds: existing?.favoriteIds ?? [],
        likedIds: existing?.likedIds ?? [],
        vocabNotebook: existing?.vocabNotebook ?? [],
        categoryWeights: existing?.categoryWeights ?? {},
        categoryAccuracy: existing?.categoryAccuracy ?? {},
        badges: existing?.badges ?? [],
        linkedDeviceIds: resolvedUserId
          ? sanitizeStringArray([...(existing?.linkedDeviceIds ?? []), cleanDeviceId], 50)
          : existing?.linkedDeviceIds ?? [],
        uiLang: existing?.uiLang ?? null,
        nativeLang: existing?.nativeLang ?? null,
        learningLangs: existing?.learningLangs ?? ['en'],
        activeTargetLang: existing?.activeTargetLang ?? 'en',
        weeklyDigestOptIn: existing?.weeklyDigestOptIn ?? false,
        updatedAt: new Date().toISOString(),
      };
      stores.profilesMap.set(storageKey, updated);

      return { persisted: false, xpAwarded, safeScore, source: 'memory' };
    },

    async saveContactMessage(input): Promise<boolean> {
      stores.contactMessages.push({ ...input, createdAt: new Date().toISOString() });
      return false;
    },

    async listWeeklyDigestRecipients(): Promise<WeeklyDigestRecipient[]> {
      return [];
    },

    async markWeeklyDigestSent(): Promise<void> {
      // No-op in memory mode
    },
  };

  return { repo, stores };
}
