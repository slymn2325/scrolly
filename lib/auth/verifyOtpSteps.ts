import { randomUUID } from 'node:crypto';
import type { Language } from '@/i18n/translations';
import {
  canonicalizeEmail,
  generateSessionToken,
  hashOtpCode,
  hashSessionToken,
  normalizeEmail,
  OTP_MAX_ATTEMPTS,
  SESSION_MAX_AGE_SECONDS,
  timingSafeHexMatch,
} from '@/lib/auth/crypto';
import {
  buildProgressSummaryFromGuest,
  buildProgressSummaryFromUser,
  hasAccountProgress,
  hasGuestProgress,
  mergeUserProgress,
} from '@/lib/auth/mergeProgress';
import { isValidDeviceId } from '@/lib/progress/sanitizers';
import type { AuthRepository, ProgressRepository } from '@/lib/repositories/types';
import type {
  AccountProgressSummary,
  AuthUserDto,
  LocalMemorySnapshot,
} from '@/types/auth';

export interface VerifyOtpChallengeResult {
  ok: boolean;
  status: number;
  error?: string;
}

/**
 * Step 1: Validate and consume the active OTP challenge for the given email.
 */
export async function verifyOtpChallengeStep(
  authRepo: AuthRepository,
  params: { email: string; code: string; lang: Language; nowMs?: number }
): Promise<VerifyOtpChallengeResult> {
  const email = normalizeEmail(params.email);
  const canonical = canonicalizeEmail(email);
  const nowMs = params.nowMs ?? Date.now();
  const candidateHash = hashOtpCode(email, params.code);

  const otp = await authRepo.getLatestActiveOtp(email, canonical);
  if (!otp || otp.expiresAtMs <= nowMs) {
    return {
      ok: false,
      status: 400,
      error:
        params.lang === 'en'
          ? 'Verification code expired or not found. Please request a new code.'
          : 'Doğrulama kodunun süresi dolmuş veya bulunamadı. Lütfen yeni kod isteyin.',
    };
  }

  if (otp.attempts >= OTP_MAX_ATTEMPTS) {
    return {
      ok: false,
      status: 429,
      error:
        params.lang === 'en'
          ? 'Too many incorrect attempts. Please request a new code.'
          : 'Çok fazla hatalı deneme yapıldı. Lütfen yeni doğrulama kodu isteyin.',
    };
  }

  if (!timingSafeHexMatch(otp.codeHash, candidateHash)) {
    const nextAttempts = await authRepo.incrementOtpAttempts(otp.id);
    if (nextAttempts >= OTP_MAX_ATTEMPTS) {
      await authRepo.consumeOtp(otp.id);
    }
    return {
      ok: false,
      status: 400,
      error:
        params.lang === 'en'
          ? 'Incorrect verification code. Please check and try again.'
          : 'Doğrulama kodu hatalı. Lütfen kontrol edip tekrar deneyin.',
    };
  }

  await authRepo.consumeOtp(otp.id);
  return { ok: true, status: 200 };
}

/**
 * Step 2: Resolve existing user account by canonical email or create a fresh one.
 */
export async function resolveOrCreateAccountStep(
  authRepo: AuthRepository,
  params: { email: string }
): Promise<{ user: AuthUserDto; isNewAccount: boolean }> {
  const cleanEmail = normalizeEmail(params.email);
  const canonical = canonicalizeEmail(cleanEmail);
  return authRepo.createOrGetUserByEmail(cleanEmail, canonical);
}

export interface MergeGuestProgressStepResult {
  user: AuthUserDto;
  replaceLocal: boolean;
  resetDeviceId: boolean;
  needsMergeChoice: boolean;
  existingAccountSummary?: AccountProgressSummary;
  guestSummary?: AccountProgressSummary;
}

/**
 * Step 3: Evaluate guest device ownership and merge guest progress into the single
 * canonical `user_progress` record when appropriate.
 */
export async function mergeGuestProgressStep(
  authRepo: AuthRepository,
  progressRepo: ProgressRepository,
  params: {
    user: AuthUserDto;
    isNewAccount: boolean;
    guestId?: string;
    boundDeviceId?: string | null;
    localSnapshot?: LocalMemorySnapshot;
  }
): Promise<MergeGuestProgressStepResult> {
  const { user, isNewAccount } = params;
  const cleanGuestId = isValidDeviceId(params.guestId)
    ? params.guestId.trim().slice(0, 128)
    : undefined;
  const boundMismatch = Boolean(
    params.boundDeviceId && cleanGuestId && params.boundDeviceId !== cleanGuestId
  );

  const guestProfileRes =
    cleanGuestId && !boundMismatch
      ? await progressRepo.getProgressByDeviceId(cleanGuestId)
      : { profile: null };

  const deviceOwnedByOtherUser = Boolean(
    cleanGuestId &&
      ((guestProfileRes.profile?.userId && guestProfileRes.profile.userId !== user.id) ||
        (await authRepo.isDeviceLinkedToAnotherUser(cleanGuestId, user.id)))
  );

  if (deviceOwnedByOtherUser || boundMismatch) {
    return {
      user,
      replaceLocal: true,
      resetDeviceId: true,
      needsMergeChoice: false,
    };
  }

  const guestExtra = cleanGuestId
    ? await authRepo.getGuestExtraSignals(cleanGuestId)
    : { likedSlugs: [], dailyBestScore: 0, dailyQuizDate: '' };

  const accountHasData = !isNewAccount && hasAccountProgress(user);
  const guestHasData = hasGuestProgress(guestProfileRes.profile, guestExtra, params.localSnapshot);
  const alreadyLinked = Boolean(cleanGuestId && user.linkedDeviceIds.includes(cleanGuestId));

  // Existing account + unlinked guest with distinct progress -> ask user before merging
  if (accountHasData && guestHasData && cleanGuestId && !alreadyLinked) {
    return {
      user,
      replaceLocal: false,
      resetDeviceId: false,
      needsMergeChoice: true,
      existingAccountSummary: buildProgressSummaryFromUser(user),
      guestSummary: buildProgressSummaryFromGuest(
        guestProfileRes.profile,
        guestExtra,
        params.localSnapshot
      ),
    };
  }

  if (cleanGuestId && !alreadyLinked) {
    const claimed = await authRepo.linkDeviceToUser(cleanGuestId, user.id);
    if (!claimed) {
      return {
        user,
        replaceLocal: true,
        resetDeviceId: true,
        needsMergeChoice: false,
      };
    }
  }

  const merged = mergeUserProgress(
    user,
    guestProfileRes.profile,
    guestExtra,
    cleanGuestId,
    params.localSnapshot,
    { addUnlinkedDeviceXp: false }
  );

  if (guestHasData && !merged.guestMergedAt) {
    const mergedAt = new Date().toISOString();
    merged.guestMergedAt = mergedAt;
    await authRepo.markGuestMerged(user.id, mergedAt);
  }

  const persistedUser = await progressRepo.saveUserCanonicalProgress(merged, cleanGuestId, {
    deleteGuestRow: true,
  });

  return {
    user: persistedUser,
    replaceLocal: accountHasData && !guestHasData,
    resetDeviceId: false,
    needsMergeChoice: false,
  };
}

/**
 * Step 4: Generate and persist an authenticated session token.
 */
export async function createAuthSessionStep(
  authRepo: AuthRepository,
  params: { userId: string }
): Promise<{ sessionToken: string; expiresAt: Date }> {
  const sessionToken = generateSessionToken();
  const tokenHash = hashSessionToken(sessionToken);
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000);

  await authRepo.createSession({
    id: randomUUID(),
    userId: params.userId,
    tokenHash,
    expiresAt,
  });

  return { sessionToken, expiresAt };
}
