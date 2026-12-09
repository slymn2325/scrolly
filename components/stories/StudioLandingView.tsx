'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import MainLandmark from '@/components/cikartma/MainLandmark';
import {
  ArrowLeft,
  ArrowRight,
  BookOpenCheck,
  Check,
  Code2,
  GraduationCap,
  Layers,
  Loader2,
  MailCheck,
  Newspaper,
  Send,
  Sparkles,
  TrendingUp,
  Wand2,
  X,
} from 'lucide-react';
import { FormField, FormLiveRegion } from '@/components/cikartma';
import ScrollyStoryPlayer from '@/components/stories/ScrollyStoryPlayer';
import {
  formatUiString,
  getSyncUiStrings,
  loadUiStrings,
  type UiStrings,
} from '@/i18n/lazyLoader';
import type { AppLocale } from '@/i18n/translations';
import { normalizeEnabledLanguage } from '@/lib/languages';
import {
  currencyForCountry,
  resolveCountryFromClient,
  resolveRegionalPricing,
} from '@/lib/regionalPricing';
import {
  DEFAULT_STORY_THEME,
  LANDING_DEMO_CARDS,
  type StoryLanguage,
} from '@/types/story';

const STUDIO_STORY_LANGS: readonly StoryLanguage[] = ['tr', 'en'];

interface StudioLandingViewProps {
  language: StoryLanguage;
  uiLang?: AppLocale | string;
  uiStrings?: UiStrings;
  initialCountry?: string | null;
  onChangeLanguage: (lang: StoryLanguage) => void;
  onOpenAuthModal: () => void;
}

export default function StudioLandingView({
  language,
  uiLang,
  uiStrings,
  initialCountry = null,
  onChangeLanguage,
  onOpenAuthModal,
}: StudioLandingViewProps) {
  const activeUiLang: AppLocale = normalizeEnabledLanguage(uiLang) ?? language;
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

  const [detectedCountry, setDetectedCountry] = useState<string>(
    () => initialCountry || (language === 'tr' ? 'TR' : 'US')
  );
  const [currencyMode, setCurrencyMode] = useState<'local' | 'usd'>('local');

  useEffect(() => {
    if (initialCountry) return;
    setDetectedCountry(resolveCountryFromClient(language));
  }, [initialCountry, language]);

  const localCurrency = useMemo(() => currencyForCountry(detectedCountry), [detectedCountry]);
  const pricing = useMemo(
    () =>
      resolveRegionalPricing({
        countryCode: detectedCountry,
        language,
        currencyOverride: currencyMode === 'usd' ? 'USD' : null,
      }),
    [detectedCountry, language, currencyMode]
  );

  const [waitlistOpen, setWaitlistOpen] = useState(false);
  const [waitlistName, setWaitlistName] = useState('');
  const [waitlistEmail, setWaitlistEmail] = useState('');
  const [waitlistOrg, setWaitlistOrg] = useState('');
  const [waitlistBusy, setWaitlistBusy] = useState(false);
  const [waitlistError, setWaitlistError] = useState<string | null>(null);
  const [waitlistFieldErrors, setWaitlistFieldErrors] = useState<{
    name?: string;
    email?: string;
  }>({});
  const [waitlistDone, setWaitlistDone] = useState(false);

  const waitlistErrorId = useId();
  const waitlistNameRef = useRef<HTMLInputElement>(null);
  const waitlistEmailRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!waitlistOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setWaitlistOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [waitlistOpen]);

  const handleSubmitWaitlist = async (e: React.FormEvent) => {
    e.preventDefault();
    const nextErrors: { name?: string; email?: string } = {};
    if (!waitlistName.trim()) {
      nextErrors.name = t.studioWaitlistErrName;
    }
    const email = waitlistEmail.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      nextErrors.email = t.studioWaitlistErrEmail;
    }

    if (Object.keys(nextErrors).length > 0) {
      setWaitlistFieldErrors(nextErrors);
      setWaitlistError(nextErrors.name ?? nextErrors.email ?? null);
      if (nextErrors.name) {
        waitlistNameRef.current?.focus();
      } else if (nextErrors.email) {
        waitlistEmailRef.current?.focus();
      }
      return;
    }

    setWaitlistFieldErrors({});
    setWaitlistBusy(true);
    setWaitlistError(null);
    try {
      const res = await fetch('/api/studio/waitlist', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: waitlistName.trim() || 'Pro Studio Lead',
          email,
          organization: waitlistOrg.trim(),
          triggerSource: 'landing_pricing',
          currency: pricing.currency,
          countryCode: pricing.countryCode,
          language,
        }),
      });
      if (!res.ok) {
        setWaitlistError(t.studioWaitlistErrSubmit);
        return;
      }
      setWaitlistDone(true);
    } catch {
      setWaitlistError(t.studioWaitlistErrNetwork);
    } finally {
      setWaitlistBusy(false);
    }
  };

  const useCases = [
    {
      icon: Newspaper,
      title: t.studioUseCaseNewsTitle,
      stat: t.studioUseCaseNewsStat,
      desc: t.studioUseCaseNewsDesc,
    },
    {
      icon: MailCheck,
      title: t.studioUseCaseNewslettersTitle,
      stat: t.studioUseCaseNewslettersStat,
      desc: t.studioUseCaseNewslettersDesc,
    },
    {
      icon: GraduationCap,
      title: t.studioUseCaseEdtechTitle,
      stat: t.studioUseCaseEdtechStat,
      desc: t.studioUseCaseEdtechDesc,
    },
    {
      icon: TrendingUp,
      title: t.studioUseCaseBrandsTitle,
      stat: t.studioUseCaseBrandsStat,
      desc: t.studioUseCaseBrandsDesc,
    },
  ];

  const steps = [
    {
      num: '01',
      icon: Wand2,
      title: t.studioStep1Title,
      desc: t.studioStep1Desc,
    },
    {
      num: '02',
      icon: Layers,
      title: t.studioStep2Title,
      desc: t.studioStep2Desc,
    },
    {
      num: '03',
      icon: Code2,
      title: t.studioStep3Title,
      desc: t.studioStep3Desc,
    },
  ];

  return (
    <div className="min-h-[100dvh] bg-cik-bg text-cik-text">
      {/* Top Navbar */}
      <header className="material-thin sticky top-0 z-hud border-b border-cik-line">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href={language === 'tr' ? '/' : '/en'}
              data-testid="landing-back-to-feed"
              className="scrolly-glass-pill scrolly-tactile inline-flex min-h-10 items-center gap-1.5 rounded-pill bg-cik-surface px-3.5 text-xs font-extrabold text-cik-text hover:bg-cik-surface-2"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>{t.quizSkip}</span>
            </Link>
            <div className="flex items-center gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-cik-cta/10 text-cik-cta">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <p className="cik-headline leading-tight text-cik-text">
                  {t.studioBrandTitle}
                </p>
                <p className="cik-caption-2 text-cik-text-2">
                  {t.studioBrandSubtitle}
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="scrolly-glass-pill inline-flex rounded-pill bg-cik-surface p-0.5">
              {STUDIO_STORY_LANGS.map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => onChangeLanguage(code)}
                  className={`rounded-pill px-3 py-1.5 text-xs font-extrabold transition ${
                    language === code
                      ? 'bg-cik-cta text-cik-on-cta'
                      : 'text-cik-text-2 hover:text-cik-text'
                  }`}
                >
                  {code.toUpperCase()}
                </button>
              ))}
            </div>

            <button
              type="button"
              data-testid="landing-nav-login-btn"
              onClick={onOpenAuthModal}
              className="scrolly-tactile inline-flex min-h-10 items-center gap-1.5 rounded-pill bg-cik-cta px-4 text-xs font-extrabold text-cik-on-cta shadow-sticker"
            >
              <span>{t.studioEnterFreeBtn}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <MainLandmark className="mx-auto max-w-7xl space-y-16 px-4 py-10 sm:px-6 lg:py-14">
        {/* 1. Hero Section + Live Interactive Player */}
        <section className="grid items-center gap-10 lg:grid-cols-[minmax(0,1.1fr)_420px]">
          <div className="space-y-6">
            <span className="inline-flex items-center gap-2 rounded-pill border border-cik-line bg-cik-cta/10 px-3.5 py-1.5 text-xs font-extrabold text-cik-cta">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.studioHeroBadge}</span>
            </span>

            <h1 className="cik-large-title text-cik-text sm:text-[2.65rem] sm:leading-[3.1rem]">
              {t.studioHeroTitle}
            </h1>

            <p className="max-w-2xl text-base font-semibold leading-relaxed text-cik-text-2">
              {t.studioHeroDesc}
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                data-testid="landing-hero-cta-btn"
                onClick={onOpenAuthModal}
                className="scrolly-tactile inline-flex min-h-12 items-center gap-2 rounded-pill bg-cik-cta px-6 text-sm font-extrabold text-cik-on-cta shadow-sticker"
              >
                <span>{t.studioEnterFreeBtn}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>

              <a
                href="#pricing"
                className="scrolly-glass-pill scrolly-tactile inline-flex min-h-12 items-center gap-2 rounded-pill bg-cik-surface px-5 text-sm font-extrabold text-cik-text hover:bg-cik-surface-2"
              >
                <span>
                  {formatUiString(t.studioViewPricingBtn, { price: pricing.starterFormatted })}
                </span>
              </a>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1 text-xs font-bold text-cik-text-2">
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-4 w-4 text-cik-mint-text" aria-hidden="true" />
                <span>{t.studioBulletFreeAi}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-4 w-4 text-cik-mint-text" aria-hidden="true" />
                <span>{t.studioBulletManualEdit}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-4 w-4 text-cik-mint-text" aria-hidden="true" />
                <span>{t.studioBulletOtp}</span>
              </span>
            </div>
          </div>

          {/* Interactive Live Demo Player */}
          <div className="scrolly-glass-surface rounded-[30px] p-3.5">
            <div className="mb-2.5 flex items-center justify-between px-1">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-cik-text">
                <BookOpenCheck className="h-3.5 w-3.5 text-cik-cta" aria-hidden="true" />
                <span>{t.studioLiveDemoLabel}</span>
              </span>
              <span className="rounded-pill bg-cik-cta/10 px-2.5 py-0.5 text-[11px] font-extrabold text-cik-cta">
                {t.studioLiveDemoBadge}
              </span>
            </div>
            <div data-testid="landing-live-demo" className="h-[540px] w-full">
              <ScrollyStoryPlayer
                storyId={`landing-demo-${language}`}
                title={t.studioLiveDemoTitle}
                sourceUrl="https://scrolly.live"
                language={language}
                theme={DEFAULT_STORY_THEME}
                cards={LANDING_DEMO_CARDS[language]}
              />
            </div>
          </div>
        </section>

        {/* 2. B2B Use Cases */}
        <section className="space-y-6">
          <div className="max-w-2xl space-y-2">
            <p className="cik-caption-1 uppercase tracking-wider text-cik-cta">
              {t.studioUseCasesEyebrow}
            </p>
            <h2 className="cik-title-1 text-cik-text">
              {t.studioUseCasesHeading}
            </h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {useCases.map((item) => {
              const IconComp = item.icon;
              return (
                <article
                  key={item.title}
                  className="scrolly-glass-surface flex flex-col justify-between gap-4 rounded-3xl p-5"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-cik-cta/10 text-cik-cta">
                        <IconComp className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <span className="rounded-pill bg-cik-mint px-2.5 py-1 text-[11px] font-extrabold text-cik-mint-text">
                        {item.stat}
                      </span>
                    </div>
                    <h3 className="cik-headline text-cik-text">{item.title}</h3>
                    <p className="cik-subhead text-cik-text-2">{item.desc}</p>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* 3. How It Works (3 Steps + Embed Snippet) */}
        <section className="scrolly-glass-surface space-y-6 rounded-3xl p-6 sm:p-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1.5">
              <p className="cik-caption-1 uppercase tracking-wider text-cik-cta">
                {t.studioHowEyebrow}
              </p>
              <h2 className="cik-title-1 text-cik-text">
                {t.studioHowHeading}
              </h2>
            </div>
            <button
              type="button"
              onClick={onOpenAuthModal}
              className="scrolly-tactile inline-flex min-h-10 items-center gap-1.5 rounded-pill border border-cik-line bg-cik-surface px-4 text-xs font-extrabold text-cik-cta hover:bg-cik-cta/10"
            >
              <span>{t.studioTryFreeBtn}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            {steps.map((step) => {
              const StepIcon = step.icon;
              return (
                <div
                  key={step.num}
                  className="rounded-2xl border border-cik-line bg-cik-surface-2 p-5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-extrabold text-cik-cta">
                      {step.num}
                    </span>
                    <StepIcon className="h-4 w-4 text-cik-text-2" aria-hidden="true" />
                  </div>
                  <h3 className="cik-headline mt-3 text-cik-text">{step.title}</h3>
                  <p className="cik-subhead mt-1.5 text-cik-text-2">{step.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* 4. Transparent Pricing */}
        <section id="pricing" className="space-y-6">
          <div className="space-y-2 text-center">
            <p className="cik-caption-1 uppercase tracking-wider text-cik-cta">
              {t.studioPricingEyebrow}
            </p>
            <h2 className="cik-title-1 text-cik-text">
              {t.studioPricingHeading}
            </h2>
            {localCurrency !== 'USD' ? (
              <div className="flex items-center justify-center pt-1">
                <div
                  role="group"
                  aria-label={t.studioCurrencyAria}
                  className="inline-flex items-center gap-1 rounded-pill border border-cik-line bg-cik-surface p-1 text-xs font-bold shadow-sm"
                >
                  <button
                    type="button"
                    data-testid="pricing-currency-local"
                    aria-pressed={currencyMode === 'local'}
                    onClick={() => setCurrencyMode('local')}
                    className={`rounded-pill px-3 py-1 transition-colors ${
                      currencyMode === 'local'
                        ? 'bg-cik-cta text-cik-on-cta'
                        : 'text-cik-text-2 hover:text-cik-text'
                    }`}
                  >
                    {formatUiString(t.studioCurrencyLocal, { currency: localCurrency })}
                  </button>
                  <button
                    type="button"
                    data-testid="pricing-currency-usd"
                    aria-pressed={currencyMode === 'usd'}
                    onClick={() => setCurrencyMode('usd')}
                    className={`rounded-pill px-3 py-1 transition-colors ${
                      currencyMode === 'usd'
                        ? 'bg-cik-cta text-cik-on-cta'
                        : 'text-cik-text-2 hover:text-cik-text'
                    }`}
                  >
                    USD ($)
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          <div className="mx-auto grid max-w-4xl gap-5 md:grid-cols-2">
            {/* Starter Plan */}
            <div className="scrolly-glass-surface flex flex-col justify-between rounded-3xl border-2 border-cik-cta/50 p-6">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-pill bg-cik-cta/10 px-3 py-1 text-xs font-extrabold text-cik-cta">
                    {t.studioPlanStarter}
                  </span>
                  <span className="rounded-pill bg-cik-mint px-2.5 py-1 text-[11px] font-extrabold text-cik-mint-text">
                    {t.studioPlanAvailable}
                  </span>
                </div>
                <div>
                  <p data-testid="pricing-starter-amount" className="cik-large-title tabular-nums text-cik-text">
                    {pricing.starterFormatted}{' '}
                    <span className="text-base font-bold text-cik-text-2">
                      / {t.studioPerMonth}
                    </span>
                  </p>
                  <p className="cik-subhead mt-1 text-cik-text-2">
                    {t.studioStarterDesc}
                  </p>
                </div>
                <ul className="space-y-2.5 pt-2 text-sm font-semibold text-cik-text">
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0 text-cik-mint-text" aria-hidden="true" />
                    <span>{t.studioStarterFeat1}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0 text-cik-mint-text" aria-hidden="true" />
                    <span>{t.studioStarterFeat2}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0 text-cik-mint-text" aria-hidden="true" />
                    <span>{t.studioStarterFeat3}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0 text-cik-mint-text" aria-hidden="true" />
                    <span>{t.studioStarterFeat4}</span>
                  </li>
                  <li className="flex items-center gap-2 text-cik-text-2">
                    <Sparkles className="h-4 w-4 shrink-0 text-cik-cta" aria-hidden="true" />
                    <span>{t.studioStarterFeat5}</span>
                  </li>
                </ul>
              </div>

              <button
                type="button"
                data-testid="pricing-starter-btn"
                onClick={onOpenAuthModal}
                className="scrolly-tactile mt-6 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-pill bg-cik-cta px-5 text-sm font-extrabold text-cik-on-cta shadow-sticker"
              >
                <span>{t.studioStarterCta}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Pro Plan */}
            <div className="scrolly-glass-surface flex flex-col justify-between rounded-3xl p-6">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-pill bg-cik-surface-2 px-3 py-1 text-xs font-extrabold text-cik-text">
                    Pro
                  </span>
                  <span className="rounded-pill bg-cik-butter px-2.5 py-1 text-[11px] font-extrabold text-cik-butter-text">
                    {t.studioPlanComingSoon}
                  </span>
                </div>
                <div>
                  <p data-testid="pricing-pro-amount" className="cik-large-title tabular-nums text-cik-text">
                    {pricing.proFormatted}{' '}
                    <span className="text-base font-bold text-cik-text-2">
                      / {t.studioPerMonth}
                    </span>
                  </p>
                  {!pricing.isUsd ? (
                    <p
                      data-testid="pricing-pro-usd-ref"
                      className="mt-0.5 text-xs font-semibold tabular-nums text-cik-text-2"
                    >
                      {formatUiString(t.studioProUsdRef, {
                        usd: pricing.usdProFormatted,
                        currency: pricing.currency,
                      })}
                    </p>
                  ) : null}
                  <p className="cik-subhead mt-1 text-cik-text-2">
                    {t.studioProDesc}
                  </p>
                </div>
                <ul className="space-y-2.5 pt-2 text-sm font-semibold text-cik-text">
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0 text-cik-mint-text" aria-hidden="true" />
                    <span>{t.studioProFeat1}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0 text-cik-mint-text" aria-hidden="true" />
                    <span>{t.studioProFeat2}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0 text-cik-mint-text" aria-hidden="true" />
                    <span>{t.studioProFeat3}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0 text-cik-mint-text" aria-hidden="true" />
                    <span>{t.studioProFeat4}</span>
                  </li>
                </ul>
              </div>

              <button
                type="button"
                data-testid="pricing-pro-waitlist-btn"
                onClick={() => {
                  setWaitlistDone(false);
                  setWaitlistError(null);
                  setWaitlistOpen(true);
                }}
                className="scrolly-tactile mt-6 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-pill border border-cik-line bg-cik-surface px-5 text-sm font-extrabold text-cik-text hover:bg-cik-cta/10 hover:text-cik-cta"
              >
                <span>{t.studioJoinProWaitlistBtn}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
      </MainLandmark>

      {/* Pro Waitlist Modal */}
      {waitlistOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t.studioWaitlistDialogAria}
          className="cik-scrim pointer-events-auto fixed inset-0 z-[100] flex items-center justify-center p-4"
          onClick={() => setWaitlistOpen(false)}
        >
          <div
            className="pointer-events-auto relative z-10 w-full max-w-md rounded-3xl border border-cik-line bg-cik-bg-elevated p-6 text-cik-text shadow-e3"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              aria-label={t.sheetClose}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setWaitlistOpen(false);
              }}
              className="pointer-events-auto absolute right-4 top-4 z-20 flex h-10 w-10 cursor-pointer items-center justify-center rounded-pill bg-cik-surface-2 text-cik-text hover:bg-cik-surface"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>

            <h3 className="cik-title-2 pr-10 tabular-nums text-cik-text">
              {formatUiString(t.studioWaitlistModalTitle, { price: pricing.proFormatted })}
            </h3>
            <p className="cik-subhead mt-1 text-cik-text-2">
              {t.studioWaitlistModalDesc}
            </p>

            <FormLiveRegion
              politeness="polite"
              tone="success"
              srOnly
              message={waitlistDone ? t.studioWaitlistSuccess : null}
            />

            {waitlistDone ? (
              <div className="mt-5 space-y-3 rounded-2xl bg-cik-mint p-4 text-cik-mint-text">
                <p className="text-sm font-extrabold">
                  {t.studioWaitlistSuccess}
                </p>
                <button
                  type="button"
                  onClick={() => setWaitlistOpen(false)}
                  className="inline-flex min-h-10 items-center rounded-pill bg-cik-bg-elevated px-4 text-xs font-extrabold text-cik-text"
                >
                  {t.studioWaitlistDoneBtn}
                </button>
              </div>
            ) : (
              <form noValidate onSubmit={handleSubmitWaitlist} className="mt-4 space-y-3">
                <FormLiveRegion
                  id={waitlistErrorId}
                  politeness="assertive"
                  tone="error"
                  message={waitlistError}
                />
                <FormField
                  label={t.studioWaitlistNamePlaceholder}
                  error={waitlistFieldErrors.name}
                  describedBy={waitlistError && waitlistFieldErrors.name ? waitlistErrorId : undefined}
                >
                  {(fieldProps) => (
                    <input
                      {...fieldProps}
                      ref={waitlistNameRef}
                      type="text"
                      name="name"
                      autoComplete="name"
                      required
                      value={waitlistName}
                      onChange={(e) => {
                        setWaitlistName(e.target.value);
                        if (waitlistFieldErrors.name) {
                          setWaitlistFieldErrors((prev) => ({ ...prev, name: undefined }));
                        }
                        if (waitlistError) setWaitlistError(null);
                      }}
                      placeholder={t.studioWaitlistNamePlaceholder}
                      className="w-full rounded-xl border border-cik-line bg-cik-surface-2 px-3.5 py-2.5 text-sm font-semibold text-cik-text placeholder:text-cik-text-3 focus:border-cik-cta focus:outline-none focus:ring-2 focus:ring-cik-focus"
                    />
                  )}
                </FormField>
                <FormField
                  label={t.authEmailLabel}
                  error={waitlistFieldErrors.email}
                  describedBy={waitlistError && waitlistFieldErrors.email ? waitlistErrorId : undefined}
                >
                  {(fieldProps) => (
                    <input
                      {...fieldProps}
                      ref={waitlistEmailRef}
                      type="email"
                      name="email"
                      autoComplete="email"
                      required
                      value={waitlistEmail}
                      onChange={(e) => {
                        setWaitlistEmail(e.target.value);
                        if (waitlistFieldErrors.email) {
                          setWaitlistFieldErrors((prev) => ({ ...prev, email: undefined }));
                        }
                        if (waitlistError) setWaitlistError(null);
                      }}
                      placeholder="name@company.com"
                      className="w-full rounded-xl border border-cik-line bg-cik-surface-2 px-3.5 py-2.5 text-sm font-semibold text-cik-text placeholder:text-cik-text-3 focus:border-cik-cta focus:outline-none focus:ring-2 focus:ring-cik-focus"
                    />
                  )}
                </FormField>
                <FormField
                  label={t.studioWaitlistOrgPlaceholder}
                >
                  {(fieldProps) => (
                    <input
                      {...fieldProps}
                      type="text"
                      name="organization"
                      autoComplete="organization"
                      value={waitlistOrg}
                      onChange={(e) => setWaitlistOrg(e.target.value)}
                      placeholder={t.studioWaitlistOrgPlaceholder}
                      className="w-full rounded-xl border border-cik-line bg-cik-surface-2 px-3.5 py-2.5 text-sm font-semibold text-cik-text placeholder:text-cik-text-3 focus:border-cik-cta focus:outline-none focus:ring-2 focus:ring-cik-focus"
                    />
                  )}
                </FormField>
                <button
                  type="submit"
                  disabled={waitlistBusy}
                  className="scrolly-tactile inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-pill bg-cik-cta px-5 text-sm font-extrabold text-cik-on-cta shadow-sticker disabled:opacity-50"
                >
                  {waitlistBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Send className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{t.studioWaitlistSubmitBtn}</span>
                </button>
              </form>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
