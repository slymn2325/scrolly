'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Loader2, X } from 'lucide-react';
import {
  resolveCountryFromClient,
  resolveRegionalPricing,
  type RegionalCurrencyCode,
} from '@/lib/regionalPricing';
import type { StoryLanguage } from '@/types/story';

export type UpgradeTriggerReason =
  | 'quota_pill'
  | 'ai_limit'
  | 'story_limit'
  | 'brand_theme'
  | 'hide_branding'
  | 'final_cta'
  | 'embed_domains'
  | 'landing_pro';

interface ProUpgradeModalProps {
  open: boolean;
  language: StoryLanguage;
  initialCountry?: string | null;
  currencyOverride?: RegionalCurrencyCode | null;
  reason?: UpgradeTriggerReason | null;
  onClose: () => void;
}

export default function ProUpgradeModal({
  open,
  language,
  initialCountry = null,
  currencyOverride = null,
  reason = null,
  onClose,
}: ProUpgradeModalProps) {
  const isTr = language === 'tr';
  const [detectedCountry, setDetectedCountry] = useState<string>(
    () => initialCountry || (language === 'tr' ? 'TR' : 'US')
  );
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (initialCountry) {
      setDetectedCountry(initialCountry);
      return;
    }
    setDetectedCountry(resolveCountryFromClient(language));
  }, [initialCountry, language]);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const pricing = useMemo(
    () =>
      resolveRegionalPricing({
        countryCode: detectedCountry,
        language,
        currencyOverride,
      }),
    [detectedCountry, language, currencyOverride]
  );

  if (!open) return null;

  const reasonCopy = (() => {
    if (reason === 'ai_limit') {
      return isTr
        ? 'Aylık Starter AI limitine ulaştın — sınırsız üretim için Pro’ya geç.'
        : 'You hit the monthly Starter AI limit — upgrade for unlimited generations.';
    }
    if (reason === 'story_limit') {
      return isTr
        ? 'Starter planında 3 aktif hikâye sınırına ulaştın.'
        : 'You reached the Starter limit of 3 active published embeds.';
    }
    if (reason === 'brand_theme') {
      return isTr
        ? 'Özel marka adı ve logo ayarları Studio Pro özelliğidir.'
        : 'Custom brand name and logo settings unlock with Studio Pro.';
    }
    if (reason === 'hide_branding') {
      return isTr
        ? '“Powered by Scrolly.live” alt bilgisini gizlemek Studio Pro özelliğidir.'
        : 'Hiding the “Powered by Scrolly.live” badge is a Studio Pro feature.';
    }
    if (reason === 'final_cta') {
      return isTr
        ? 'Son slayt CTA ve Bülten Kaydı formu Studio Pro ile açılır.'
        : 'Final Slide CTA & Newsletter lead capture unlock with Studio Pro.';
    }
    if (reason === 'embed_domains') {
      return isTr
        ? 'Alan adı bazlı embed kısıtlaması Studio Pro özelliğidir.'
        : 'Allowed embed domain restrictions unlock with Studio Pro.';
    }
    return null;
  })();

  const handleCheckout = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/billing/checkout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          countryCode: pricing.countryCode,
          currency: pricing.currency,
          language,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        checkoutUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.checkoutUrl) {
        if (data.error === 'billing_not_configured') {
          setErrorMsg(
            isTr
              ? 'Ödeme sağlayıcısı bu ortamda henüz yapılandırılmamış.'
              : 'Billing checkout provider is not configured in this environment yet.'
          );
        } else {
          setErrorMsg(
            isTr
              ? 'Ödeme oturumu başlatılamadı. Lütfen tekrar dene.'
              : 'Could not start checkout session. Please try again.'
          );
        }
        return;
      }
      window.location.assign(data.checkoutUrl);
    } catch {
      setErrorMsg(
        isTr
          ? 'Bağlantı hatası: ödeme sayfası açılamadı.'
          : 'Network error while opening checkout.'
      );
    } finally {
      setBusy(false);
    }
  };

  const benefits = isTr
    ? [
        'Sınırsız AI hikâye üretimi',
        'Sınırsız aktif embed',
        'Özel markalı oynatıcı (Scrolly.live rozetini gizle)',
        'CSV dışa aktarımlı Bülten Abone Kasası',
      ]
    : [
        'Unlimited AI story generations',
        'Unlimited active embeds',
        'White-label player (hide Scrolly.live badge)',
        'Newsletter Lead Vault with CSV export',
      ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pro-upgrade-modal-title"
      data-testid="pro-upgrade-modal"
      className="cik-scrim pointer-events-auto fixed inset-0 z-[100] flex items-center justify-center p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="pointer-events-auto relative z-10 flex w-full max-w-[460px] flex-col gap-6 rounded-3xl border border-cik-line bg-cik-bg-elevated p-6 text-cik-text shadow-e3 sm:p-8"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          aria-label={isTr ? 'Kapat' : 'Close'}
          onClick={onClose}
          className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-pill border border-cik-line bg-cik-surface text-cik-text-2 transition hover:text-cik-text"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="flex flex-col gap-1 pr-8">
          <h2 id="pro-upgrade-modal-title" className="cik-title-2 text-cik-text">
            {isTr ? 'Studio Pro’ya Geç' : 'Upgrade to Studio Pro'}
          </h2>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span
              data-testid="pro-upgrade-price"
              className="cik-large-title tabular-nums text-cik-text"
            >
              {pricing.proFormatted}
            </span>
            <span className="text-sm font-semibold text-cik-text-2">
              / {isTr ? 'ay' : 'month'}
            </span>
          </div>
          {!pricing.isUsd ? (
            <p className="text-xs font-semibold tabular-nums text-cik-text-3">
              {isTr
                ? `≈ ${pricing.usdProFormatted} USD · Bölgesel para birimi (${pricing.currency})`
                : `≈ ${pricing.usdProFormatted} USD · Regional currency (${pricing.currency})`}
            </p>
          ) : null}
          {reasonCopy ? (
            <p className="mt-2 rounded-xl border border-cik-line bg-cik-surface-2 px-3 py-2 text-xs font-semibold text-cik-text-2">
              {reasonCopy}
            </p>
          ) : null}
        </div>

        <ul className="flex flex-col gap-3.5 border-y border-cik-line py-5">
          {benefits.map((item) => (
            <li key={item} className="flex items-center gap-2.5">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-cik-cta" aria-hidden="true" />
              <span className="text-sm font-medium text-cik-text">{item}</span>
            </li>
          ))}
        </ul>

        {errorMsg ? (
          <p
            role="alert"
            className="rounded-xl border border-cik-rose-text/20 bg-cik-rose px-3 py-2 text-xs font-bold text-cik-rose-text"
          >
            {errorMsg}
          </p>
        ) : null}

        <div className="flex flex-col items-center gap-2.5">
          <button
            type="button"
            data-testid="pro-upgrade-checkout-btn"
            disabled={busy}
            onClick={handleCheckout}
            className="scrolly-tactile inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-pill bg-cik-cta px-5 text-sm font-extrabold text-cik-on-cta shadow-sticker disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
            <span>{isTr ? 'Ödemeye Devam Et' : 'Continue to Checkout'}</span>
          </button>
          <button
            type="button"
            data-testid="pro-upgrade-dismiss-btn"
            onClick={onClose}
            className="rounded-pill px-4 py-1.5 text-sm font-semibold text-cik-text-2 transition hover:text-cik-text"
          >
            {isTr ? 'Belki sonra' : 'Maybe later'}
          </button>
        </div>
      </div>
    </div>
  );
}
