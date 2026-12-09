import { randomUUID } from 'node:crypto';
import { canonicalizeEmail, normalizeEmail } from '@/lib/auth/crypto';
import {
  createZeroStartUserRecord,
  mergeUserProgress,
  type GuestExtraSignals,
} from '@/lib/auth/mergeProgress';
import { isValidDeviceId, sanitizeStringArray } from '@/lib/progress/sanitizers';
import type { PersistedProfileDto } from '@/lib/progress/types';
import type {
  AtomicGuestMergeInput,
  AuthRepository,
  OtpChallengeInput,
  OtpRateLimitStatus,
  OtpRecord,
  PendingMergeMeta,
  PendingMergeSessionRecord,
} from '@/lib/repositories/types';
import type { AccountPlan, AuthUserDto, GuestMergeMode } from '@/types/auth';

export interface MemorySessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAtMs: number;
  lastSeenAtMs: number;
  createdAtMs: number;
  pendingMergeGuestId?: string | null;
  pendingMergeMeta?: PendingMergeMeta | null;
}

export interface MemoryGuestMergeRecord {
  userId: string;
  guestDeviceId: string;
  mode: GuestMergeMode;
  completedAtMs: number;
}

declare global {
  var __scrollyMemoryUsersById: Map<string, AuthUserDto> | undefined;
  var __scrollyMemoryUserIdByEmail: Map<string, string> | undefined;
  var __scrollyMemorySessionsByHash: Map<string, MemorySessionRecord> | undefined;
  var __scrollyMemoryGuestMerges: Map<string, MemoryGuestMergeRecord> | undefined;
  var __scrollyMemoryOtps: OtpRecord[] | undefined;
  var __scrollyMemoryUserActiveDate: Map<string, string> | undefined;
}

export interface MemoryAuthStores {
  usersById: Map<string, AuthUserDto>;
  userIdByEmail: Map<string, string>;
  sessionsByHash: Map<string, MemorySessionRecord>;
  guestMerges: Map<string, MemoryGuestMergeRecord>;
  otps: OtpRecord[];
  userActiveDate: Map<string, string>;
  deviceToUser: Map<string, string>;
  profilesMap: Map<string, PersistedProfileDto>;
}

function normalizePlan(raw: unknown): AccountPlan {
  return raw === 'pro' ? 'pro' : 'starter';
}

function getGlobalAuthStores(
  getProfilesMap: () => Map<string, PersistedProfileDto>
): MemoryAuthStores {
  let lastUsersMapRef: Map<string, AuthUserDto> | undefined;
  let deviceToUser = new Map<string, string>();
  return {
    get usersById(): Map<string, AuthUserDto> {
      if (!globalThis.__scrollyMemoryUsersById) {
        globalThis.__scrollyMemoryUsersById = new Map<string, AuthUserDto>();
      }
      if (lastUsersMapRef !== globalThis.__scrollyMemoryUsersById) {
        lastUsersMapRef = globalThis.__scrollyMemoryUsersById;
        deviceToUser = new Map<string, string>();
      }
      return globalThis.__scrollyMemoryUsersById;
    },
    get userIdByEmail(): Map<string, string> {
      if (!globalThis.__scrollyMemoryUserIdByEmail) {
        globalThis.__scrollyMemoryUserIdByEmail = new Map<string, string>();
      }
      return globalThis.__scrollyMemoryUserIdByEmail;
    },
    get sessionsByHash(): Map<string, MemorySessionRecord> {
      if (!globalThis.__scrollyMemorySessionsByHash) {
        globalThis.__scrollyMemorySessionsByHash = new Map<string, MemorySessionRecord>();
      }
      return globalThis.__scrollyMemorySessionsByHash;
    },
    get guestMerges(): Map<string, MemoryGuestMergeRecord> {
      if (!globalThis.__scrollyMemoryGuestMerges) {
        globalThis.__scrollyMemoryGuestMerges = new Map<string, MemoryGuestMergeRecord>();
      }
      return globalThis.__scrollyMemoryGuestMerges;
    },
    get otps(): OtpRecord[] {
      if (!globalThis.__scrollyMemoryOtps) {
        globalThis.__scrollyMemoryOtps = [];
      }
      return globalThis.__scrollyMemoryOtps;
    },
    get userActiveDate(): Map<string, string> {
      if (!globalThis.__scrollyMemoryUserActiveDate) {
        globalThis.__scrollyMemoryUserActiveDate = new Map<string, string>();
      }
      return globalThis.__scrollyMemoryUserActiveDate;
    },
    get deviceToUser(): Map<string, string> {
      // Touch usersById first so resetting __scrollyMemoryUsersById also resets deviceToUser
      void this.usersById;
      return deviceToUser;
    },
    get profilesMap(): Map<string, PersistedProfileDto> {
      return getProfilesMap();
    },
  };
}

export function createIsolatedAuthStores(
  getProfilesMap: () => Map<string, PersistedProfileDto>
): MemoryAuthStores {
  return {
    usersById: new Map<string, AuthUserDto>(),
    userIdByEmail: new Map<string, string>(),
    sessionsByHash: new Map<string, MemorySessionRecord>(),
    guestMerges: new Map<string, MemoryGuestMergeRecord>(),
    otps: [],
    userActiveDate: new Map<string, string>(),
    deviceToUser: new Map<string, string>(),
    get profilesMap(): Map<string, PersistedProfileDto> {
      return getProfilesMap();
    },
  };
}

export function createAuthMemoryRepository(
  profilesMapOrGetter: Map<string, PersistedProfileDto> | (() => Map<string, PersistedProfileDto>),
  options?: { isolated?: boolean; stores?: MemoryAuthStores }
): { repo: AuthRepository; stores: MemoryAuthStores } {
  const getProfilesMap =
    typeof profilesMapOrGetter === 'function' ? profilesMapOrGetter : () => profilesMapOrGetter;
  const stores =
    options?.stores ??
    (options?.isolated
      ? createIsolatedAuthStores(getProfilesMap)
      : getGlobalAuthStores(getProfilesMap));

  const hydrateUserFromCanonicalProgress = (user: AuthUserDto): AuthUserDto => {
    const progress = stores.profilesMap.get(`user:${user.id}`);
    const plan = normalizePlan(user.plan);
    if (!progress) return { ...user, plan };
    return {
      ...user,
      plan,
      nickname: progress.username || user.nickname,
      xp: progress.xp,
      weeklyXp: progress.weeklyXp,
      dailyBestScore: progress.dailyBestScore,
      lastDailyQuizDate: progress.lastDailyQuizDate,
      streak: progress.streak,
      lastVisitDate: progress.lastVisitDate,
      seenIds: [...progress.seenIds],
      favoriteIds: [...progress.favoriteIds],
      likedIds: [...progress.likedIds],
      vocabNotebook: [...progress.vocabNotebook],
      categoryWeights: { ...progress.categoryWeights },
      categoryAccuracy: { ...progress.categoryAccuracy },
      badges: [...progress.badges],
      linkedDeviceIds: progress.linkedDeviceIds ? [...progress.linkedDeviceIds] : user.linkedDeviceIds,
      updatedAt: progress.updatedAt || user.updatedAt,
    };
  };

  const repo: AuthRepository = {
    mode: 'memory',

    async findUserById(userId: string): Promise<AuthUserDto | null> {
      const user = stores.usersById.get(userId);
      return user ? hydrateUserFromCanonicalProgress(user) : null;
    },

    async findUserByCanonicalEmail(canonicalEmail: string): Promise<AuthUserDto | null> {
      const cleanCanonical = canonicalizeEmail(canonicalEmail);
      const existingId = stores.userIdByEmail.get(cleanCanonical);
      if (existingId) {
        const found = stores.usersById.get(existingId);
        if (found) return hydrateUserFromCanonicalProgress(found);
      }
      for (const user of stores.usersById.values()) {
        if (canonicalizeEmail(user.email) === cleanCanonical) {
          return hydrateUserFromCanonicalProgress(user);
        }
      }
      return null;
    },

    async createOrGetUserByEmail(
      email: string,
      canonicalEmail: string
    ): Promise<{ user: AuthUserDto; isNewAccount: boolean }> {
      const cleanEmail = normalizeEmail(email);
      const cleanCanonical = canonicalizeEmail(canonicalEmail);
      const existing = await repo.findUserByCanonicalEmail(cleanCanonical);
      if (existing) {
        return { user: existing, isNewAccount: false };
      }

      const fresh = createZeroStartUserRecord(cleanEmail, randomUUID());
      stores.usersById.set(fresh.id, fresh);
      stores.userIdByEmail.set(cleanCanonical, fresh.id);
      stores.userIdByEmail.set(cleanEmail, fresh.id);
      return { user: fresh, isNewAccount: true };
    },

    async getUserPlanById(userId: string): Promise<AccountPlan> {
      const cleanId = String(userId || '').trim();
      if (!cleanId) return 'starter';
      const user = stores.usersById.get(cleanId);
      return normalizePlan(user?.plan);
    },

    setUserPlan(userId: string, plan: AccountPlan): void {
      const cleanId = String(userId || '').trim();
      if (!cleanId) return;
      const existing = stores.usersById.get(cleanId);
      if (existing) {
        stores.usersById.set(cleanId, {
          ...existing,
          plan: normalizePlan(plan),
          updatedAt: new Date().toISOString(),
        });
      }
    },

    async markGuestMerged(userId: string, mergedAtIso: string): Promise<void> {
      const existing = stores.usersById.get(userId);
      if (existing && !existing.guestMergedAt) {
        stores.usersById.set(userId, { ...existing, guestMergedAt: mergedAtIso });
      }
    },

    async isDeviceLinkedToAnotherUser(deviceId: string, excludeUserId: string): Promise<boolean> {
      if (!isValidDeviceId(deviceId)) return false;
      const clean = deviceId.trim().slice(0, 128);
      const mapped = stores.deviceToUser.get(clean);
      if (mapped && mapped !== excludeUserId) return true;

      const guestProf = stores.profilesMap.get(clean);
      if (guestProf?.userId && guestProf.userId !== excludeUserId) {
        return true;
      }

      for (const user of stores.usersById.values()) {
        if (user.id === excludeUserId) continue;
        const hydrated = hydrateUserFromCanonicalProgress(user);
        if (hydrated.linkedDeviceIds.includes(clean)) {
          return true;
        }
      }
      return false;
    },

    async linkDeviceToUser(deviceId: string, userId: string): Promise<boolean> {
      if (!isValidDeviceId(deviceId)) return false;
      const clean = deviceId.trim().slice(0, 128);
      const currentOwner = await repo.getLinkedUserIdForDevice(clean);
      if (currentOwner && currentOwner !== userId) return false;
      stores.deviceToUser.set(clean, userId);

      const user = stores.usersById.get(userId);
      if (user && !user.linkedDeviceIds.includes(clean)) {
        stores.usersById.set(userId, {
          ...user,
          linkedDeviceIds: [...user.linkedDeviceIds, clean].slice(0, 50),
        });
      }
      return true;
    },

    async getLinkedUserIdForDevice(deviceId: string): Promise<string | null> {
      if (!isValidDeviceId(deviceId)) return null;
      const clean = deviceId.trim().slice(0, 128);
      const direct = stores.deviceToUser.get(clean);
      if (direct) return direct;
      const prof = stores.profilesMap.get(clean);
      if (prof?.userId) return prof.userId;
      for (const user of stores.usersById.values()) {
        const hydrated = hydrateUserFromCanonicalProgress(user);
        if (hydrated.linkedDeviceIds.includes(clean)) return user.id;
      }
      return null;
    },

    async getOtpRateLimitStatus(canonicalEmail: string, ipHash: string): Promise<OtpRateLimitStatus> {
      const now = Date.now();
      const oneHourAgo = now - 60 * 60 * 1000;
      const cleanCanonical = canonicalizeEmail(canonicalEmail);
      const emailRecent = stores.otps.filter(
        (o) =>
          (o.canonicalEmail === cleanCanonical || canonicalizeEmail(o.email) === cleanCanonical) &&
          o.createdAtMs >= oneHourAgo
      );
      const ipRecent = stores.otps.filter((o) => o.ipHash === ipHash && o.createdAtMs >= oneHourAgo);
      const last = emailRecent.length > 0 ? emailRecent[emailRecent.length - 1] : null;
      return {
        lastCreatedAtMs: last ? last.createdAtMs : null,
        emailCountLastHour: emailRecent.length,
        ipCountLastHour: ipRecent.length,
      };
    },

    async createOtpChallenge(input: OtpChallengeInput): Promise<void> {
      const now = Date.now();
      stores.otps.push({
        id: input.id,
        email: normalizeEmail(input.email),
        canonicalEmail: canonicalizeEmail(input.canonicalEmail),
        codeHash: input.codeHash,
        expiresAtMs: input.expiresAt.getTime(),
        attempts: 0,
        consumedAtMs: null,
        ipHash: input.ipHash,
        createdAtMs: now,
      });
      if (stores.otps.length > 500) {
        stores.otps.splice(0, stores.otps.length - 500);
      }
    },

    async getLatestActiveOtp(email: string, canonicalEmail: string): Promise<OtpRecord | null> {
      const cleanEmail = normalizeEmail(email);
      const cleanCanonical = canonicalizeEmail(canonicalEmail);
      for (let i = stores.otps.length - 1; i >= 0; i--) {
        const o = stores.otps[i];
        if (
          (o.email === cleanEmail || o.canonicalEmail === cleanCanonical) &&
          o.consumedAtMs === null
        ) {
          return o;
        }
      }
      return null;
    },

    async incrementOtpAttempts(otpId: string): Promise<number> {
      const found = stores.otps.find((o) => o.id === otpId);
      if (!found) return 0;
      found.attempts += 1;
      return found.attempts;
    },

    async consumeOtp(otpId: string): Promise<void> {
      const found = stores.otps.find((o) => o.id === otpId);
      if (found) {
        found.consumedAtMs = Date.now();
      }
    },

    async createSession(input: {
      id: string;
      userId: string;
      tokenHash: string;
      expiresAt: Date;
    }): Promise<void> {
      const now = Date.now();
      stores.sessionsByHash.set(input.tokenHash, {
        id: input.id,
        userId: input.userId,
        tokenHash: input.tokenHash,
        expiresAtMs: input.expiresAt.getTime(),
        lastSeenAtMs: now,
        createdAtMs: now,
        pendingMergeGuestId: null,
        pendingMergeMeta: null,
      });
    },

    async createPendingMergeSession(input: {
      id: string;
      userId: string;
      tokenHash: string;
      expiresAt: Date;
      guestId: string;
      meta: PendingMergeMeta;
    }): Promise<void> {
      const now = Date.now();
      stores.sessionsByHash.set(input.tokenHash, {
        id: input.id,
        userId: input.userId,
        tokenHash: input.tokenHash,
        expiresAtMs: input.expiresAt.getTime(),
        lastSeenAtMs: now,
        createdAtMs: now,
        pendingMergeGuestId: input.guestId,
        pendingMergeMeta: input.meta,
      });
    },

    async findUserBySessionTokenHash(tokenHash: string): Promise<AuthUserDto | null> {
      const sess = stores.sessionsByHash.get(tokenHash);
      if (!sess) return null;
      if (sess.pendingMergeGuestId) return null;
      if (sess.expiresAtMs <= Date.now()) {
        stores.sessionsByHash.delete(tokenHash);
        return null;
      }
      const user = stores.usersById.get(sess.userId);
      return user ? hydrateUserFromCanonicalProgress(user) : null;
    },

    async findPendingMergeSessionByTokenHash(
      tokenHash: string
    ): Promise<PendingMergeSessionRecord | null> {
      const sess = stores.sessionsByHash.get(tokenHash);
      if (!sess) return null;
      if (!sess.pendingMergeGuestId || !sess.pendingMergeMeta) return null;
      if (sess.expiresAtMs <= Date.now()) {
        stores.sessionsByHash.delete(tokenHash);
        return null;
      }
      const rawUser = stores.usersById.get(sess.userId);
      if (!rawUser) return null;
      const user = hydrateUserFromCanonicalProgress(rawUser);
      return {
        sessionId: sess.id,
        user,
        guestId: sess.pendingMergeGuestId,
        meta: sess.pendingMergeMeta,
      };
    },

    async promotePendingMergeSession(input: {
      pendingTokenHash: string;
      newSessionId: string;
      userId: string;
      newTokenHash: string;
      expiresAt: Date;
    }): Promise<void> {
      const now = Date.now();
      stores.sessionsByHash.delete(input.pendingTokenHash);
      stores.sessionsByHash.set(input.newTokenHash, {
        id: input.newSessionId,
        userId: input.userId,
        tokenHash: input.newTokenHash,
        expiresAtMs: input.expiresAt.getTime(),
        lastSeenAtMs: now,
        createdAtMs: now,
        pendingMergeGuestId: null,
        pendingMergeMeta: null,
      });
    },

    async touchSession(tokenHash: string): Promise<void> {
      const sess = stores.sessionsByHash.get(tokenHash);
      if (sess) {
        sess.lastSeenAtMs = Date.now();
      }
    },

    async deleteSessionByTokenHash(tokenHash: string): Promise<void> {
      stores.sessionsByHash.delete(tokenHash);
    },

    async deleteSessionsByTokenHashes(tokenHashes: string[]): Promise<void> {
      for (const h of tokenHashes) {
        stores.sessionsByHash.delete(h);
      }
    },

    async getGuestExtraSignals(): Promise<GuestExtraSignals> {
      return { likedSlugs: [], dailyBestScore: 0, dailyQuizDate: '' };
    },

    async executeAtomicGuestMerge(input: AtomicGuestMergeInput): Promise<AuthUserDto | null> {
      const user = await repo.findUserById(input.userId);
      if (!user) return null;

      const mode: GuestMergeMode = input.mode === 'keep_existing' ? 'keep_existing' : 'merge';
      const cleanGuestId = isValidDeviceId(input.guestId)
        ? input.guestId.trim().slice(0, 128)
        : undefined;
      const boundMismatch = Boolean(
        input.boundDeviceId && cleanGuestId && input.boundDeviceId !== cleanGuestId
      );
      if (boundMismatch) return user;

      if (cleanGuestId) {
        const mergeKey = `${user.id}:${cleanGuestId}`;
        if (stores.guestMerges.has(mergeKey)) {
          return user;
        }
      }

      const guestProfile = cleanGuestId ? (stores.profilesMap.get(cleanGuestId) ?? null) : null;
      const deviceOwnedByOtherUser = Boolean(
        cleanGuestId &&
          ((guestProfile?.userId && guestProfile.userId !== user.id) ||
            (await repo.isDeviceLinkedToAnotherUser(cleanGuestId, user.id)))
      );
      if (deviceOwnedByOtherUser) return user;

      // Snapshot previous state for atomic rollback on failure
      const prevUser = stores.usersById.get(user.id)
        ? structuredClone(stores.usersById.get(user.id)!)
        : undefined;
      const prevCanonical = stores.profilesMap.get(`user:${user.id}`)
        ? structuredClone(stores.profilesMap.get(`user:${user.id}`)!)
        : undefined;
      const prevGuestProfile =
        cleanGuestId && stores.profilesMap.has(cleanGuestId)
          ? structuredClone(stores.profilesMap.get(cleanGuestId)!)
          : undefined;
      const prevDeviceOwner = cleanGuestId ? stores.deviceToUser.get(cleanGuestId) : undefined;

      const rollback = () => {
        if (prevUser !== undefined) {
          stores.usersById.set(user.id, prevUser);
        } else {
          stores.usersById.delete(user.id);
        }
        if (prevCanonical !== undefined) {
          stores.profilesMap.set(`user:${user.id}`, prevCanonical);
        } else {
          stores.profilesMap.delete(`user:${user.id}`);
        }
        if (cleanGuestId) {
          if (prevGuestProfile !== undefined) {
            stores.profilesMap.set(cleanGuestId, prevGuestProfile);
          } else {
            stores.profilesMap.delete(cleanGuestId);
          }
          if (prevDeviceOwner !== undefined) {
            stores.deviceToUser.set(cleanGuestId, prevDeviceOwner);
          } else {
            stores.deviceToUser.delete(cleanGuestId);
          }
          stores.guestMerges.delete(`${user.id}:${cleanGuestId}`);
        }
      };

      const writeCanonical = (nextUser: AuthUserDto, linkedGuestId?: string) => {
        stores.usersById.set(nextUser.id, nextUser);
        const existingCanonical = stores.profilesMap.get(`user:${nextUser.id}`);
        const canonicalDto: PersistedProfileDto = {
          deviceId: existingCanonical?.deviceId ?? linkedGuestId ?? `user:${nextUser.id}`,
          userId: nextUser.id,
          username: nextUser.nickname || existingCanonical?.username || '',
          handle: existingCanonical?.handle ?? '',
          xp: nextUser.xp,
          weeklyXp: nextUser.weeklyXp,
          dailyBestScore: nextUser.dailyBestScore,
          lastDailyQuizDate: nextUser.lastDailyQuizDate,
          streak: nextUser.streak,
          lastVisitDate: nextUser.lastVisitDate,
          seenIds: [...nextUser.seenIds],
          favoriteIds: [...nextUser.favoriteIds],
          likedIds: [...nextUser.likedIds],
          vocabNotebook: [...nextUser.vocabNotebook],
          categoryWeights: { ...nextUser.categoryWeights },
          categoryAccuracy: { ...nextUser.categoryAccuracy },
          badges: [...nextUser.badges],
          linkedDeviceIds: [...nextUser.linkedDeviceIds],
          uiLang: existingCanonical?.uiLang,
          nativeLang: existingCanonical?.nativeLang,
          learningLangs: existingCanonical?.learningLangs,
          activeTargetLang: existingCanonical?.activeTargetLang,
          weeklyDigestOptIn: existingCanonical?.weeklyDigestOptIn,
          updatedAt: nextUser.updatedAt,
        };
        stores.profilesMap.set(`user:${nextUser.id}`, canonicalDto);
        if (linkedGuestId) {
          stores.profilesMap.set(linkedGuestId, {
            ...canonicalDto,
            deviceId: linkedGuestId,
          });
        }
      };

      try {
        if (mode === 'keep_existing') {
          let linked = false;
          if (cleanGuestId) {
            linked = await repo.linkDeviceToUser(cleanGuestId, user.id);
            if (linked && guestProfile) {
              stores.profilesMap.set(cleanGuestId, { ...guestProfile, userId: user.id });
            }
          }
          if (input.__beforeSaveHook) {
            await input.__beforeSaveHook();
          }
          const updatedUser: AuthUserDto = {
            ...user,
            linkedDeviceIds: sanitizeStringArray(
              [...user.linkedDeviceIds, ...(linked && cleanGuestId ? [cleanGuestId] : [])],
              50
            ),
            updatedAt: new Date().toISOString(),
          };
          writeCanonical(updatedUser, linked ? cleanGuestId : undefined);
          if (cleanGuestId) {
            stores.guestMerges.set(`${user.id}:${cleanGuestId}`, {
              userId: user.id,
              guestDeviceId: cleanGuestId,
              mode: 'keep_existing',
              completedAtMs: Date.now(),
            });
          }
          return updatedUser;
        }

        if (!cleanGuestId || user.linkedDeviceIds.includes(cleanGuestId) || guestProfile?.userId) {
          return user;
        }

        const claimed = await repo.linkDeviceToUser(cleanGuestId, user.id);
        if (!claimed) return user;
        if (guestProfile) {
          stores.profilesMap.set(cleanGuestId, { ...guestProfile, userId: user.id });
        }

        if (input.__beforeSaveHook) {
          await input.__beforeSaveHook();
        }

        const guestExtra = await repo.getGuestExtraSignals(cleanGuestId);
        const merged = mergeUserProgress(
          user,
          guestProfile,
          guestExtra,
          cleanGuestId,
          input.localSnapshot,
          { addUnlinkedDeviceXp: true }
        );
        const mergedAt = new Date().toISOString();
        merged.guestMergedAt = mergedAt;
        writeCanonical(merged, cleanGuestId);
        stores.guestMerges.set(`${user.id}:${cleanGuestId}`, {
          userId: user.id,
          guestDeviceId: cleanGuestId,
          mode: 'merge',
          completedAtMs: Date.now(),
        });
        return merged;
      } catch (err) {
        rollback();
        throw err;
      }
    },
  };

  return { repo, stores };
}
