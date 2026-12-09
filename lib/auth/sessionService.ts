import { randomUUID } from 'node:crypto';
import type { Language } from '@/i18n/translations';
import {
  canonicalizeEmail,
  generateOtpCode,
  generateSessionToken,
  hashClientIp,
  hashOtpCode,
  hashSessionToken,
  isValidEmailFormat,
  normalizeEmail,
  OTP_COOLDOWN_SECONDS,
  OTP_HOURLY_EMAIL_LIMIT,
  OTP_HOURLY_IP_LIMIT,
  OTP_TTL_SECONDS,
  PENDING_MERGE_TTL_SECONDS,
  readPendingMergeCookieFromRequest,
  readSessionCookieFromRequest,
  SESSION_MAX_AGE_SECONDS,
} from '@/lib/auth/crypto';
import {
  createAuthSessionStep,
  mergeGuestProgressStep,
  resolveOrCreateAccountStep,
  verifyOtpChallengeStep,
} from '@/lib/auth/verifyOtpSteps';
import { isDisposableEmailDomain } from '@/lib/disposableDomains';
import { sendOtpEmail } from '@/lib/mailer';
import { isValidDeviceId } from '@/lib/progress/sanitizers';
import { getAuthRepository, getProgressRepository } from '@/lib/repositories/factory';
import type {
  AccountPlan,
  AccountProgressSummary,
  AuthUserDto,
  GuestMergeMode,
  LocalMemorySnapshot,
} from '@/types/auth';

export interface RequestOtpOutcome {
  ok: boolean;
  status: number;
  cooldownSec: number;
  expiresInSec: number;
  delivery: 'resend' | 'dev_preview';
  devOtpCode?: string;
  retryAfterSec?: number;
  error?: string;
}

export interface VerifyOtpOutcome {
  ok: boolean;
  status: number;
  user: AuthUserDto | null;
  sessionToken?: string;
  pendingMergeToken?: string;
  replaceLocal?: boolean;
  resetDeviceId?: boolean;
  needsMergeChoice?: boolean;
  existingAccountSummary?: AccountProgressSummary;
  guestSummary?: AccountProgressSummary;
  error?: string;
}

export interface PendingMergeSession {
  sessionId: string;
  user: AuthUserDto;
  guestId: string;
  existingAccountSummary: AccountProgressSummary;
  guestSummary: AccountProgressSummary;
}

export function normalizeAccountPlan(raw: unknown): AccountPlan {
  return raw === 'pro' ? 'pro' : 'starter';
}

export async function getUserPlanById(userId: string): Promise<AccountPlan> {
  return getAuthRepository().getUserPlanById(userId);
}

export function setMemoryUserPlan(userId: string, plan: AccountPlan): void {
  getAuthRepository().setUserPlan?.(userId, normalizeAccountPlan(plan));
}

export async function getUserById(userId: string): Promise<AuthUserDto | null> {
  return getAuthRepository().findUserById(userId);
}

export async function requestOtpChallenge(params: {
  email: string;
  lang?: Language;
  clientIp: string;
}): Promise<RequestOtpOutcome> {
  const lang: Language = params.lang === 'en' ? 'en' : 'tr';
  const email = normalizeEmail(params.email);

  if (!isValidEmailFormat(email)) {
    return {
      ok: false,
      status: 400,
      cooldownSec: OTP_COOLDOWN_SECONDS,
      expiresInSec: OTP_TTL_SECONDS,
      delivery: 'resend',
      error:
        lang === 'en'
          ? 'Please enter a valid email address.'
          : 'Lütfen geçerli bir e-posta adresi girin.',
    };
  }

  if (isDisposableEmailDomain(email)) {
    return {
      ok: false,
      status: 400,
      cooldownSec: OTP_COOLDOWN_SECONDS,
      expiresInSec: OTP_TTL_SECONDS,
      delivery: 'resend',
      error:
        lang === 'en'
          ? 'Disposable email addresses are not supported. Please use a permanent email.'
          : 'Tek kullanımlık e-posta adresleri desteklenmiyor. Lütfen kalıcı bir e-posta kullanın.',
    };
  }

  const canonical = canonicalizeEmail(email);
  const ipHash = hashClientIp(params.clientIp);
  const authRepo = getAuthRepository();

  const rateStatus = await authRepo.getOtpRateLimitStatus(canonical, ipHash);
  const nowMs = Date.now();

  if (rateStatus.lastCreatedAtMs !== null) {
    const elapsedSec = Math.floor((nowMs - rateStatus.lastCreatedAtMs) / 1000);
    if (elapsedSec < OTP_COOLDOWN_SECONDS) {
      const retryAfterSec = Math.max(1, OTP_COOLDOWN_SECONDS - elapsedSec);
      return {
        ok: false,
        status: 429,
        cooldownSec: OTP_COOLDOWN_SECONDS,
        expiresInSec: OTP_TTL_SECONDS,
        retryAfterSec,
        delivery: 'resend',
        error:
          lang === 'en'
            ? `Please wait ${retryAfterSec}s before requesting another code.`
            : `Yeni kod istemek için lütfen ${retryAfterSec} saniye bekleyin.`,
      };
    }
  }

  if (rateStatus.emailCountLastHour >= OTP_HOURLY_EMAIL_LIMIT) {
    return {
      ok: false,
      status: 429,
      cooldownSec: OTP_COOLDOWN_SECONDS,
      expiresInSec: OTP_TTL_SECONDS,
      retryAfterSec: 300,
      delivery: 'resend',
      error:
        lang === 'en'
          ? 'Too many verification codes requested for this email. Please try again later.'
          : 'Bu e-posta için çok fazla doğrulama kodu istendi. Lütfen daha sonra tekrar deneyin.',
    };
  }

  if (rateStatus.ipCountLastHour >= OTP_HOURLY_IP_LIMIT) {
    return {
      ok: false,
      status: 429,
      cooldownSec: OTP_COOLDOWN_SECONDS,
      expiresInSec: OTP_TTL_SECONDS,
      retryAfterSec: 300,
      delivery: 'resend',
      error:
        lang === 'en'
          ? 'Too many login requests from this network. Please try again later.'
          : 'Bu ağdan çok fazla giriş isteği yapıldı. Lütfen daha sonra tekrar deneyin.',
    };
  }

  const code = generateOtpCode();
  const codeHash = hashOtpCode(email, code);
  const expiresAt = new Date(nowMs + OTP_TTL_SECONDS * 1000);

  await authRepo.createOtpChallenge({
    id: randomUUID(),
    email,
    canonicalEmail: canonical,
    codeHash,
    expiresAt,
    ipHash,
  });

  const mailResult = await sendOtpEmail({ to: email, code, lang });
  if (!mailResult.ok) {
    return {
      ok: false,
      status: 503,
      cooldownSec: OTP_COOLDOWN_SECONDS,
      expiresInSec: OTP_TTL_SECONDS,
      delivery: mailResult.delivery,
      error:
        lang === 'en'
          ? 'Could not send verification email right now. Please try again.'
          : 'Doğrulama e-postası şu anda gönderilemedi. Lütfen tekrar deneyin.',
    };
  }

  const exposeDevOtp = process.env.NODE_ENV !== 'production' && mailResult.delivery === 'dev_preview';
  return {
    ok: true,
    status: 200,
    cooldownSec: OTP_COOLDOWN_SECONDS,
    expiresInSec: OTP_TTL_SECONDS,
    delivery: mailResult.delivery,
    ...(exposeDevOtp ? { devOtpCode: code } : {}),
  };
}

export async function verifyOtpAndCreateSession(params: {
  email: string;
  code: string;
  guestId?: string;
  boundDeviceId?: string | null;
  localSnapshot?: LocalMemorySnapshot;
  lang?: Language;
}): Promise<VerifyOtpOutcome> {
  const lang: Language = params.lang === 'en' ? 'en' : 'tr';
  const email = normalizeEmail(params.email);
  const code = String(params.code || '').replace(/\s+/g, '');

  if (!isValidEmailFormat(email) || isDisposableEmailDomain(email)) {
    return {
      ok: false,
      status: 400,
      user: null,
      error:
        lang === 'en'
          ? 'Please enter a valid email address.'
          : 'Lütfen geçerli bir e-posta adresi girin.',
    };
  }

  if (!/^\d{6}$/.test(code)) {
    return {
      ok: false,
      status: 400,
      user: null,
      error:
        lang === 'en'
          ? 'Please enter the 6-digit verification code.'
          : 'Lütfen 6 haneli doğrulama kodunu girin.',
    };
  }

  const authRepo = getAuthRepository();
  const progressRepo = getProgressRepository();

  // Step 1: Verify & consume OTP
  const otpResult = await verifyOtpChallengeStep(authRepo, { email, code, lang });
  if (!otpResult.ok) {
    return {
      ok: false,
      status: otpResult.status,
      user: null,
      error: otpResult.error,
    };
  }

  // Step 2: Resolve or create account
  const { user, isNewAccount } = await resolveOrCreateAccountStep(authRepo, { email });

  // Step 3: Evaluate guest merge into canonical user_progress
  const mergeResult = await mergeGuestProgressStep(authRepo, progressRepo, {
    user,
    isNewAccount,
    guestId: params.guestId,
    boundDeviceId: params.boundDeviceId,
    localSnapshot: params.localSnapshot,
  });

  // Step 4a: Defer active session activation when user must choose merge vs keep_existing
  if (
    mergeResult.needsMergeChoice &&
    mergeResult.existingAccountSummary &&
    mergeResult.guestSummary &&
    isValidDeviceId(params.guestId)
  ) {
    const cleanGuestId = params.guestId.trim().slice(0, 128);
    const pendingMergeToken = generateSessionToken();
    const pendingTokenHash = hashSessionToken(pendingMergeToken);
    const expiresAt = new Date(Date.now() + PENDING_MERGE_TTL_SECONDS * 1000);

    await authRepo.createPendingMergeSession({
      id: randomUUID(),
      userId: mergeResult.user.id,
      tokenHash: pendingTokenHash,
      expiresAt,
      guestId: cleanGuestId,
      meta: {
        existingAccountSummary: mergeResult.existingAccountSummary,
        guestSummary: mergeResult.guestSummary,
      },
    });

    return {
      ok: true,
      status: 200,
      user: null,
      pendingMergeToken,
      needsMergeChoice: true,
      existingAccountSummary: mergeResult.existingAccountSummary,
      guestSummary: mergeResult.guestSummary,
    };
  }

  // Step 4b: Create active session
  const { sessionToken } = await createAuthSessionStep(authRepo, {
    userId: mergeResult.user.id,
  });

  return {
    ok: true,
    status: 200,
    user: mergeResult.user,
    sessionToken,
    replaceLocal: mergeResult.replaceLocal,
    resetDeviceId: mergeResult.resetDeviceId,
    needsMergeChoice: false,
  };
}

export async function mergeGuestDataIntoUser(params: {
  userId: string;
  guestId?: string;
  boundDeviceId?: string | null;
  localSnapshot?: LocalMemorySnapshot;
  mode?: GuestMergeMode;
  __beforeSaveHook?: () => void | Promise<void>;
}): Promise<AuthUserDto | null> {
  const mode: GuestMergeMode = params.mode === 'keep_existing' ? 'keep_existing' : 'merge';
  return getAuthRepository().executeAtomicGuestMerge({
    userId: params.userId,
    guestId: params.guestId,
    boundDeviceId: params.boundDeviceId,
    localSnapshot: params.localSnapshot,
    mode,
    __beforeSaveHook: params.__beforeSaveHook,
  });
}

export async function getSessionUserFromToken(
  rawToken: string | null | undefined
): Promise<AuthUserDto | null> {
  if (!rawToken || rawToken.trim().length < 16) return null;
  const tokenHash = hashSessionToken(rawToken.trim());
  const authRepo = getAuthRepository();
  const user = await authRepo.findUserBySessionTokenHash(tokenHash);
  if (!user) return null;
  await authRepo.touchSession(tokenHash);
  return user;
}

export async function getSessionUserFromRequest(request: Request): Promise<AuthUserDto | null> {
  const token = readSessionCookieFromRequest(request);
  return getSessionUserFromToken(token);
}

export async function getPendingMergeSessionFromToken(
  rawToken: string | null | undefined
): Promise<PendingMergeSession | null> {
  if (!rawToken || rawToken.trim().length < 16) return null;
  const tokenHash = hashSessionToken(rawToken.trim());
  const record = await getAuthRepository().findPendingMergeSessionByTokenHash(tokenHash);
  if (!record) return null;
  const { user, meta } = record;
  const existingSavedSet = new Set<string>([...user.favoriteIds, ...user.likedIds]);
  return {
    sessionId: record.sessionId,
    user,
    guestId: record.guestId,
    existingAccountSummary: {
      nickname: user.nickname || meta.existingAccountSummary.nickname,
      xp: user.xp,
      streak: user.streak,
      savedCount: existingSavedSet.size + user.vocabNotebook.length,
    },
    guestSummary: meta.guestSummary,
  };
}

export async function getPendingMergeSessionFromRequest(
  request: Request
): Promise<PendingMergeSession | null> {
  const token = readPendingMergeCookieFromRequest(request);
  return getPendingMergeSessionFromToken(token);
}

export async function promotePendingMergeSession(
  rawPendingToken: string,
  userId: string
): Promise<string> {
  const pendingTokenHash = hashSessionToken(rawPendingToken.trim());
  const sessionToken = generateSessionToken();
  const newTokenHash = hashSessionToken(sessionToken);
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000);

  await getAuthRepository().promotePendingMergeSession({
    pendingTokenHash,
    newSessionId: randomUUID(),
    userId,
    newTokenHash,
    expiresAt,
  });

  return sessionToken;
}

export async function revokeSessionFromRequest(request: Request): Promise<void> {
  const tokens = [
    readSessionCookieFromRequest(request),
    readPendingMergeCookieFromRequest(request),
  ].filter((t): t is string => Boolean(t && t.trim().length >= 16));
  if (tokens.length === 0) return;

  const hashes = tokens.map((t) => hashSessionToken(t.trim()));
  await getAuthRepository().deleteSessionsByTokenHashes(hashes);
}
