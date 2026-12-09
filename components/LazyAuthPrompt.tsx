'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Mail,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  formatUiString,
  getSyncUiStrings,
  loadUiStrings,
  type UiStrings,
} from '@/i18n/lazyLoader';
import type { AppLocale, Language } from '@/i18n/translations';
import { mergeGuestToUser, requestEmailOtp, verifyEmailOtp } from '@/lib/authClient';
import { normalizeEnabledLanguage } from '@/lib/languages';
import type { AccountProgressSummary, AuthUserDto, GuestMergeMode } from '@/types/auth';
import { useEscapeClose } from '@/utils/useEscapeClose';

export const AUTH_NUDGE_DISMISS_KEY = 'scrolly_auth_nudge_dismissed_until';
export const AUTH_NUDGE_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

export function isAuthNudgeCoolingDown(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(AUTH_NUDGE_DISMISS_KEY);
    if (!raw) return false;
    const until = Number(raw);
    return Number.isFinite(until) && Date.now() < until;
  } catch {
    return false;
  }
}

export function persistAuthNudgeDismissed(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      AUTH_NUDGE_DISMISS_KEY,
      String(Date.now() + AUTH_NUDGE_COOLDOWN_MS)
    );
  } catch {
    // Ignore storage failures
  }
}

export function clearAuthNudgeDismissed(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(AUTH_NUDGE_DISMISS_KEY);
  } catch {
    // Ignore storage failures
  }
}

export type AuthTriggerSource =
  | 'quiz'
  | 'save'
  | 'leaderboard'
  | 'duel'
  | 'profile'
  | 'studio_publish'
  | 'studio_ai'
  | 'studio_gif'
  | 'manual';

interface LazyAuthPromptProps {
  open: boolean;
  nudgeOpen: boolean;
  /** Mobile Profile/Leaderboard tops only — never a sticky desktop overlay */
  nudgePlacement?: 'page-top' | 'hidden';
  trigger?: AuthTriggerSource | string;
  lang: Language;
  uiLang?: AppLocale | string;
  uiStrings?: UiStrings;
  darkMode?: boolean;
  currentXp: number;
  pendingMerge?: {
    existingAccountSummary: AccountProgressSummary;
    guestSummary: AccountProgressSummary;
  } | null;
  onPendingMergeCleared?: () => void;
  onCloseModal: () => void;
  onDismissNudge: () => void;
  onOpenModalFromNudge: () => void;
  onAuthenticated: (
    user: AuthUserDto,
    mode?: GuestMergeMode,
    options?: { resetDeviceId?: boolean }
  ) => void;
}

function getContextualReason(trigger: string | undefined, t: UiStrings): string {
  if (trigger === 'studio_publish') return t.authReasonStudioPublish;
  if (trigger === 'studio_ai') return t.authReasonStudioAi;
  if (trigger === 'studio_gif') return t.authReasonStudioGif;
  if (trigger === 'quiz') return t.authReasonQuiz;
  if (trigger === 'save') return t.authReasonSave;
  if (trigger === 'leaderboard' || trigger === 'duel') return t.authReasonRank;
  return t.authReasonDefault;
}

function getNudgeHeadline(trigger: string | undefined, t: UiStrings): string {
  if (trigger === 'quiz') return t.authNudgeQuiz;
  if (trigger === 'save') return t.authNudgeSave;
  if (trigger === 'leaderboard' || trigger === 'duel') return t.authNudgeRank;
  return t.authNudgeDefault;
}

function mapOtpError(code: string | undefined, t: UiStrings, cooldownSec?: number): string {
  switch (code) {
    case 'invalid_email':
      return t.authErrInvalidEmail;
    case 'disposable_email':
      return t.authErrDisposableEmail;
    case 'cooldown':
    case 'rate_limited':
      return cooldownSec
        ? formatUiString(t.authErrCooldownSec, { sec: cooldownSec })
        : t.authErrCooldownMoment;
    case 'invalid_code':
    case 'code_mismatch':
      return t.authErrInvalidCode;
    case 'code_expired':
      return t.authErrCodeExpired;
    case 'too_many_attempts':
      return t.authErrTooManyAttempts;
    case 'mail_unavailable':
    case 'delivery_failed':
      return t.authErrMailUnavailable;
    case 'network_error':
      return t.authErrNetwork;
    case 'verification_failed':
    case undefined:
    default:
      return t.authErrVerificationFailed;
  }
}

function mapMergeError(code: string | undefined, t: UiStrings): string {
  switch (code) {
    case 'unauthenticated':
      return t.authMergeErrUnauthenticated;
    case 'user_not_found':
      return t.authMergeErrUserNotFound;
    case 'rate_limited':
      return t.authMergeErrRateLimited;
    case 'network_error':
      return t.authMergeErrNetwork;
    case 'merge_failed':
    case 'payload_too_large':
    case 'invalid_json':
    case 'forbidden_origin':
    case undefined:
    default:
      return t.authMergeErrFailed;
  }
}

function findNudgeHeader(): HTMLElement | null {
  const settings = document.querySelector('[data-testid="profile-settings-btn"]');
  const leaderboardTitle = document.querySelector('[data-testid="leaderboard-modal"] h2');
  const start = settings ?? leaderboardTitle;
  if (!(start instanceof HTMLElement)) return null;
  let node: HTMLElement | null = start;
  while (node) {
    if (node.classList.contains('justify-between')) return node;
    node = node.parentElement;
  }
  return null;
}

export default function LazyAuthPrompt({
  open,
  nudgeOpen,
  nudgePlacement = 'page-top',
  trigger = 'manual',
  lang,
  uiLang,
  uiStrings,
  darkMode: _darkMode = true,
  currentXp,
  pendingMerge = null,
  onPendingMergeCleared,
  onCloseModal,
  onDismissNudge,
  onOpenModalFromNudge,
  onAuthenticated,
}: LazyAuthPromptProps) {
  const activeUiLang: AppLocale = normalizeEnabledLanguage(uiLang) ?? lang;
  const [loadedStrings, setLoadedStrings] = useState<UiStrings | null>(null);
  const t: UiStrings = uiStrings ?? loadedStrings ?? getSyncUiStrings(activeUiLang);

  useEffect(() => {
    if (uiStrings || activeUiLang === 'tr' || activeUiLang === 'en') {
      setLoadedStrings(null);
      return;
    }
    let active = true;
    void loadUiStrings(activeUiLang).then((strings) => {
      if (active) setLoadedStrings(strings);
    });
    return () => {
      active = false;
    };
  }, [activeUiLang, uiStrings]);

  const reduced = useReducedMotion() === true;
  const [mounted, setMounted] = useState(false);
  const [nudgeHost, setNudgeHost] = useState<HTMLElement | null>(null);
  const [step, setStep] = useState<'email' | 'code' | 'merge-choice'>(
    pendingMerge ? 'merge-choice' : 'email'
  );
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [devOtpCode, setDevOtpCode] = useState<string | null>(null);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [failedMergeMode, setFailedMergeMode] = useState<GuestMergeMode | null>(null);
  const [mergeErrorCode, setMergeErrorCode] = useState<string | null>(null);
  const [existingSummary, setExistingSummary] = useState<AccountProgressSummary | null>(
    pendingMerge?.existingAccountSummary ?? null
  );
  const [guestSummary, setGuestSummary] = useState<AccountProgressSummary | null>(
    pendingMerge?.guestSummary ?? null
  );

  useEscapeClose(open, onCloseModal);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    window.dispatchEvent(new CustomEvent('scrolly-chrome-block', { detail: { open: true } }));
    return () => {
      window.dispatchEvent(new CustomEvent('scrolly-chrome-block', { detail: { open: false } }));
    };
  }, [open]);

  useEffect(() => {
    if (!nudgeOpen || open || nudgePlacement !== 'page-top') return;
    let frame = 0;
    let attempts = 0;
    let host: HTMLElement | null = null;
    const tick = () => {
      const header = findNudgeHeader();
      if (!header) {
        attempts += 1;
        if (attempts < 20) frame = window.requestAnimationFrame(tick);
        return;
      }
      const existing = header.nextElementSibling;
      if (existing instanceof HTMLElement && existing.dataset.authNudgeHost === 'true') {
        host = existing;
      } else {
        host = document.createElement('div');
        host.dataset.authNudgeHost = 'true';
        host.className = 'px-4 pt-3';
        header.insertAdjacentElement('afterend', host);
      }
      setNudgeHost(host);
    };
    tick();
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      host?.remove();
      setNudgeHost(null);
    };
  }, [nudgeOpen, open, nudgePlacement]);

  useEffect(() => {
    if (!pendingMerge) return;
    setExistingSummary(pendingMerge.existingAccountSummary);
    setGuestSummary(pendingMerge.guestSummary);
    setStep('merge-choice');
  }, [pendingMerge]);

  useEffect(() => {
    if (!open) {
      setErrorMsg(null);
      setFailedMergeMode(null);
      setMergeErrorCode(null);
      return;
    }
    if (pendingMerge) {
      setExistingSummary(pendingMerge.existingAccountSummary);
      setGuestSummary(pendingMerge.guestSummary);
      setStep('merge-choice');
    }
    setErrorMsg(null);
    setFailedMergeMode(null);
    setMergeErrorCode(null);
  }, [open, pendingMerge]);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSec]);

  const handleRequestOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg(mapOtpError('invalid_email', t));
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    const res = await requestEmailOtp({ email: cleanEmail, locale: lang, lang });
    setBusy(false);

    if (!res.ok) {
      if (res.cooldownSec > 0) {
        setCooldownSec(res.cooldownSec);
      }
      setErrorMsg(mapOtpError(res.error, t, res.cooldownSec));
      return;
    }

    setEmail(cleanEmail);
    setCooldownSec(res.cooldownSec > 0 ? res.cooldownSec : 60);
    setDevOtpCode(res.devOtpCode ?? null);
    setCode('');
    setStep('code');
  };

  const handleVerifyOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleanCode = code.replace(/\D/g, '').slice(0, 6);
    if (cleanCode.length !== 6) {
      setErrorMsg(t.authErrFullCode);
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    const res = await verifyEmailOtp({
      email: email.trim().toLowerCase(),
      code: cleanCode,
      locale: lang,
      lang,
    });
    setBusy(false);

    if (res.ok && res.needsMergeChoice && res.existingAccountSummary && res.guestSummary) {
      setExistingSummary(res.existingAccountSummary);
      setGuestSummary(res.guestSummary);
      setFailedMergeMode(null);
      setMergeErrorCode(null);
      setStep('merge-choice');
      return;
    }

    if (!res.ok || !res.authenticated || !res.user) {
      setErrorMsg(mapOtpError(res.error, t));
      return;
    }

    setStep('email');
    setCode('');
    setDevOtpCode(null);
    setFailedMergeMode(null);
    setMergeErrorCode(null);
    onPendingMergeCleared?.();
    onAuthenticated(res.user, res.replaceLocal ? 'keep_existing' : 'merge', {
      resetDeviceId: Boolean(res.resetDeviceId),
    });
  };

  const handleResolveMergeChoice = async (mode: GuestMergeMode) => {
    setBusy(true);
    setErrorMsg(null);
    setMergeErrorCode(null);
    const res = await mergeGuestToUser({ mode });
    setBusy(false);

    if (!res.ok || !res.authenticated || !res.user) {
      setFailedMergeMode(mode);
      setMergeErrorCode(res.error ?? 'merge_failed');
      setErrorMsg(mapMergeError(res.error, t));
      return;
    }

    setFailedMergeMode(null);
    setMergeErrorCode(null);
    setStep('email');
    setCode('');
    setDevOtpCode(null);
    setExistingSummary(null);
    setGuestSummary(null);
    onPendingMergeCleared?.();
    onAuthenticated(res.user, mode);
  };

  const surfaceClass = 'border border-cik-line bg-cik-surface text-cik-text';
  const inputClass =
    'border border-cik-line bg-cik-surface-2 text-cik-text placeholder:text-cik-text-3';

  const nudge =
    mounted && nudgeOpen && !open && nudgePlacement === 'page-top' && nudgeHost
      ? createPortal(
          <motion.div
            key="lazy-auth-nudge"
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
            transition={{ duration: reduced ? 0.15 : 0.2 }}
            data-testid="lazy-auth-nudge"
            className="flex items-center gap-2 rounded-cik-lg bg-cik-surface px-3 py-2 text-cik-text shadow-e1"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-cik-md bg-cik-pink text-cik-cta">
              <ShieldCheck size={20} strokeWidth={2} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="cik-footnote text-cik-text">
                {getNudgeHeadline(trigger, t)}
                {currentXp > 0 ? ` (${currentXp} XP)` : ''}
              </p>
              <p className="cik-caption-2 mt-1 text-cik-text-2">{getContextualReason(trigger, t)}</p>
            </div>
            <button
              type="button"
              data-testid="lazy-auth-nudge-cta"
              onClick={onOpenModalFromNudge}
              className="cik-caption-1 inline-flex h-11 shrink-0 items-center rounded-pill bg-cik-cta px-3 text-cik-on-cta"
            >
              {t.authConnectBtn}
            </button>
            <button
              type="button"
              data-testid="lazy-auth-nudge-dismiss"
              onClick={onDismissNudge}
              aria-label={t.rewardedSkipBtn}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-pill text-cik-text-2"
            >
              <X size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          </motion.div>,
          nudgeHost,
        )
      : null;

  const portalRoot = mounted ? document.body : null;

  return (
    <>
      <AnimatePresence>{nudge}</AnimatePresence>

      {portalRoot
        ? createPortal(
            <AnimatePresence>
              {open && (
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="lazy-auth-title"
                  data-testid="lazy-auth-prompt"
                  data-cik-layer="auth-modal"
                  className="pointer-events-auto fixed inset-0 z-[110] flex items-end justify-center sm:items-center sm:p-4"
                >
                  <div
                    aria-hidden="true"
                    className="cik-scrim absolute inset-0 z-0"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseModal();
                    }}
                  />
                  <motion.div
                    initial={reduced ? { opacity: 0 } : { y: '100%' }}
                    animate={reduced ? { opacity: 1 } : { y: 0 }}
                    exit={reduced ? { opacity: 0 } : { y: '100%' }}
                    transition={reduced ? { duration: 0.15 } : { type: 'spring', stiffness: 380, damping: 38 }}
                    onClick={(e) => e.stopPropagation()}
                    className={`cik-sheet pointer-events-auto relative z-10 max-h-[90dvh] w-full max-w-md overflow-y-auto p-5 shadow-e3 ${surfaceClass}`}
                    style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)' }}
                  >
                    <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-cik-line sm:hidden" aria-hidden="true" />
                    <button
                      type="button"
                      data-testid="lazy-auth-close-btn"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onCloseModal();
                      }}
                      aria-label={t.sheetClose}
                      className="pointer-events-auto absolute right-4 top-4 z-30 inline-flex h-11 w-11 cursor-pointer touch-manipulation items-center justify-center rounded-pill bg-cik-surface-2 text-cik-text transition-colors hover:bg-cik-surface"
                    >
                      <X size={20} strokeWidth={2} aria-hidden="true" />
                    </button>

              <div className="flex items-center gap-3 pr-12">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-cik-md bg-cik-pink text-cik-cta">
                  {step === 'email' ? (
                    <Mail size={20} strokeWidth={2} aria-hidden="true" />
                  ) : step === 'code' ? (
                    <KeyRound size={20} strokeWidth={2} aria-hidden="true" />
                  ) : (
                    <ShieldCheck size={20} strokeWidth={2} aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0">
                  <h2 id="lazy-auth-title" className="cik-title-3 text-cik-text">
                    {step === 'email'
                      ? t.authTitleEmail
                      : step === 'code'
                        ? t.authTitleCode
                        : t.authTitleMerge}
                  </h2>
                  <p className="cik-caption-2 mt-1 text-cik-text-2">
                    {step === 'email'
                      ? getContextualReason(trigger, t)
                      : step === 'code'
                        ? formatUiString(t.authSubtitleCode, { email })
                        : t.authSubtitleMerge}
                  </p>
                </div>
              </div>

              {step !== 'merge-choice' && currentXp > 0 && (
                <div className="cik-footnote mt-3 flex items-center gap-2 rounded-cik-md bg-cik-mint px-3 py-2 text-cik-mint-text">
                  <Sparkles size={16} strokeWidth={2} aria-hidden="true" className="shrink-0" />
                  <span>{t.authMergeHint}</span>
                </div>
              )}

              {errorMsg && (
                <div
                  role="alert"
                  data-testid="lazy-auth-error"
                  className="cik-footnote mt-3 flex items-start gap-2.5 rounded-cik-md border border-cik-rose-text/25 bg-cik-rose px-3 py-3 text-cik-rose-text"
                >
                  <AlertCircle size={18} strokeWidth={2} aria-hidden="true" className="mt-0.5 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {step === 'merge-choice' && failedMergeMode && guestSummary && (
                <div
                  data-testid="lazy-auth-merge-preserved"
                  className="cik-caption-2 cik-tabular mt-2.5 flex items-center gap-2.5 rounded-cik-md border border-cik-mint-text/25 bg-cik-mint px-3 py-2.5 text-cik-mint-text"
                >
                  <ShieldCheck size={16} strokeWidth={2} aria-hidden="true" className="shrink-0" />
                  <span>
                    {formatUiString(t.authMergePreservedNotice, {
                      xp: guestSummary.xp.toLocaleString(),
                      streak: guestSummary.streak,
                      saved: guestSummary.savedCount,
                    })}
                  </span>
                </div>
              )}

              {step === 'merge-choice' && existingSummary && guestSummary ? (
                <div data-testid="lazy-auth-merge-choice" className="mt-4 flex flex-col gap-3">
                  <div className="relative grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div
                      data-testid="auth-existing-account-summary"
                      className="rounded-cik-md border border-cik-line bg-cik-surface-2 p-3.5"
                    >
                      <p className="cik-caption-2 font-extrabold uppercase tracking-wider text-cik-text-3">
                        {t.authExistingAccountLabel}
                      </p>
                      <p className="cik-headline mt-1 truncate text-cik-text">
                        {existingSummary.nickname}
                      </p>
                      <p className="cik-caption-1 cik-tabular mt-1 text-cik-text-2">
                        {existingSummary.xp.toLocaleString()} XP · {existingSummary.streak}{' '}
                        {t.streakLabel}
                      </p>
                      <p className="cik-caption-2 cik-tabular mt-0.5 text-cik-text-3">
                        {existingSummary.savedCount} {t.authSavedLikedLabel}
                      </p>
                    </div>

                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute left-1/2 top-1/2 z-10 hidden h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-cik-line bg-cik-surface text-xs font-bold text-cik-text-2 shadow-sm sm:flex"
                    >
                      +
                    </div>

                    <div
                      data-testid="auth-guest-device-summary"
                      className="rounded-cik-md border border-cik-cta/35 bg-cik-pink p-3.5"
                    >
                      <p className="cik-caption-2 font-extrabold uppercase tracking-wider text-cik-cta">
                        {t.authGuestDeviceLabel}
                      </p>
                      <p className="cik-headline mt-1 truncate text-cik-text">
                        {guestSummary.nickname}
                      </p>
                      <p className="cik-caption-1 cik-tabular mt-1 text-cik-text-2">
                        {guestSummary.xp.toLocaleString()} XP · {guestSummary.streak}{' '}
                        {t.streakLabel}
                      </p>
                      <p className="cik-caption-2 cik-tabular mt-0.5 text-cik-text-3">
                        {guestSummary.savedCount} {t.authSavedLikedLabel}
                      </p>
                    </div>
                  </div>

                  <div
                    data-testid="auth-combined-preview"
                    className="cik-footnote cik-tabular rounded-cik-md border border-cik-mint-text/20 bg-cik-mint px-3.5 py-2.5 text-center font-semibold text-cik-mint-text"
                  >
                    {formatUiString(t.authCombinedPreview, {
                      xp: (existingSummary.xp + guestSummary.xp).toLocaleString(),
                      streak: Math.max(existingSummary.streak, guestSummary.streak),
                      saved: existingSummary.savedCount + guestSummary.savedCount,
                    })}
                  </div>

                  {(() => {
                    const retryMerge = failedMergeMode === 'merge';
                    const retryKeepExisting = failedMergeMode === 'keep_existing';

                    return (
                      <div className="mt-1 flex flex-col gap-2.5">
                        {mergeErrorCode === 'unauthenticated' ? (
                          <button
                            type="button"
                            disabled={busy}
                            data-testid="auth-choice-reverify"
                            onClick={() => {
                              setStep('email');
                              setErrorMsg(null);
                              setFailedMergeMode(null);
                              setMergeErrorCode(null);
                              setExistingSummary(null);
                              setGuestSummary(null);
                              onPendingMergeCleared?.();
                            }}
                            className="cik-headline flex min-h-[48px] w-full items-center justify-center gap-2 rounded-pill bg-cik-cta px-4 py-2.5 text-cik-on-cta disabled:opacity-60"
                          >
                            <Mail size={16} strokeWidth={2} aria-hidden="true" />
                            <span>{t.authVerifyEmailAgainBtn}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            data-testid="auth-choice-merge-both"
                            onClick={() => void handleResolveMergeChoice('merge')}
                            className="cik-headline cik-tabular flex min-h-[48px] w-full items-center justify-center gap-2 rounded-pill bg-cik-cta px-4 py-2.5 text-center text-cik-on-cta transition-opacity disabled:opacity-60"
                          >
                            {retryMerge ? (
                              <RefreshCw
                                size={18}
                                strokeWidth={2}
                                aria-hidden="true"
                                className={`shrink-0 ${busy ? 'animate-spin' : ''}`}
                              />
                            ) : (
                              <Sparkles size={16} strokeWidth={2} aria-hidden="true" className="shrink-0" />
                            )}
                            <span>
                              {busy && !retryKeepExisting
                                ? t.authMergingBtn
                                : retryMerge
                                  ? guestSummary.xp > 0
                                    ? formatUiString(t.authRetryMergeXpBtn, {
                                        xp: guestSummary.xp.toLocaleString(),
                                      })
                                    : formatUiString(t.authRetryMergeSavedBtn, {
                                        count: guestSummary.savedCount,
                                      })
                                  : guestSummary.xp > 0
                                    ? formatUiString(t.authMergeBothXpBtn, {
                                        xp: guestSummary.xp.toLocaleString(),
                                      })
                                    : formatUiString(t.authMergeBothSavedBtn, {
                                        count: guestSummary.savedCount,
                                      })}
                            </span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={busy}
                          data-testid="auth-choice-keep-existing"
                          onClick={() => void handleResolveMergeChoice('keep_existing')}
                          className="cik-headline cik-tabular flex min-h-[48px] w-full items-center justify-center gap-2 rounded-pill border border-cik-line bg-cik-surface px-4 py-2.5 text-center text-cik-text transition-colors hover:bg-cik-surface-2 disabled:opacity-60"
                        >
                          {retryKeepExisting ? (
                            <RefreshCw
                              size={18}
                              strokeWidth={2}
                              aria-hidden="true"
                              className={`shrink-0 ${busy ? 'animate-spin' : ''}`}
                            />
                          ) : (
                            <CheckCircle2 size={16} strokeWidth={2} aria-hidden="true" className="shrink-0" />
                          )}
                          <span>
                            {retryKeepExisting
                              ? formatUiString(t.authRetryKeepExistingBtn, {
                                  xp: existingSummary.xp.toLocaleString(),
                                })
                              : formatUiString(t.authKeepExistingBtn, {
                                  xp: existingSummary.xp.toLocaleString(),
                                })}
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={busy}
                          data-testid="auth-choice-decide-later"
                          onClick={onCloseModal}
                          className="cik-caption-1 w-full py-1.5 text-center font-medium text-cik-text-2 transition-colors hover:text-cik-text disabled:opacity-60"
                        >
                          {t.authDecideLaterBtn}
                        </button>
                      </div>
                    );
                  })()}
                </div>
              ) : step === 'email' ? (
                <form noValidate onSubmit={handleRequestOtp} className="mt-4 flex flex-col gap-3">
                  <div>
                    <label htmlFor="lazy-auth-email" className="cik-caption-2 mb-2 block text-cik-text-2">
                      {t.authEmailLabel}
                    </label>
                    <input
                      id="lazy-auth-email"
                      data-testid="lazy-auth-email-input"
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      aria-invalid={Boolean(errorMsg)}
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (errorMsg) setErrorMsg(null);
                      }}
                      placeholder={t.authEmailPlaceholder}
                      className={`pointer-events-auto relative z-10 w-full touch-manipulation rounded-cik-md px-4 py-3 text-[16px] font-semibold leading-6 ${inputClass}`}
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    data-testid="lazy-auth-send-otp-btn"
                    className="cik-headline flex h-11 w-full items-center justify-center gap-2 rounded-pill bg-cik-cta px-4 text-cik-on-cta disabled:opacity-60"
                  >
                    <Mail size={16} strokeWidth={2} aria-hidden="true" />
                    <span>{busy ? t.authSendingBtn : t.authSendCodeBtn}</span>
                  </button>

                  <p className="cik-caption-2 text-center text-cik-text-3">
                    {t.authNoPasswordNote}
                  </p>
                </form>
              ) : (
                <form noValidate onSubmit={handleVerifyOtp} className="mt-4 flex flex-col gap-3">
                  {devOtpCode && (
                    <button
                      type="button"
                      data-testid="lazy-auth-dev-otp"
                      onClick={() => setCode(devOtpCode)}
                      className="cik-footnote flex h-11 w-full items-center justify-between gap-2 rounded-cik-md bg-cik-butter px-3 text-cik-butter-text"
                    >
                      <span>
                        {t.authDevCodeLabel}{' '}
                        <strong className="cik-tabular tracking-widest">{devOtpCode}</strong>
                      </span>
                      <span className="underline">{t.authFillBtn}</span>
                    </button>
                  )}

                  <div>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <label htmlFor="lazy-auth-code" className="cik-caption-2 text-cik-text-2">
                        {t.authCodeLabel}
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setStep('email');
                          setErrorMsg(null);
                        }}
                        className="cik-caption-2 inline-flex h-11 items-center gap-1 text-cik-cta"
                      >
                        <ArrowLeft size={16} strokeWidth={2} aria-hidden="true" />
                        <span>{t.authChangeEmailBtn}</span>
                      </button>
                    </div>
                    <input
                      id="lazy-auth-code"
                      data-testid="lazy-auth-code-input"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      autoComplete="one-time-code"
                      maxLength={6}
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="123456"
                      className={`cik-tabular pointer-events-auto relative z-10 w-full touch-manipulation rounded-cik-md px-4 py-3 text-center text-[16px] font-bold tracking-widest ${inputClass}`}
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={busy || code.replace(/\D/g, '').length !== 6}
                    data-testid="lazy-auth-verify-btn"
                    className="cik-headline flex h-11 w-full items-center justify-center gap-2 rounded-pill bg-cik-cta px-4 text-cik-on-cta disabled:opacity-60"
                  >
                    <CheckCircle2 size={16} strokeWidth={2} aria-hidden="true" />
                    <span>{busy ? t.authCheckingBtn : t.authVerifyBtn}</span>
                  </button>

                  <div className="cik-footnote flex items-center justify-between text-cik-text-2">
                    <span>
                      {cooldownSec > 0
                        ? formatUiString(t.authResendIn, { sec: cooldownSec })
                        : t.authDidNotReceiveCode}
                    </span>
                    <button
                      type="button"
                      disabled={busy || cooldownSec > 0}
                      data-testid="lazy-auth-resend-btn"
                      onClick={() => void handleRequestOtp()}
                      className="cik-footnote inline-flex h-11 items-center text-cik-cta disabled:opacity-40"
                    >
                      {t.authResendBtn}
                    </button>
                  </div>
                </form>
              )}
                  </motion.div>
                </div>
              )}
            </AnimatePresence>,
            portalRoot,
          )
        : null}
    </>
  );
}
