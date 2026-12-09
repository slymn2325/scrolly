import { randomUUID } from 'node:crypto';
import { canonicalizeEmail, normalizeEmail } from '@/lib/auth/crypto';
import { createZeroStartUserRecord, type GuestExtraSignals } from '@/lib/auth/mergeProgress';
import { isValidDeviceId } from '@/lib/progress/sanitizers';
import type { PersistedProfileDto } from '@/lib/progress/types';
import type {
  AuthRepository,
  OtpChallengeInput,
  OtpRateLimitStatus,
  OtpRecord,
} from '@/lib/repositories/types';
import type { AuthUserDto } from '@/types/auth';

export interface MemorySessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAtMs: number;
  lastSeenAtMs: number;
  createdAtMs: number;
}

declare global {
  var __scrollyMemoryUsersById: Map<string, AuthUserDto> | undefined;
  var __scrollyMemoryUserIdByEmail: Map<string, string> | undefined;
  var __scrollyMemorySessionsByHash: Map<string, MemorySessionRecord> | undefined;
  var __scrollyMemoryOtps: OtpRecord[] | undefined;
  var __scrollyMemoryUserActiveDate: Map<string, string> | undefined;
}

export interface MemoryAuthStores {
  usersById: Map<string, AuthUserDto>;
  userIdByEmail: Map<string, string>;
  sessionsByHash: Map<string, MemorySessionRecord>;
  otps: OtpRecord[];
  userActiveDate: Map<string, string>;
  deviceToUser: Map<string, string>;
  profilesMap: Map<string, PersistedProfileDto>;
}

function getGlobalAuthStores(profilesMap: Map<string, PersistedProfileDto>): MemoryAuthStores {
  if (!globalThis.__scrollyMemoryUsersById) {
    globalThis.__scrollyMemoryUsersById = new Map<string, AuthUserDto>();
  }
  if (!globalThis.__scrollyMemoryUserIdByEmail) {
    globalThis.__scrollyMemoryUserIdByEmail = new Map<string, string>();
  }
  if (!globalThis.__scrollyMemorySessionsByHash) {
    globalThis.__scrollyMemorySessionsByHash = new Map<string, MemorySessionRecord>();
  }
  if (!globalThis.__scrollyMemoryOtps) {
    globalThis.__scrollyMemoryOtps = [];
  }
  if (!globalThis.__scrollyMemoryUserActiveDate) {
    globalThis.__scrollyMemoryUserActiveDate = new Map<string, string>();
  }
  return {
    usersById: globalThis.__scrollyMemoryUsersById,
    userIdByEmail: globalThis.__scrollyMemoryUserIdByEmail,
    sessionsByHash: globalThis.__scrollyMemorySessionsByHash,
    otps: globalThis.__scrollyMemoryOtps,
    userActiveDate: globalThis.__scrollyMemoryUserActiveDate,
    deviceToUser: new Map<string, string>(),
    profilesMap,
  };
}

export function createIsolatedAuthStores(
  profilesMap: Map<string, PersistedProfileDto>
): MemoryAuthStores {
  return {
    usersById: new Map<string, AuthUserDto>(),
    userIdByEmail: new Map<string, string>(),
    sessionsByHash: new Map<string, MemorySessionRecord>(),
    otps: [],
    userActiveDate: new Map<string, string>(),
    deviceToUser: new Map<string, string>(),
    profilesMap,
  };
}

export function createAuthMemoryRepository(
  profilesMap: Map<string, PersistedProfileDto>,
  options?: { isolated?: boolean; stores?: MemoryAuthStores }
): { repo: AuthRepository; stores: MemoryAuthStores } {
  const stores =
    options?.stores ??
    (options?.isolated ? createIsolatedAuthStores(profilesMap) : getGlobalAuthStores(profilesMap));

  const hydrateUserFromCanonicalProgress = (user: AuthUserDto): AuthUserDto => {
    const progress = stores.profilesMap.get(`user:${user.id}`);
    if (!progress) return user;
    return {
      ...user,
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
      });
    },

    async findUserBySessionTokenHash(tokenHash: string): Promise<AuthUserDto | null> {
      const sess = stores.sessionsByHash.get(tokenHash);
      if (!sess) return null;
      if (sess.expiresAtMs <= Date.now()) {
        stores.sessionsByHash.delete(tokenHash);
        return null;
      }
      const user = stores.usersById.get(sess.userId);
      return user ? hydrateUserFromCanonicalProgress(user) : null;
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

    async getGuestExtraSignals(): Promise<GuestExtraSignals> {
      return { likedSlugs: [], dailyBestScore: 0, dailyQuizDate: '' };
    },
  };

  return { repo, stores };
}
