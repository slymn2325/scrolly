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
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { Language } from '@/i18n/translations';
import { mergeGuestToUser, requestEmailOtp, verifyEmailOtp } from '@/lib/authClient';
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
  | 'manual'
  | 'studio_publish'
  | 'studio_ai'
  | 'studio_account';

export function isStudioAuthTrigger(trigger: string | undefined): boolean {
  return (
    trigger === 'studio_publish' ||
    trigger === 'studio_ai' ||
    trigger === 'studio_account'
  );
}

interface LazyAuthPromptProps {
  open: boolean;
  nudgeOpen: boolean;
  /** Mobile Profile/Leaderboard tops only — never a sticky desktop overlay */
  nudgePlacement?: 'page-top' | 'hidden';
  trigger?: AuthTriggerSource | string;
  lang: Language;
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

function getEmailStepTitle(trigger: string | undefined, lang: Language): string {
  if (trigger === 'studio_publish') {
    return lang === 'tr'
      ? 'Hikâyeni yayınlamak için giriş yap'
      : 'Sign in to publish your story';
  }
  if (trigger === 'studio_ai') {
    return lang === 'tr'
      ? 'AI kart üretimini açmak için giriş yap'
      : 'Sign in to unlock AI card generation';
  }
  if (trigger === 'studio_account') {
    return lang === 'tr'
      ? 'Creator Studio hesabına giriş yap'
      : 'Sign in to Creator Studio';
  }
  return lang === 'tr' ? 'E-posta ile hesabını bağla' : 'Link your account';
}

function getContextualReason(trigger: string | undefined, lang: Language): string {
  if (trigger === 'studio_publish') {
    return lang === 'tr'
      ? 'Yerel taslağını kaybetmeden yayınlamak, tek satır <iframe> embed kodunu almak ve ayda 2 ücretsiz AI hikâye açmak için e-posta kodu ile doğrula.'
      : 'Verify with email OTP to publish your local draft, get your 1-line <iframe> embed, and unlock 2 free monthly AI stories.';
  }
  if (trigger === 'studio_ai') {
    return lang === 'tr'
      ? 'Ayda 2 ücretsiz AI hikâye üretimini açmak için e-posta kodu ile doğrula. Mevcut yerel taslağın korunur.'
      : 'Verify with email OTP to unlock 2 free monthly AI story generations. Your local draft stays intact.';
  }
  if (trigger === 'studio_account') {
    return lang === 'tr'
      ? 'Hikâyelerini bulutta saklamak, yayınlanan embedlerini yönetmek ve ayda 2 ücretsiz AI hikâye açmak için e-posta ile giriş yap.'
      : 'Sign in with email OTP to save drafts to the cloud, manage published embeds, and unlock 2 free monthly AI stories.';
  }
  if (trigger === 'quiz') {
    return lang === 'tr'
      ? 'Quiz skorun ve XP ilerlemen tüm cihazlarında saklansın.'
      : 'Keep your quiz scores and XP synced across all your devices.';
  }
  if (trigger === 'save') {
    return lang === 'tr'
      ? 'Kaydettiğin kartları ve kelime defterini kaybetmemek için bağla.'
      : 'Link an email so your saved facts and word notebook stay backed up.';
  }
  if (trigger === 'leaderboard' || trigger === 'duel') {
    return lang === 'tr'
      ? 'Lig sıralamanı ve 1v1 geçmişini e-posta ile güvenceye al.'
      : 'Protect your league rank and 1v1 duel progress with your email.';
  }
  return lang === 'tr'
    ? 'Misafir ilerlemeni (XP, seri, kayıtlar ve kelimeler) sıfır kayıpla hesabına aktar.'
    : 'Sync your guest XP, streak, saved cards, and word notebook with one code.';
}

function getNudgeHeadline(trigger: string | undefined, lang: Language): string {
  if (trigger === 'studio_publish') {
    return lang === 'tr' ? 'Taslağını yayınla' : 'Publish your draft';
  }
  if (trigger === 'studio_ai') {
    return lang === 'tr' ? 'AI hikâye üretimini aç' : 'Unlock AI generation';
  }
  if (trigger === 'studio_account') {
    return lang === 'tr' ? 'Stüdyo hesabına giriş yap' : 'Sign in to Studio';
  }
  if (trigger === 'quiz') {
    return lang === 'tr' ? 'Quiz XP puanını kaydet' : 'Save your quiz XP';
  }
  if (trigger === 'save') {
    return lang === 'tr' ? 'Kayıtlarını bulutta sakla' : 'Back up your saves';
  }
  if (trigger === 'leaderboard' || trigger === 'duel') {
    return lang === 'tr' ? 'Sıralama kimliğini koru' : 'Protect your rank';
  }
  return lang === 'tr' ? 'İlerlemeni hesabına bağla' : 'Link your progress';
}

function mapOtpError(code: string | undefined, lang: Language, cooldownSec?: number): string {
  switch (code) {
    case 'invalid_email':
      return lang === 'tr'
        ? 'Lütfen geçerli bir e-posta adresi gir.'
        : 'Please enter a valid email address.';
    case 'disposable_email':
      return lang === 'tr'
        ? 'Geçici/tek kullanımlık e-posta adresleri kabul edilmiyor.'
        : 'Disposable or temporary email domains are not allowed.';
    case 'cooldown':
    case 'rate_limited':
      return lang === 'tr'
        ? `Çok sık deneme yapıldı. ${cooldownSec ? `${cooldownSec} sn` : 'Biraz'} sonra tekrar dene.`
        : `Please wait ${cooldownSec ? `${cooldownSec}s` : 'a moment'} before trying again.`;
    case 'invalid_code':
    case 'code_mismatch':
      return lang === 'tr'
        ? 'Kod hatalı. Lütfen 6 haneli kodu kontrol et.'
        : 'Incorrect code. Please check the 6-digit code and try again.';
    case 'code_expired':
      return lang === 'tr'
        ? 'Bu kodun süresi doldu. Yeni kod isteyebilirsin.'
        : 'This code has expired. Request a fresh one.';
    case 'too_many_attempts':
      return lang === 'tr'
        ? 'Çok fazla hatalı deneme. Yeni bir doğrulama kodu iste.'
        : 'Too many invalid attempts. Please request a new code.';
    case 'mail_unavailable':
    case 'delivery_failed':
      return lang === 'tr'
        ? 'E-posta servisi şu anda yanıt vermiyor. Lütfen biraz sonra tekrar dene.'
        : 'Email delivery is temporarily unavailable. Please try again shortly.';
    case 'network_error':
      return lang === 'tr'
        ? 'Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.'
        : 'Could not reach server. Check your connection and try again.';
    case 'verification_failed':
    case undefined:
      return lang === 'tr'
        ? 'İşlem tamamlanamadı. Bağlantını kontrol edip tekrar dene.'
        : 'Could not complete request. Check your connection and try again.';
    default:
      return code;
  }
}

function mapMergeError(code: string | undefined, lang: Language): string {
  switch (code) {
    case 'unauthenticated':
      return lang === 'tr'
        ? 'Doğrulama oturumun sona erdi. Misafir ilerlemen bu cihazda güvende; devam etmek için e-postanı tekrar doğrula.'
        : 'Your verification session expired. Your guest progress is safe on this device — verify your email again to finish.';
    case 'user_not_found':
      return lang === 'tr'
        ? 'Birleştirmeyi tamamlamak için hesabın bulunamadı. Hiçbir şey kaybolmadı, güvenle tekrar deneyebilirsin.'
        : 'We could not find your account to complete the merge. Nothing was lost and you can retry safely.';
    case 'rate_limited':
      return lang === 'tr'
        ? 'Şu anda çok fazla deneme yapıldı. Hiçbir şey kaybolmadı — birkaç saniye bekleyip tekrar dene.'
        : 'Too many merge attempts right now. Nothing was lost — please wait a moment and retry safely.';
    case 'network_error':
      return lang === 'tr'
        ? 'Sunucuya ulaşılamadı. Misafir ilerlemen bu cihazda güvende — bağlantını kontrol edip tekrar dene.'
        : 'Could not reach the server. Nothing was lost — check your connection and retry safely.';
    case 'merge_failed':
    case 'payload_too_large':
    case 'invalid_json':
    case 'forbidden_origin':
    case undefined:
    default:
      return lang === 'tr'
        ? 'Bir sunucu sorunu nedeniyle ilerlemeni birleştiremedik. Hiçbir şey kaybolmadı ve güvenle tekrar deneyebilirsin.'
        : 'We could not finish combining your progress due to a server issue. Nothing was lost and you can retry safely.';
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
  darkMode: _darkMode = true,
  currentXp,
  pendingMerge = null,
  onPendingMergeCleared,
  onCloseModal,
  onDismissNudge,
  onOpenModalFromNudge,
  onAuthenticated,
}: LazyAuthPromptProps) {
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
  const [mergeFailed, setMergeFailed] = useState(false);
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
      setMergeErrorCode(null);
      return;
    }
    if (pendingMerge) {
      setExistingSummary(pendingMerge.existingAccountSummary);
      setGuestSummary(pendingMerge.guestSummary);
      setStep('merge-choice');
    }
    setErrorMsg(null);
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
      setErrorMsg(mapOtpError('invalid_email', lang));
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
      setErrorMsg(mapOtpError(res.error, lang, res.cooldownSec));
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
      setErrorMsg(
        lang === 'tr'
          ? '6 haneli sayısal kodu eksiksiz gir.'
          : 'Enter the full 6-digit numeric code.'
      );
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
      setMergeFailed(false);
      setMergeErrorCode(null);
      setStep('merge-choice');
      return;
    }

    if (!res.ok || !res.authenticated || !res.user) {
      setErrorMsg(mapOtpError(res.error, lang));
      return;
    }

    setStep('email');
    setCode('');
    setDevOtpCode(null);
    setMergeFailed(false);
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
      setMergeFailed(true);
      setMergeErrorCode(res.error ?? 'merge_failed');
      setErrorMsg(mapMergeError(res.error, lang));
      return;
    }

    setMergeFailed(false);
    setMergeErrorCode(null);
    setStep('email');
    setCode('');
    setDevOtpCode(null);
    setExistingSummary(null);
    setGuestSummary(null);
    onPendingMergeCleared?.();
    onAuthenticated(res.user, 'keep_existing');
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
                {getNudgeHeadline(trigger, lang)}
                {currentXp > 0 ? ` (${currentXp} XP)` : ''}
              </p>
              <p className="cik-caption-2 mt-1 text-cik-text-2">{getContextualReason(trigger, lang)}</p>
            </div>
            <button
              type="button"
              data-testid="lazy-auth-nudge-cta"
              onClick={onOpenModalFromNudge}
              className="cik-caption-1 inline-flex h-11 shrink-0 items-center rounded-pill bg-cik-cta px-3 text-cik-on-cta"
            >
              {lang === 'tr' ? 'Bağla' : 'Connect'}
            </button>
            <button
              type="button"
              data-testid="lazy-auth-nudge-dismiss"
              onClick={onDismissNudge}
              aria-label={lang === 'tr' ? 'Şimdi değil' : 'Not now'}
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
                    <button
                      type="button"
                      data-testid="lazy-auth-close-btn"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onCloseModal();
                      }}
                      aria-label={lang === 'tr' ? 'Kapat' : 'Close'}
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
                      ? getEmailStepTitle(trigger, lang)
                      : step === 'code'
                        ? lang === 'tr'
                          ? '6 haneli kod'
                          : '6-digit code'
                        : lang === 'tr'
                          ? 'Hesabını bağlamayı tamamla'
                          : 'Finish linking your account'}
                  </h2>
                  <p className="cik-caption-2 mt-1 text-cik-text-2">
                    {step === 'email'
                      ? getContextualReason(trigger, lang)
                      : step === 'code'
                        ? lang === 'tr'
                          ? `${email} adresine gönderilen kodu gir.`
                          : `Enter the code sent to ${email}.`
                        : lang === 'tr'
                          ? 'E-postan doğrulandı; işlemi tamamlayana kadar misafir ilerlemen güvenle korunuyor.'
                          : 'Your email is verified, and your guest progress is paused safely until you finish.'}
                  </p>
                </div>
              </div>

              {step !== 'merge-choice' && currentXp > 0 && !isStudioAuthTrigger(trigger) && (
                <div className="cik-footnote mt-3 flex items-center gap-2 rounded-cik-md bg-cik-mint px-3 py-2 text-cik-mint-text">
                  <Sparkles size={16} strokeWidth={2} aria-hidden="true" className="shrink-0" />
                  <span>
                    {lang === 'tr'
                      ? 'Doğrulama sonrası mevcut hesabınla devam edebilir veya bu cihazdaki ilerlemeni birleştirebilirsin.'
                      : "You can keep your existing account or merge this device's progress after verifying."}
                  </span>
                </div>
              )}

              {errorMsg && (
                <div
                  role="alert"
                  data-testid="lazy-auth-error"
                  className="cik-footnote mt-3 flex items-start gap-2 rounded-cik-md border border-cik-rose-text/25 bg-cik-rose px-3 py-3 text-cik-rose-text"
                >
                  <AlertCircle size={16} strokeWidth={2} aria-hidden="true" className="mt-1 shrink-0" />
                  <span>{errorMsg}</span>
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
                        {lang === 'tr' ? 'Kayıtlı Hesabın' : 'Your Existing Account'}
                      </p>
                      <p className="cik-headline mt-1.5 truncate text-cik-text">
                        {existingSummary.nickname}
                      </p>
                      <p className="cik-caption-1 cik-tabular mt-1 text-cik-text-2">
                        {existingSummary.xp.toLocaleString()} XP · {existingSummary.streak}{' '}
                        {lang === 'tr' ? 'gün seri' : 'day streak'}
                      </p>
                      <p className="cik-caption-2 cik-tabular mt-0.5 text-cik-text-3">
                        {existingSummary.savedCount}{' '}
                        {lang === 'tr' ? 'kaydedilen / beğenilen' : 'saved / liked'}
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
                      className="rounded-cik-md border border-cik-cta/25 bg-cik-pink p-3.5"
                    >
                      <p className="cik-caption-2 font-extrabold uppercase tracking-wider text-cik-cta">
                        {lang === 'tr'
                          ? 'Bu Cihazdaki Misafir İlerlemen'
                          : 'Guest Progress on This Device'}
                      </p>
                      <p className="cik-headline mt-1.5 truncate text-cik-text">
                        {guestSummary.nickname}
                      </p>
                      <p className="cik-caption-1 cik-tabular mt-1 text-cik-text-2">
                        {guestSummary.xp.toLocaleString()} XP · {guestSummary.streak}{' '}
                        {lang === 'tr' ? 'gün seri' : 'day streak'}
                      </p>
                      <p className="cik-caption-2 cik-tabular mt-0.5 text-cik-text-3">
                        {guestSummary.savedCount}{' '}
                        {lang === 'tr' ? 'kaydedilen / beğenilen' : 'saved / liked'}
                      </p>
                    </div>
                  </div>

                  <div
                    data-testid="auth-combined-preview"
                    className="cik-footnote cik-tabular rounded-cik-md border border-cik-mint-text/20 bg-cik-mint px-3.5 py-2.5 text-center font-semibold text-cik-mint-text"
                  >
                    {lang === 'tr'
                      ? `Birleşik sonuç: ${(existingSummary.xp + guestSummary.xp).toLocaleString()} XP · ${Math.max(existingSummary.streak, guestSummary.streak)} gün seri · ${existingSummary.savedCount + guestSummary.savedCount} kaydedilen / beğenilen`
                      : `Combined result: ${(existingSummary.xp + guestSummary.xp).toLocaleString()} XP · ${Math.max(existingSummary.streak, guestSummary.streak)} day streak · ${existingSummary.savedCount + guestSummary.savedCount} saved / liked`}
                  </div>

                  <div className="mt-1 flex flex-col gap-2.5">
                    {mergeErrorCode === 'unauthenticated' ? (
                      <button
                        type="button"
                        disabled={busy}
                        data-testid="auth-choice-reverify"
                        onClick={() => {
                          setStep('email');
                          setErrorMsg(null);
                          setMergeFailed(false);
                          setMergeErrorCode(null);
                          setExistingSummary(null);
                          setGuestSummary(null);
                          onPendingMergeCleared?.();
                        }}
                        className="cik-headline flex min-h-11 w-full items-center justify-center gap-2 rounded-pill bg-cik-cta px-4 text-cik-on-cta disabled:opacity-60"
                      >
                        <Mail size={16} strokeWidth={2} aria-hidden="true" />
                        <span>
                          {lang === 'tr' ? 'E-postayı tekrar doğrula' : 'Verify email again'}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        data-testid="auth-choice-merge-both"
                        onClick={() => void handleResolveMergeChoice('merge')}
                        className="cik-headline flex min-h-11 w-full items-center justify-center gap-2 rounded-pill bg-cik-cta px-4 text-cik-on-cta disabled:opacity-60"
                      >
                        <Sparkles size={16} strokeWidth={2} aria-hidden="true" />
                        <span>
                          {busy
                            ? lang === 'tr'
                              ? 'Birleştiriliyor...'
                              : 'Merging...'
                            : mergeFailed
                              ? lang === 'tr'
                                ? `Birleştirmeyi şimdi tekrar dene (${
                                    guestSummary.xp > 0
                                      ? `+${guestSummary.xp.toLocaleString()} XP`
                                      : `${guestSummary.savedCount} kayıt`
                                  })`
                                : `Retry merge now (${
                                    guestSummary.xp > 0
                                      ? `+${guestSummary.xp.toLocaleString()} XP`
                                      : `${guestSummary.savedCount} saved`
                                  })`
                              : lang === 'tr'
                                ? `İlerlemeyi şimdi birleştir (${
                                    guestSummary.xp > 0
                                      ? `+${guestSummary.xp.toLocaleString()} XP`
                                      : `${guestSummary.savedCount} kayıt`
                                  })`
                                : `Merge progress now (${
                                    guestSummary.xp > 0
                                      ? `+${guestSummary.xp.toLocaleString()} XP`
                                      : `${guestSummary.savedCount} saved`
                                  })`}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={busy}
                      data-testid="auth-choice-keep-existing"
                      onClick={() => void handleResolveMergeChoice('keep_existing')}
                      className="cik-headline flex min-h-11 w-full items-center justify-center gap-2 rounded-pill border border-cik-line bg-cik-surface px-4 text-cik-text transition-colors hover:bg-cik-surface-2 disabled:opacity-60"
                    >
                      <span>
                        {lang === 'tr'
                          ? `Yalnızca mevcut hesabı koru (${existingSummary.xp.toLocaleString()} XP)`
                          : `Keep existing account only (${existingSummary.xp.toLocaleString()} XP)`}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      data-testid="auth-choice-decide-later"
                      onClick={onCloseModal}
                      className="cik-caption-1 w-full py-1.5 text-center font-medium text-cik-text-2 transition-colors hover:text-cik-text disabled:opacity-60"
                    >
                      {lang === 'tr'
                        ? 'Daha sonra karar ver ve misafir olarak devam et'
                        : 'Decide later and keep browsing as guest'}
                    </button>
                  </div>
                </div>
              ) : step === 'email' ? (
                <form noValidate onSubmit={handleRequestOtp} className="mt-4 flex flex-col gap-3">
                  <div>
                    <label htmlFor="lazy-auth-email" className="cik-caption-2 mb-2 block text-cik-text-2">
                      {lang === 'tr' ? 'E-posta Adresi' : 'Email Address'}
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
                      placeholder={lang === 'tr' ? 'ornek@eposta.com' : 'you@example.com'}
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
                    <span>{busy ? (lang === 'tr' ? 'Gönderiliyor' : 'Sending') : lang === 'tr' ? 'Kodu gönder' : 'Send code'}</span>
                  </button>

                  <p className="cik-caption-2 text-center text-cik-text-3">
                    {lang === 'tr'
                      ? 'Şifre yok. Tek kullanımlık doğrulama kodu.'
                      : 'No password. A single-use verification code.'}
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
                        {lang === 'tr' ? 'Geliştirici kodu:' : 'Dev code:'}{' '}
                        <strong className="cik-tabular tracking-widest">{devOtpCode}</strong>
                      </span>
                      <span className="underline">{lang === 'tr' ? 'Doldur' : 'Fill'}</span>
                    </button>
                  )}

                  <div>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <label htmlFor="lazy-auth-code" className="cik-caption-2 text-cik-text-2">
                        {lang === 'tr' ? '6 Haneli Kod' : '6-Digit Code'}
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
                        <span>{lang === 'tr' ? 'E-postayı değiştir' : 'Change email'}</span>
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
                    <span>{busy ? (lang === 'tr' ? 'Doğrulanıyor' : 'Checking') : lang === 'tr' ? 'Doğrula' : 'Verify'}</span>
                  </button>

                  <div className="cik-footnote flex items-center justify-between text-cik-text-2">
                    <span>
                      {cooldownSec > 0
                        ? lang === 'tr'
                          ? `Tekrar gönder: ${cooldownSec} sn`
                          : `Resend in ${cooldownSec}s`
                        : lang === 'tr'
                          ? 'Kod gelmedi mi?'
                          : "Didn't receive a code?"}
                    </span>
                    <button
                      type="button"
                      disabled={busy || cooldownSec > 0}
                      data-testid="lazy-auth-resend-btn"
                      onClick={() => void handleRequestOtp()}
                      className="cik-footnote inline-flex h-11 items-center text-cik-cta disabled:opacity-40"
                    >
                      {lang === 'tr' ? 'Yeni kod' : 'Resend'}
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
