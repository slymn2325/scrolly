'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  FolderKanban,
  Loader2,
  Lock,
  Sparkles,
  X,
} from 'lucide-react';
import { CLIENT_FETCH_TIMEOUTS, clientFetch } from '@/lib/clientFetch';
import {
  resolveCountryFromClient,
  resolveRegionalPricing,
} from '@/lib/regionalPricing';
import type { StudioWaitlistTriggerSource } from '@/lib/studioWaitlist';
import type { StoryLanguage } from '@/types/story';

interface StudioProUpgradeModalProps {
  open: boolean;
  triggerSource: StudioWaitlistTriggerSource;
  language: StoryLanguage;
  userEmail: string;
  userName?: string;
  initialCountry?: string | null;
  onClose: () => void;
  onOpenMyStories?: () => void;
}

interface TriggerCopy {
  titleTr: string;
  titleEn: string;
  subtitleTr: string;
  subtitleEn: string;
}

const TRIGGER_COPY: Record<StudioWaitlistTriggerSource, TriggerCopy> = {
  ai_limit: {
    titleTr: 'Starter AI üretim sınırına ulaştın',
    titleEn: 'You reached your Starter AI limit',
    subtitleTr:
      'Sınırsız üretimle devam et. Stüdyo hesabın için anında Pro öncelikli erişim talep et.',
    subtitleEn:
      'Keep creating without limits. Request instant Pro access for your studio account.',
  },
  story_limit: {
    titleTr: '3 yayında hikâye sınırına ulaştın',
    titleEn: 'You reached your 3 active story limit',
    subtitleTr:
      'Sınırsız hikâye yayınlamak için Pro öncelikli erişim iste veya mevcut hikâyelerinden yer aç.',
    subtitleEn:
      'Request Pro priority access for unlimited active stories, or manage existing stories to free a slot.',
  },
  final_slide_cta: {
    titleTr: 'Son Slayt CTA’yı Pro ile aç',
    titleEn: 'Unlock Final Slide CTA with Pro',
    subtitleTr:
      'Okuyucuları son slaytta bültenine veya hedef sayfana yönlendir. Hesabın için Pro erişimi iste.',
    subtitleEn:
      'Convert readers with newsletter signups or link buttons on your final slide. Request Pro access below.',
  },
  brand_theme: {
    titleTr: 'Özel Marka Temasını Pro ile aç',
    titleEn: 'Unlock Custom Brand Theme with Pro',
    subtitleTr:
      'Kendi logon ve yayın adınla özel markalı hikâyeler yayınla. Stüdyo hesabın için Pro erişimi iste.',
    subtitleEn:
      'Publish stories with your own logo and publication name. Request Pro priority access for your account.',
  },
  hide_branding: {
    titleTr: 'Scrolly.live alt bilgisini Pro ile gizle',
    titleEn: 'Hide Scrolly.live footer with Pro',
    subtitleTr:
      'Sitende tamamen özel markalı (white-label) oynatıcı sun. Pro öncelikli erişim listesine katıl.',
    subtitleEn:
      'Deliver a clean white-label player on your site. Join Pro priority access with one click.',
  },
  allowed_embed_domains: {
    titleTr: 'Embed Alan Adı Kontrolünü Pro ile aç',
    titleEn: 'Unlock Embed Domain Controls with Pro',
    subtitleTr:
      'Hikâyelerinin yalnızca izin verdiğin domainlerde gömülmesini sağla. Pro erişimi talep et.',
    subtitleEn:
      'Restrict iframe embeds to your approved domains. Request Pro priority access for your studio account.',
  },
  quota_pill: {
    titleTr: 'Scrolly Studio Pro’ya Yükselt',
    titleEn: 'Upgrade to Scrolly Studio Pro',
    subtitleTr:
      'Sınırsız AI üretimi, sınırsız hikâye ve özel markalı oynatıcı için öncelikli erişim talep et.',
    subtitleEn:
      'Unlock unlimited AI decks, unlimited live stories, and white-label controls for your studio account.',
  },
  landing_pricing: {
    titleTr: 'Scrolly Studio Pro’ya Yükselt',
    titleEn: 'Upgrade to Scrolly Studio Pro',
    subtitleTr:
      'Sınırsız AI üretimi ve özel markalı oynatıcı için öncelikli erişim talep et.',
    subtitleEn:
      'Request Pro priority access for unlimited AI generations and white-label embeds.',
  },
  unknown: {
    titleTr: 'Scrolly Studio Pro’ya Yükselt',
    titleEn: 'Upgrade to Scrolly Studio Pro',
    subtitleTr:
      'Sınırsız üretimle devam et. Stüdyo hesabın için Pro öncelikli erişim talep et.',
    subtitleEn:
      'Keep creating without limits. Request Pro priority access for your studio account.',
  },
};

export default function StudioProUpgradeModal({
  open,
  triggerSource,
  language,
  userEmail,
  userName = '',
  initialCountry = null,
  onClose,
  onOpenMyStories,
}: StudioProUpgradeModalProps) {
  const isTr = language === 'tr';
  const [detectedCountry, setDetectedCountry] = useState<string>(
    () => initialCountry || (language === 'tr' ? 'TR' : 'US')
  );
  const [email, setEmail] = useState<string>(userEmail);
  const [organization, setOrganization] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitted, setSubmitted] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (initialCountry) return;
    setDetectedCountry(resolveCountryFromClient(language));
  }, [initialCountry, language]);

  useEffect(() => {
    if (open) {
      setEmail(userEmail);
      setErrorMsg(null);
      setSubmitted(false);
    }
  }, [open, userEmail, triggerSource]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const pricing = useMemo(
    () =>
      resolveRegionalPricing({
        countryCode: detectedCountry,
        language,
      }),
    [detectedCountry, language]
  );

  if (!open) return null;

  const copy = TRIGGER_COPY[triggerSource] ?? TRIGGER_COPY.quota_pill;
  const benefits = isTr
    ? [
        'Sınırsız AI hikâye üretimi',
        'Sınırsız yayında hikâye',
        'Özel markalı oynatıcı & özel logo',
        'Son Slayt CTA & embed alan adı kontrolü',
      ]
    : [
        'Unlimited AI story generations',
        'Unlimited active published stories',
        'White-label player & custom logo',
        'Final Slide CTA & embed domain controls',
      ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setErrorMsg(
        isTr ? 'Lütfen geçerli bir e-posta adresi girin.' : 'Please enter a valid email address.'
      );
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await clientFetch('/api/studio/waitlist', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        timeoutMs: CLIENT_FETCH_TIMEOUTS.default,
        body: JSON.stringify({
          email: cleanEmail,
          name: userName.trim(),
          organization: organization.trim(),
          triggerSource,
          currency: pricing.currency,
          countryCode: pricing.countryCode,
          language,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setErrorMsg(
          isTr
            ? 'Talep gönderilemedi. Lütfen tekrar deneyin.'
            : 'Could not submit your request. Please try again.'
        );
        return;
      }
      setSubmitted(true);
    } catch {
      setErrorMsg(
        isTr
          ? 'Ağ hatası oluştu. Lütfen tekrar deneyin.'
          : 'Network error while submitting request.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="studio-pro-modal-title"
      data-testid="studio-pro-upgrade-modal"
      className="cik-scrim fixed inset-0 z-[100] flex items-center justify-center p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-[480px] rounded-3xl border border-cik-line bg-cik-bg-elevated p-6 text-cik-text shadow-e3 sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top-Right Close Button */}
        <button
          type="button"
          data-testid="studio-pro-modal-close"
          aria-label={isTr ? 'Kapat' : 'Close modal'}
          onClick={onClose}
          className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-pill text-cik-text-2 transition hover:bg-cik-surface-2 hover:text-cik-text"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>

        {/* Header: Butter-Yellow Badge, Title & Subtitle */}
        <div className="flex flex-col items-start gap-2.5 pr-8">
          <span className="inline-flex items-center gap-1.5 rounded-pill bg-cik-butter px-3 py-1 text-[11px] font-extrabold tracking-wide text-cik-butter-text">
            <Lock className="h-3 w-3" aria-hidden="true" />
            <span>{isTr ? 'Studio Pro · Erken Erişim' : 'Studio Pro · Early Access'}</span>
          </span>
          <h2 id="studio-pro-modal-title" className="cik-title-2 text-cik-text">
            {isTr ? copy.titleTr : copy.titleEn}
          </h2>
          <p className="cik-subhead text-cik-text-2">
            {isTr ? copy.subtitleTr : copy.subtitleEn}
          </p>
        </div>

        {/* Pricing Callout & 4 Pro Benefits */}
        <div className="mt-5 rounded-2xl border border-cik-line bg-cik-surface-2 p-4">
          <div className="border-b border-cik-line pb-3">
            <div className="flex items-baseline gap-1.5">
              <span
                data-testid="studio-pro-modal-price"
                className="cik-title-1 tabular-nums text-cik-text"
              >
                {pricing.proFormatted}
              </span>
              <span className="text-xs font-bold text-cik-text-2">
                / {isTr ? 'ay' : 'month'}
              </span>
            </div>
            {!pricing.isUsd ? (
              <p className="mt-0.5 text-[11px] font-semibold tabular-nums text-cik-text-2">
                {isTr
                  ? `≈ ${pricing.usdProFormatted} USD · Bölgesel fiyat (${pricing.currency})`
                  : `≈ ${pricing.usdProFormatted} USD · Regional pricing (${pricing.currency})`}
              </p>
            ) : null}
          </div>

          <ul className="mt-3 space-y-2">
            {benefits.map((item) => (
              <li
                key={item}
                className="flex items-center gap-2.5 text-xs font-semibold text-cik-text sm:text-[13px]"
              >
                <CheckCircle2
                  className="h-4 w-4 shrink-0 text-cik-cta"
                  aria-hidden="true"
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Form or Confirmation */}
        {submitted ? (
          <div
            data-testid="studio-pro-modal-success"
            className="mt-5 space-y-3 rounded-2xl border border-cik-mint-text/20 bg-cik-mint p-4 text-cik-mint-text"
          >
            <div className="flex items-center gap-2 text-sm font-extrabold">
              <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {isTr ? 'Öncelikli Erişim Talebin Alındı!' : 'Priority Access Requested!'}
              </span>
            </div>
            <p className="text-xs font-semibold opacity-90">
              {isTr
                ? `${email} adresi Studio Pro erken erişim sırasına eklendi. Hesabın açıldığında haber vereceğiz.`
                : `${email} is on the Studio Pro priority list. We will notify you as soon as your upgrade is ready.`}
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              {triggerSource === 'story_limit' && onOpenMyStories ? (
                <button
                  type="button"
                  data-testid="studio-pro-modal-manage-stories-btn"
                  onClick={() => {
                    onClose();
                    onOpenMyStories();
                  }}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-pill bg-cik-bg-elevated px-4 text-xs font-extrabold text-cik-text"
                >
                  <FolderKanban className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isTr ? 'Hikâyelerimi Yönet' : 'Open My Stories'}</span>
                </button>
              ) : null}
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-10 items-center rounded-pill bg-cik-bg-elevated px-4 text-xs font-extrabold text-cik-text"
              >
                {isTr ? 'Stüdyoya Dön' : 'Back to Studio'}
              </button>
            </div>
          </div>
        ) : (
          <form noValidate onSubmit={handleSubmit} className="mt-5 space-y-3">
            {errorMsg ? (
              <p
                role="alert"
                className="rounded-xl border border-cik-rose-text/25 bg-cik-rose px-3 py-2 text-xs font-bold text-cik-rose-text"
              >
                {errorMsg}
              </p>
            ) : null}

            <div className="space-y-1">
              <label
                htmlFor="studio-pro-waitlist-email"
                className="block text-xs font-extrabold text-cik-text"
              >
                {isTr ? 'E-posta' : 'Email'}
              </label>
              <input
                id="studio-pro-waitlist-email"
                data-testid="studio-pro-modal-email"
                type="email"
                required
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="creator@studio.io"
                className="w-full rounded-xl border border-cik-line bg-cik-surface px-3.5 py-2.5 text-xs font-semibold text-cik-text placeholder:text-cik-text-3 focus:border-cik-cta focus:outline-none focus:ring-2 focus:ring-cik-focus sm:text-sm"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="studio-pro-waitlist-org"
                className="block text-xs font-bold text-cik-text-2"
              >
                {isTr ? 'Kurum / Yayın' : 'Organization'}{' '}
                <span className="font-normal">({isTr ? 'opsiyonel' : 'optional'})</span>
              </label>
              <input
                id="studio-pro-waitlist-org"
                data-testid="studio-pro-modal-org"
                type="text"
                maxLength={140}
                value={organization}
                onChange={(e) => setOrganization(e.target.value)}
                placeholder={
                  isTr ? 'Yayın, bülten veya ekip adı' : 'Publication or team name'
                }
                className="w-full rounded-xl border border-cik-line bg-cik-surface px-3.5 py-2.5 text-xs font-semibold text-cik-text placeholder:text-cik-text-3 focus:border-cik-cta focus:outline-none focus:ring-2 focus:ring-cik-focus sm:text-sm"
              />
            </div>

            <div className="flex flex-col gap-2 pt-2">
              <button
                type="submit"
                data-testid="studio-pro-modal-submit"
                disabled={submitting}
                className="scrolly-tactile inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-pill bg-cik-cta px-5 text-xs font-extrabold text-cik-on-cta shadow-sticker disabled:opacity-50 sm:text-sm"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : null}
                <span>
                  {isTr ? 'Pro Öncelikli Erişime Katıl' : 'Join Pro Priority Access'}
                </span>
              </button>

              {triggerSource === 'story_limit' && onOpenMyStories ? (
                <button
                  type="button"
                  data-testid="studio-pro-modal-manage-stories-btn"
                  onClick={() => {
                    onClose();
                    onOpenMyStories();
                  }}
                  className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-pill text-xs font-bold text-cik-text-2 transition hover:bg-cik-surface-2 hover:text-cik-text"
                >
                  <FolderKanban className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {isTr
                      ? 'Hikâyelerimi aç ve yer aç'
                      : 'Open My Stories to free a slot'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="studio-pro-modal-secondary"
                  onClick={onClose}
                  className="inline-flex min-h-10 w-full items-center justify-center rounded-pill text-xs font-bold text-cik-text-2 transition hover:bg-cik-surface-2 hover:text-cik-text"
                >
                  {isTr
                    ? 'Manuel kart eklemeye devam et'
                    : 'Continue creating cards manually'}
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
