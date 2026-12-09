'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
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
import ScrollyStoryPlayer from '@/components/stories/ScrollyStoryPlayer';
import { savePendingGuestDraft } from '@/lib/guestPreviewDraft';
import {
  currencyForCountry,
  resolveCountryFromClient,
  resolveRegionalPricing,
} from '@/lib/regionalPricing';
import {
  DEFAULT_STORY_THEME,
  LANDING_DEMO_CARDS,
  type StoryDraft,
  type StoryLanguage,
} from '@/types/story';

const SAMPLE_PREVIEW_URL = 'https://science.nasa.gov/venus/venus-facts/';
const SAMPLE_PREVIEW_TEXT_TR =
  'Venüs kendi ekseni etrafında 243 Dünya günü süren bir dönüş yaparken Güneş çevresindeki yörüngesini 225 Dünya gününde tamamlar. Nötron yıldızları saniyede 700 defaya kadar dönebilir. Denizel fitoplanktonlar Dünya oksijeninin yaklaşık %50-80 oranındaki kısmını üretir. Antik Roma betonu sönmemiş kireç sayesinde suyla temas ettiğinde çatlaklarını kendi kendine onarabilir. İnsan korneası damarsız tek şeffaf dokudur ve oksijeni doğrudan havadan alır.';
const SAMPLE_PREVIEW_TEXT_EN =
  'Venus takes 243 Earth days to rotate once on its axis, making its day longer than its 225-day orbit around the Sun. Millisecond pulsars can spin up to 700 times per second. Oceanic phytoplankton produce roughly 50 to 80 percent of Earth’s oxygen. Ancient Roman marine concrete self-heals hairline cracks through hot-mixed lime clasts. The human cornea contains no blood vessels and absorbs oxygen directly from air.';

function mapPreviewErrorMessage(code: string | undefined, isTr: boolean): string {
  switch (code) {
    case 'invalid_url':
    case 'unsupported_protocol':
    case 'credentials_not_allowed':
    case 'port_not_allowed':
      return isTr
        ? 'Lütfen geçerli bir herkese açık https:// veya http:// makale adresi girin.'
        : 'Please enter a valid public https:// or http:// article URL.';
    case 'blocked_private_host':
    case 'blocked_private_ip':
      return isTr
        ? 'Özel ağ veya yerel adresler güvenlik nedeniyle engellendi. Herkese açık bir makale URL’si deneyin.'
        : 'Private or local network URLs are blocked for security. Please try a public article URL.';
    case 'dns_resolution_failed':
      return isTr
        ? 'Bu alan adına ulaşılamadı. Başka bir herkese açık makale bağlantısı deneyin.'
        : 'Could not reach that domain. Try another public article URL.';
    case 'content_too_short':
      return isTr
        ? 'Lütfen en az birkaç cümlelik (40+ karakter) metin yapıştırın.'
        : 'Please paste at least a short paragraph (40+ characters).';
    case 'empty_content':
      return isTr
        ? 'Önizleme üretmek için bir makale bağlantısı veya metin girin.'
        : 'Enter a public article URL or paste text to generate a preview.';
    default:
      return isTr
        ? 'Önizleme şu anda üretilemedi. Bağlantıyı kontrol edin veya Metin Yapıştır modunu deneyin.'
        : 'Could not generate preview right now. Check the URL or try Paste Text mode.';
  }
}

interface StudioLandingViewProps {
  language: StoryLanguage;
  initialCountry?: string | null;
  onChangeLanguage: (lang: StoryLanguage) => void;
  onOpenAuthModal: () => void;
}

export default function StudioLandingView({
  language,
  initialCountry = null,
  onChangeLanguage,
  onOpenAuthModal,
}: StudioLandingViewProps) {
  const isTr = language === 'tr';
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
  const [waitlistDone, setWaitlistDone] = useState(false);

  const [sandboxMode, setSandboxMode] = useState<'url' | 'text'>('url');
  const [sandboxUrl, setSandboxUrl] = useState('');
  const [sandboxText, setSandboxText] = useState('');
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewRateLimited, setPreviewRateLimited] = useState(false);
  const [guestDraft, setGuestDraft] = useState<StoryDraft | null>(null);
  const [guestPreviewRunCount, setGuestPreviewRunCount] = useState(0);

  const handleGenerateGuestPreview = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = (sandboxMode === 'url' ? sandboxUrl : sandboxText).trim();
    if (!content) {
      setPreviewRateLimited(false);
      setPreviewError(mapPreviewErrorMessage('empty_content', isTr));
      return;
    }

    setPreviewBusy(true);
    setPreviewError(null);
    setPreviewRateLimited(false);

    try {
      const res = await fetch('/api/stories/preview', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inputType: sandboxMode,
          content,
          language,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        messageTr?: string;
        messageEn?: string;
        draft?: StoryDraft;
      };

      if (res.status === 429) {
        setPreviewRateLimited(true);
        setPreviewError(
          (isTr ? data.messageTr : data.messageEn) ||
            (isTr
              ? 'Ücretsiz misafir önizleme hakkını kullandın. Ayda 2 ücretsiz AI hikâye için giriş yap.'
              : 'You have used your free guest preview. Sign in for 2 free AI stories/month on Starter.')
        );
        return;
      }

      if (!res.ok || !data.ok || !data.draft || !Array.isArray(data.draft.cards) || data.draft.cards.length === 0) {
        setPreviewError(mapPreviewErrorMessage(data.error, isTr));
        return;
      }

      setGuestDraft(data.draft);
      setGuestPreviewRunCount((c) => c + 1);
    } catch {
      setPreviewError(
        isTr
          ? 'Ağ hatası oluştu, lütfen tekrar deneyin.'
          : 'Network error while generating preview. Please try again.'
      );
    } finally {
      setPreviewBusy(false);
    }
  };

  const handleSaveAndEmbed = () => {
    if (guestDraft) {
      savePendingGuestDraft(guestDraft);
    }
    onOpenAuthModal();
  };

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
    if (!waitlistName.trim()) {
      setWaitlistError(isTr ? 'Lütfen adını gir.' : 'Please enter your name.');
      return;
    }
    const email = waitlistEmail.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      setWaitlistError(isTr ? 'Geçerli bir e-posta adresi girin.' : 'Enter a valid email address.');
      return;
    }

    setWaitlistBusy(true);
    setWaitlistError(null);
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: waitlistName.trim() || 'Pro Studio Lead',
          email,
          subject: isTr ? 'Reklam & İş Birliği' : 'Advertising & Partnership',
          message: `[Scrolly Studio Pro Waitlist - $4.99/mo (${pricing.proFormatted})]\nOrganization: ${
            waitlistOrg.trim() || '-'
          }\nRegion: ${pricing.countryCode} (${pricing.currency})\nLanguage: ${language}`,
          lang: language,
        }),
      });
      if (!res.ok) {
        setWaitlistError(
          isTr ? 'Kayıt gönderilemedi, lütfen tekrar dene.' : 'Could not submit waitlist request.'
        );
        return;
      }
      setWaitlistDone(true);
    } catch {
      setWaitlistError(
        isTr ? 'Ağ hatası oluştu, lütfen tekrar dene.' : 'Network error while submitting request.'
      );
    } finally {
      setWaitlistBusy(false);
    }
  };

  const useCases = [
    {
      icon: Newspaper,
      title: isTr ? 'Haber & Medya Siteleri' : 'News & Digital Media',
      stat: isTr ? '+2.8x Sayfada Kalma' : '+2.8x Dwell Time',
      desc: isTr
        ? 'Uzun haberlerin üstüne veya içine 5 kartlık GIF destekli mikro özetler gömün, okuyucuyu akışta tutun.'
        : 'Embed 5-card GIF-backed article recaps inside long-form news stories to dramatically lift reader retention.',
    },
    {
      icon: MailCheck,
      title: isTr ? 'Bültenler (Substack & Ghost)' : 'Newsletters (Substack & Ghost)',
      stat: isTr ? '%64+ Kart Tamamlama' : '64%+ Completion Rate',
      desc: isTr
        ? 'Statik bülten arşivlerinizi kaydırılabilir kart destelerine çevirin ve etkileşimli tahmin sorularıyla öne çıkın.'
        : 'Turn static archive issues into tactile, swipeable micro-decks with built-in Quick Guess knowledge checks.',
    },
    {
      icon: GraduationCap,
      title: isTr ? 'EdTech & Kurs Platformları' : 'EdTech & Online Courses',
      stat: isTr ? 'Aktif Pekiştirme' : 'Active Recall Built-In',
      desc: isTr
        ? 'Ders özetlerinin hemen ardından Hızlı Tahmin sorularıyla öğrencinin konuyu anında pekiştirmesini sağlayın.'
        : 'Pair bite-sized lesson takeaways with zero-friction Quick Guess prompts directly inside LMS lessons.',
    },
    {
      icon: TrendingUp,
      title: isTr ? 'Markalar & İçerik Pazarlama' : 'Brands & Growth Teams',
      stat: isTr ? 'Sıfır Kod · Tek Satır' : 'Zero Code · 1-Line Embed',
      desc: isTr
        ? 'Ürün hikayelerinizi Canva kalitesinde tasarlayın, her kartın altına tıklanabilir CTA bağlantısı ekleyin.'
        : 'Design Canva-grade branded stories with custom accent colors, gradient frames, and clickable end-card CTAs.',
    },
  ];

  const steps = [
    {
      num: '01',
      icon: Wand2,
      title: isTr ? 'Linki veya Metni Yapıştır' : 'Paste Article URL or Text',
      desc: isTr
        ? 'İster herkese açık bir makale linki girin ister ham ders/bülten metni yapıştırın; AI 5–7 kart ve otomatik konu GIF’i hazırlar.'
        : 'Paste a public article link or raw notes—or build manually card by card at zero AI cost.',
    },
    {
      num: '02',
      icon: Layers,
      title: isTr ? 'Canva Gibi Özelleştir' : 'Style Like Canva Studio',
      desc: isTr
        ? 'Görsel arka planı değiştirin, 6 özel degrade, koyuluk, cam/opak kart yüzeyi, hizalama, font ve Hızlı Tahmin’i düzenleyin.'
        : 'Swap visuals, pick from 6 curated gradients, tune overlay darkness, glass/solid surfaces, typography, and quizzes.',
    },
    {
      num: '03',
      icon: Code2,
      title: isTr ? 'Tek Satır <iframe> ile Göm' : 'Embed With 1-Line <iframe>',
      desc: isTr
        ? 'Hazır embed kodunu kopyalayın; Webflow, WordPress, Ghost veya özel sitenizde anında mobil uyumlu çalıştırın.'
        : 'Copy one responsive <iframe> snippet that runs seamlessly across Ghost, WordPress, Webflow, or custom apps.',
    },
  ];

  return (
    <div className="min-h-[100dvh] bg-cik-bg text-cik-text">
      {/* Top Navbar */}
      <header className="material-thin sticky top-0 z-hud border-b border-cik-line">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="scrolly-glass-pill scrolly-tactile inline-flex min-h-10 items-center gap-1.5 rounded-pill bg-cik-surface px-3.5 text-xs font-extrabold text-cik-text hover:bg-cik-surface-2"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>{isTr ? 'Akışa Dön' : 'Back to Feed'}</span>
            </Link>
            <div className="flex items-center gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-cik-cta/10 text-cik-cta">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <p className="cik-headline leading-tight text-cik-text">
                  {isTr ? 'Scrolly Hikâye Stüdyosu' : 'Scrolly Creator Studio'}
                </p>
                <p className="cik-caption-2 text-cik-text-2">
                  {isTr ? 'B2B Etkileşimli Hikâye Platformu' : 'B2B Interactive Scrollytelling'}
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="scrolly-glass-pill inline-flex rounded-pill bg-cik-surface p-0.5">
              <button
                type="button"
                onClick={() => onChangeLanguage('tr')}
                className={`rounded-pill px-3 py-1.5 text-xs font-extrabold transition ${
                  isTr ? 'bg-cik-cta text-cik-on-cta' : 'text-cik-text-2 hover:text-cik-text'
                }`}
              >
                TR
              </button>
              <button
                type="button"
                onClick={() => onChangeLanguage('en')}
                className={`rounded-pill px-3 py-1.5 text-xs font-extrabold transition ${
                  !isTr ? 'bg-cik-cta text-cik-on-cta' : 'text-cik-text-2 hover:text-cik-text'
                }`}
              >
                EN
              </button>
            </div>

            <button
              type="button"
              data-testid="landing-nav-login-btn"
              onClick={onOpenAuthModal}
              className="scrolly-tactile inline-flex min-h-10 items-center gap-1.5 rounded-pill bg-cik-cta px-4 text-xs font-extrabold text-cik-on-cta shadow-sticker"
            >
              <span>{isTr ? 'Ücretsiz Stüdyoya Gir' : 'Enter Free Studio'}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-16 px-4 py-10 sm:px-6 lg:py-14">
        {/* 1. Hero Section + Live Interactive Player */}
        <section className="grid items-center gap-10 lg:grid-cols-[minmax(0,1.1fr)_420px]">
          <div className="space-y-6">
            <span className="inline-flex items-center gap-2 rounded-pill border border-cik-line bg-cik-cta/10 px-3.5 py-1.5 text-xs font-extrabold text-cik-cta">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {isTr
                  ? 'Yayıncılar, Bültenler & EdTech Ekipleri İçin'
                  : 'For Publishers, Newsletters & EdTech Teams'}
              </span>
            </span>

            <h1 className="cik-large-title text-cik-text sm:text-[2.65rem] sm:leading-[3.1rem]">
              {isTr
                ? "Durağan makaleleri 30 saniyede kaydırılabilir, GIF'li interaktif hikâyelere dönüştür — sitene tek satırla göm."
                : 'Turn static articles into swipeable, GIF-backed interactive stories in 30 seconds — embed anywhere in 1 line.'}
            </h1>

            <p className="max-w-2xl text-base font-semibold leading-relaxed text-cik-text-2">
              {isTr
                ? 'Uzun yazıları okunması keyifli dikey kartlara, anlık Hızlı Tahmin sorularına ve marka uyumlu embed oynatıcıya çevirin. Ücretsiz Başlangıç planında kredi kartı gerekmez.'
                : 'Convert long reads into tactile vertical story decks with auto-matched visuals, Quick Guess checks, and clean embeddable players.'}
            </p>

            {/* Inline Guest URL & Text Preview Sandbox */}
            <form
              noValidate
              onSubmit={handleGenerateGuestPreview}
              data-testid="landing-guest-sandbox"
              className="rounded-2xl border border-cik-line bg-cik-surface p-4 shadow-e2"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div
                  role="tablist"
                  aria-label={isTr ? 'Önizleme giriş modu' : 'Preview input mode'}
                  className="inline-flex items-center gap-1.5"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sandboxMode === 'url'}
                    data-testid="sandbox-mode-url"
                    onClick={() => {
                      setSandboxMode('url');
                      setPreviewError(null);
                      setPreviewRateLimited(false);
                    }}
                    className={`rounded-pill px-3.5 py-1.5 text-xs font-extrabold transition ${
                      sandboxMode === 'url'
                        ? 'bg-cik-cta text-cik-on-cta shadow-sm'
                        : 'bg-cik-surface-2 text-cik-text-2 hover:text-cik-text'
                    }`}
                  >
                    {isTr ? 'Makale URL' : 'Article URL'}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sandboxMode === 'text'}
                    data-testid="sandbox-mode-text"
                    onClick={() => {
                      setSandboxMode('text');
                      setPreviewError(null);
                      setPreviewRateLimited(false);
                    }}
                    className={`rounded-pill px-3.5 py-1.5 text-xs font-extrabold transition ${
                      sandboxMode === 'text'
                        ? 'bg-cik-cta text-cik-on-cta shadow-sm'
                        : 'bg-cik-surface-2 text-cik-text-2 hover:text-cik-text'
                    }`}
                  >
                    {isTr ? 'Metin Yapıştır' : 'Paste Text'}
                  </button>
                </div>

                <button
                  type="button"
                  data-testid="sandbox-fill-sample-btn"
                  onClick={() => {
                    if (sandboxMode === 'url') {
                      setSandboxUrl(SAMPLE_PREVIEW_URL);
                    } else {
                      setSandboxText(isTr ? SAMPLE_PREVIEW_TEXT_TR : SAMPLE_PREVIEW_TEXT_EN);
                    }
                    setPreviewError(null);
                    setPreviewRateLimited(false);
                  }}
                  className="text-xs font-bold text-cik-cta hover:underline"
                >
                  {isTr ? 'Örnek doldur' : 'Fill sample'}
                </button>
              </div>

              {sandboxMode === 'url' ? (
                <div className="mb-3 flex flex-col items-stretch gap-2.5 sm:flex-row sm:items-center">
                  <input
                    type="url"
                    data-testid="sandbox-url-input"
                    aria-label={isTr ? 'Makale URL' : 'Article URL'}
                    value={sandboxUrl}
                    onChange={(e) => {
                      setSandboxUrl(e.target.value);
                      if (previewError) setPreviewError(null);
                    }}
                    placeholder={SAMPLE_PREVIEW_URL}
                    className="min-w-0 flex-1 rounded-pill border border-cik-line bg-cik-surface-2 px-4 py-2.5 text-sm font-semibold text-cik-text placeholder:text-cik-text-3 focus:border-cik-cta focus:outline-none focus:ring-2 focus:ring-cik-cta/25"
                  />
                  <button
                    type="submit"
                    disabled={previewBusy}
                    data-testid="landing-generate-preview-btn"
                    className="scrolly-tactile inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-pill bg-cik-cta px-5 text-sm font-extrabold text-cik-on-cta shadow-sticker disabled:opacity-60"
                  >
                    {previewBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>
                      {previewBusy
                        ? isTr
                          ? 'Üretiliyor...'
                          : 'Generating...'
                        : isTr
                          ? 'Canlı Önizleme Üret'
                          : 'Generate Live Preview'}
                    </span>
                  </button>
                </div>
              ) : (
                <div className="mb-3 space-y-2.5">
                  <textarea
                    rows={3}
                    data-testid="sandbox-text-input"
                    aria-label={isTr ? 'Makale veya bülten metni' : 'Article or newsletter text'}
                    value={sandboxText}
                    onChange={(e) => {
                      setSandboxText(e.target.value);
                      if (previewError) setPreviewError(null);
                    }}
                    placeholder={
                      isTr
                        ? 'Makale, bülten veya ders notunu buraya yapıştırın (en az 40 karakter)...'
                        : 'Paste an article, newsletter excerpt, or study notes here (40+ chars)...'
                    }
                    className="w-full rounded-2xl border border-cik-line bg-cik-surface-2 px-4 py-2.5 text-sm font-semibold text-cik-text placeholder:text-cik-text-3 focus:border-cik-cta focus:outline-none focus:ring-2 focus:ring-cik-cta/25"
                  />
                  <button
                    type="submit"
                    disabled={previewBusy}
                    data-testid="landing-generate-preview-btn"
                    className="scrolly-tactile inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-pill bg-cik-cta px-5 text-sm font-extrabold text-cik-on-cta shadow-sticker disabled:opacity-60 sm:w-auto"
                  >
                    {previewBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>
                      {previewBusy
                        ? isTr
                          ? 'Üretiliyor...'
                          : 'Generating...'
                        : isTr
                          ? 'Canlı Önizleme Üret'
                          : 'Generate Live Preview'}
                    </span>
                  </button>
                </div>
              )}

              {previewError ? (
                <div
                  role="alert"
                  data-testid="sandbox-preview-error"
                  className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cik-rose-text/25 bg-cik-rose px-3.5 py-2.5 text-xs font-bold text-cik-rose-text"
                >
                  <span>{previewError}</span>
                  {previewRateLimited ? (
                    <button
                      type="button"
                      onClick={handleSaveAndEmbed}
                      className="rounded-pill bg-cik-cta px-3 py-1 text-[11px] font-extrabold text-cik-on-cta"
                    >
                      {isTr ? 'Ücretsiz Giriş Yap' : 'Sign In Free'}
                    </button>
                  ) : null}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs font-semibold text-cik-text-2">
                <span>
                  {isTr
                    ? '1 ücretsiz anlık önizleme · Kayıt gerekmez'
                    : '1 free instant preview · No signup required'}
                </span>
                <a
                  href="#pricing"
                  className="font-extrabold text-cik-cta underline underline-offset-2 hover:opacity-85"
                >
                  {isTr
                    ? `Planları Gör (${pricing.starterFormatted} Başlangıç)`
                    : `View Pricing (${pricing.starterFormatted} Starter)`}
                </a>
              </div>
            </form>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1 text-xs font-bold text-cik-text-2">
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-4 w-4 text-cik-mint-text" aria-hidden="true" />
                <span>{isTr ? 'Ayda 2 Ücretsiz AI Hikâye' : '2 Free AI Stories / Month'}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-4 w-4 text-cik-mint-text" aria-hidden="true" />
                <span>{isTr ? 'Sınırsız Manuel Kart Düzenleme' : 'Unlimited Manual Card Editing'}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-4 w-4 text-cik-mint-text" aria-hidden="true" />
                <span>{isTr ? '30 Sn E-posta OTP Girişi' : 'Passwordless Email OTP'}</span>
              </span>
            </div>
          </div>

          {/* Interactive Live Demo / Guest Preview Player */}
          <div className="scrolly-glass-surface rounded-[30px] p-3.5">
            <div className="mb-2.5 flex items-center justify-between gap-2 px-1">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-cik-text">
                <BookOpenCheck className="h-3.5 w-3.5 text-cik-cta" aria-hidden="true" />
                <span>
                  {guestDraft
                    ? isTr
                      ? `Canlı Önizlemen (${guestDraft.cards.length} Kart)`
                      : `Your Live Preview (${guestDraft.cards.length} Cards)`
                    : isTr
                      ? 'Canlı İnteraktif Demo (Tıkla & Kaydır)'
                      : 'Live Interactive Demo'}
                </span>
              </span>
              <span
                className={`rounded-pill px-2.5 py-0.5 text-[11px] font-extrabold ${
                  guestDraft
                    ? 'bg-cik-mint text-cik-mint-text'
                    : 'bg-cik-cta/10 text-cik-cta'
                }`}
              >
                {guestDraft
                  ? isTr
                    ? 'Gömmeye Hazır'
                    : 'Ready to Embed'
                  : isTr
                    ? '3 Kart · Görsel + Tahmin'
                    : '3 Cards · Visual + Guess'}
              </span>
            </div>
            <div data-testid="landing-live-demo" className="h-[520px] w-full">
              <ScrollyStoryPlayer
                key={guestDraft ? `guest-preview-${guestPreviewRunCount}` : `landing-demo-${language}`}
                storyId={guestDraft ? `guest-preview-${guestPreviewRunCount}` : `landing-demo-${language}`}
                title={
                  guestDraft
                    ? guestDraft.title
                    : isTr
                      ? 'Demo: Kozmik Zaman & İnteraktif Medya'
                      : 'Demo: Cosmic Time & Interactive Media'
                }
                sourceUrl={guestDraft ? guestDraft.sourceUrl : 'https://scrolly.live'}
                language={guestDraft ? guestDraft.language : language}
                theme={DEFAULT_STORY_THEME}
                ctaConfig={guestDraft?.ctaConfig}
                cards={guestDraft ? guestDraft.cards : LANDING_DEMO_CARDS[language]}
              />
            </div>

            <button
              type="button"
              data-testid="landing-hero-cta-btn"
              onClick={handleSaveAndEmbed}
              className="scrolly-tactile mt-3.5 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-pill bg-cik-cta px-5 text-sm font-extrabold text-cik-on-cta shadow-sticker"
            >
              <span>{isTr ? 'Kaydet & Embed Kodunu Al' : 'Save & Get Embed Code'}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </section>

        {/* 2. B2B Use Cases */}
        <section className="space-y-6">
          <div className="max-w-2xl space-y-2">
            <p className="cik-caption-1 uppercase tracking-wider text-cik-cta">
              {isTr ? 'Kullanım Senaryoları' : 'Built For Modern Publishers'}
            </p>
            <h2 className="cik-title-1 text-cik-text">
              {isTr
                ? 'Her içerik ekibi için daha yüksek etkileşim'
                : 'Built for higher engagement across every format'}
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
                {isTr ? 'Nasıl Çalışır?' : 'How It Works'}
              </p>
              <h2 className="cik-title-1 text-cik-text">
                {isTr ? '3 adımda yayına alın' : 'Publish your first story in 3 steps'}
              </h2>
            </div>
            <button
              type="button"
              onClick={onOpenAuthModal}
              className="scrolly-tactile inline-flex min-h-10 items-center gap-1.5 rounded-pill border border-cik-line bg-cik-surface px-4 text-xs font-extrabold text-cik-cta hover:bg-cik-cta/10"
            >
              <span>{isTr ? 'Hemen Dene' : 'Try It Free'}</span>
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
              {isTr ? 'Şeffaf Fiyatlandırma' : 'Transparent Pricing'}
            </p>
            <h2 className="cik-title-1 text-cik-text">
              {isTr ? 'Ücretsiz başla, ihtiyacın büyüdükçe geç' : 'Start free, scale when ready'}
            </h2>
            {localCurrency !== 'USD' ? (
              <div className="flex items-center justify-center pt-1">
                <div
                  role="group"
                  aria-label={isTr ? 'Para birimi seçimi' : 'Currency selection'}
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
                    {isTr ? `Bölgesel (${localCurrency})` : `Local (${localCurrency})`}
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
                    {isTr ? 'Başlangıç' : 'Starter'}
                  </span>
                  <span className="rounded-pill bg-cik-mint px-2.5 py-1 text-[11px] font-extrabold text-cik-mint-text">
                    {isTr ? 'Aktif' : 'Available Now'}
                  </span>
                </div>
                <div>
                  <p data-testid="pricing-starter-amount" className="cik-large-title tabular-nums text-cik-text">
                    {pricing.starterFormatted}{' '}
                    <span className="text-base font-bold text-cik-text-2">
                      / {isTr ? 'ay' : 'month'}
                    </span>
                  </p>
                  <p className="cik-subhead mt-1 text-cik-text-2">
                    {isTr
                      ? 'Bloglar, bağımsız yazarlar ve yeni projeler için.'
                      : 'For independent writers, newsletters, and side projects.'}
                  </p>
                </div>
                <ul className="space-y-2.5 pt-2 text-sm font-semibold text-cik-text">
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0 text-cik-mint-text" aria-hidden="true" />
                    <span>{isTr ? 'Ayda 2 adet AI hikâye üretimi' : '2 AI story generations / month'}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0 text-cik-mint-text" aria-hidden="true" />
                    <span>{isTr ? 'Maksimum 3 yayında hikâye' : 'Up to 3 active published embeds'}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0 text-cik-mint-text" aria-hidden="true" />
                    <span>{isTr ? 'Sınırsız manuel kart ekleme & Canva stili editör' : 'Unlimited manual editing & Canva-style design'}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0 text-cik-mint-text" aria-hidden="true" />
                    <span>{isTr ? 'Dahili GIF arama + 6 degrade + Hızlı Tahmin' : 'Built-in GIF search + 6 gradients + Quick Guess'}</span>
                  </li>
                  <li className="flex items-center gap-2 text-cik-text-2">
                    <Sparkles className="h-4 w-4 shrink-0 text-cik-cta" aria-hidden="true" />
                    <span>{isTr ? 'Alt kısımda “Powered by Scrolly.live” rozeti' : 'Includes “Powered by Scrolly.live” badge'}</span>
                  </li>
                </ul>
              </div>

              <button
                type="button"
                data-testid="pricing-starter-btn"
                onClick={onOpenAuthModal}
                className="scrolly-tactile mt-6 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-pill bg-cik-cta px-5 text-sm font-extrabold text-cik-on-cta shadow-sticker"
              >
                <span>{isTr ? 'Ücretsiz Stüdyoya Gir' : 'Start Free With Email OTP'}</span>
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
                    {isTr ? 'Yakında · Bekleme Listesi' : 'Coming Soon · Waitlist'}
                  </span>
                </div>
                <div>
                  <p data-testid="pricing-pro-amount" className="cik-large-title tabular-nums text-cik-text">
                    {pricing.proFormatted}{' '}
                    <span className="text-base font-bold text-cik-text-2">
                      / {isTr ? 'ay' : 'month'}
                    </span>
                  </p>
                  {!pricing.isUsd ? (
                    <p
                      data-testid="pricing-pro-usd-ref"
                      className="mt-0.5 text-xs font-semibold tabular-nums text-cik-text-2"
                    >
                      {isTr
                        ? `≈ ${pricing.usdProFormatted} USD · Bölgesel para birimi (${pricing.currency})`
                        : `≈ ${pricing.usdProFormatted} USD · Regional currency (${pricing.currency})`}
                    </p>
                  ) : null}
                  <p className="cik-subhead mt-1 text-cik-text-2">
                    {isTr
                      ? 'Medya ekipleri, EdTech şirketleri ve ajanslar için.'
                      : 'For media teams, course platforms, and high-traffic brands.'}
                  </p>
                </div>
                <ul className="space-y-2.5 pt-2 text-sm font-semibold text-cik-text">
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0 text-cik-mint-text" aria-hidden="true" />
                    <span>{isTr ? 'Sınırsız AI hikâye üretimi' : 'Unlimited AI story generations'}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0 text-cik-mint-text" aria-hidden="true" />
                    <span>{isTr ? 'Sınırsız yayında embed & alan adı kontrolü' : 'Unlimited active embeds & domain controls'}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0 text-cik-mint-text" aria-hidden="true" />
                    <span>{isTr ? 'Özel Markalı Oynatıcı (Scrolly rozetini kaldır)' : 'White-label player (no Scrolly badge)'}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0 text-cik-mint-text" aria-hidden="true" />
                    <span>{isTr ? 'Özel marka logosu, renk teması & gelişmiş analitik' : 'Custom logo, palette & completion analytics'}</span>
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
                <span>{isTr ? 'Pro Bekleme Listesine Katıl' : 'Join Pro Waitlist'}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Pro Waitlist Modal */}
      {waitlistOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={isTr ? 'Pro Bekleme Listesi' : 'Pro Waitlist'}
          className="cik-scrim pointer-events-auto fixed inset-0 z-[100] flex items-center justify-center p-4"
          onClick={() => setWaitlistOpen(false)}
        >
          <div
            className="pointer-events-auto relative z-10 w-full max-w-md rounded-3xl border border-cik-line bg-cik-bg-elevated p-6 text-cik-text shadow-e3"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              aria-label={isTr ? 'Kapat' : 'Close'}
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
              {isTr
                ? `Pro Plan (${pricing.proFormatted}/ay) Bekleme Listesi`
                : `Join the Pro (${pricing.proFormatted}/mo) Waitlist`}
            </h3>
            <p className="cik-subhead mt-1 text-cik-text-2">
              {isTr
                ? 'Özel Markalı Oynatıcı ve sınırsız AI erişimi açıldığında ilk haberi alın.'
                : 'Get early access when white-label players and unlimited AI open.'}
            </p>

            {waitlistDone ? (
              <div className="mt-5 space-y-3 rounded-2xl bg-cik-mint p-4 text-cik-mint-text">
                <p className="text-sm font-extrabold">
                  {isTr
                    ? 'Talebin alındı! Pro plan açıldığında seninle iletişime geçeceğiz.'
                    : "You're on the waitlist! We will reach out as soon as Pro launches."}
                </p>
                <button
                  type="button"
                  onClick={() => setWaitlistOpen(false)}
                  className="inline-flex min-h-10 items-center rounded-pill bg-cik-bg-elevated px-4 text-xs font-extrabold text-cik-text"
                >
                  {isTr ? 'Tamam' : 'Done'}
                </button>
              </div>
            ) : (
              <form noValidate onSubmit={handleSubmitWaitlist} className="mt-4 space-y-3">
                {waitlistError ? (
                  <p
                    role="alert"
                    className="rounded-xl border border-cik-rose-text/25 bg-cik-rose px-3 py-2 text-xs font-bold text-cik-rose-text"
                  >
                    {waitlistError}
                  </p>
                ) : null}
                <input
                  type="text"
                  value={waitlistName}
                  onChange={(e) => {
                    setWaitlistName(e.target.value);
                    if (waitlistError) setWaitlistError(null);
                  }}
                  placeholder={isTr ? 'Adınız' : 'Your name'}
                  className="w-full rounded-xl border border-cik-line bg-cik-surface-2 px-3.5 py-2.5 text-sm font-semibold text-cik-text placeholder:text-cik-text-3"
                />
                <input
                  type="email"
                  value={waitlistEmail}
                  onChange={(e) => {
                    setWaitlistEmail(e.target.value);
                    if (waitlistError) setWaitlistError(null);
                  }}
                  placeholder="name@company.com"
                  className="w-full rounded-xl border border-cik-line bg-cik-surface-2 px-3.5 py-2.5 text-sm font-semibold text-cik-text placeholder:text-cik-text-3"
                />
                <input
                  type="text"
                  value={waitlistOrg}
                  onChange={(e) => setWaitlistOrg(e.target.value)}
                  placeholder={isTr ? 'Yayın / Site / Şirket (opsiyonel)' : 'Publication / Website (optional)'}
                  className="w-full rounded-xl border border-cik-line bg-cik-surface-2 px-3.5 py-2.5 text-sm font-semibold text-cik-text placeholder:text-cik-text-3"
                />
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
                  <span>{isTr ? 'Listeye Katıl' : 'Join Waitlist'}</span>
                </button>
              </form>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
