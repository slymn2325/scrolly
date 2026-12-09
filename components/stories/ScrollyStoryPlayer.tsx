'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  Mail,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import AccessibleLoopVideo from '@/components/AccessibleLoopVideo';
import GuessWidget from '@/components/GuessWidget';
import type { GuessChallenge } from '@/types/fact';
import {
  getStoryGradientCss,
  type StoryBrandTheme,
  type StoryCardItem,
  type StoryCtaConfig,
  type StoryLanguage,
  type StoryTheme,
} from '@/types/story';
import { safeExternalHref } from '@/utils/phoneticDisplay';

interface ScrollyStoryPlayerProps {
  storyId?: string;
  title: string;
  sourceUrl?: string | null;
  language: StoryLanguage;
  theme: StoryTheme;
  ctaConfig?: StoryCtaConfig;
  brandTheme?: StoryBrandTheme;
  cards: StoryCardItem[];
  activeCardIndex?: number;
  onActiveCardChange?: (index: number) => void;
  onCompleteStory?: (correctCount: number, totalCount: number) => void;
  onStoryEvent?: (payload: {
    eventType: string;
    slideIndex: number;
    meta?: Record<string, unknown>;
  }) => void;
  className?: string;
}

export default function ScrollyStoryPlayer({
  storyId,
  title,
  sourceUrl,
  language,
  theme,
  ctaConfig,
  brandTheme,
  cards,
  activeCardIndex,
  onActiveCardChange,
  onCompleteStory,
  onStoryEvent,
  className = '',
}: ScrollyStoryPlayerProps) {
  const [internalIndex, setInternalIndex] = useState(0);
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null);
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [newsletterSubmitting, setNewsletterSubmitting] = useState(false);
  const [newsletterSubmitted, setNewsletterSubmitted] = useState(false);
  const [newsletterError, setNewsletterError] = useState<string | null>(null);
  const [answersByCardId, setAnswersByCardId] = useState<
    Record<
      string,
      {
        tier: 'spotOn' | 'close' | 'participated';
        earnedXp: number;
        accuracyPct: number;
        correct: boolean;
      }
    >
  >({});
  const [mediaAttemptByKey, setMediaAttemptByKey] = useState<Record<string, number>>({});
  const [loadedMediaKeys, setLoadedMediaKeys] = useState<Record<string, boolean>>({});
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const hasReportedCompletionRef = useRef(false);
  const viewedSlidesRef = useRef<Set<number>>(new Set());
  const programmaticTargetRef = useRef<number | null>(null);
  const programmaticLockUntilRef = useRef<number>(0);
  const scrollSyncRafRef = useRef<number | null>(null);
  const snapVerifyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const snapScrollEndCleanupRef = useRef<(() => void) | null>(null);

  const isDemoOrPreviewStoryId = (id?: string): boolean =>
    !id || id === 'preview' || id.startsWith('landing-demo-') || id.startsWith('demo-');

  const emitStoryEvent = (
    eventType: string,
    slideIndex: number,
    meta?: Record<string, unknown>
  ) => {
    onStoryEvent?.({ eventType, slideIndex, meta });
    if (isDemoOrPreviewStoryId(storyId)) return;
    const activeStoryId = storyId as string;
    void fetch(`/api/stories/${encodeURIComponent(activeStoryId)}`, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventType, slideIndex, meta: meta ?? {} }),
      keepalive: true,
    }).catch(() => {});
  };

  const controlled = typeof activeCardIndex === 'number';
  const currentIndex = Math.max(
    0,
    Math.min(Math.max(0, cards.length - 1), controlled ? activeCardIndex : internalIndex)
  );
  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;

  useEffect(() => {
    setAnswersByCardId({});
    setMediaAttemptByKey({});
    setLoadedMediaKeys({});
    setExpandedCardId(null);
    setNewsletterEmail('');
    setNewsletterSubmitting(false);
    setNewsletterSubmitted(false);
    setNewsletterError(null);
    hasReportedCompletionRef.current = false;
    viewedSlidesRef.current = new Set();
  }, [storyId]);

  useEffect(() => {
    setExpandedCardId(null);
    if (cards.length > 0 && !viewedSlidesRef.current.has(currentIndex)) {
      viewedSlidesRef.current.add(currentIndex);
      if (!isDemoOrPreviewStoryId(storyId)) {
        const activeStoryId = storyId as string;
        void fetch(`/api/stories/${encodeURIComponent(activeStoryId)}`, {
          method: 'POST',
          credentials: 'omit',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ eventType: 'slide_view', slideIndex: currentIndex }),
          keepalive: true,
        }).catch(() => {});
      }
    }
  }, [currentIndex, cards.length, storyId]);

  const clearScrollSync = () => {
    if (scrollSyncRafRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(scrollSyncRafRef.current);
      scrollSyncRafRef.current = null;
    }
    if (snapVerifyTimerRef.current) {
      clearTimeout(snapVerifyTimerRef.current);
      snapVerifyTimerRef.current = null;
    }
    if (snapScrollEndCleanupRef.current) {
      snapScrollEndCleanupRef.current();
      snapScrollEndCleanupRef.current = null;
    }
    if (scrollContainerRef.current && scrollContainerRef.current.style.scrollSnapType === 'none') {
      scrollContainerRef.current.style.scrollSnapType = '';
    }
  };

  const getStorySlideTop = (el: HTMLElement, idx: number): number => {
    const node = el.querySelector<HTMLElement>(`[data-story-slide-index="${idx}"]`);
    if (node) return node.offsetTop;
    return idx * (el.clientHeight || 1);
  };

  useEffect(() => clearScrollSync, []);

  const scrollContainerToSlide = (targetIdx: number, behavior: 'smooth' | 'auto') => {
    const el = scrollContainerRef.current;
    if (!el || el.clientHeight <= 0) return;

    clearScrollSync();
    const targetTop = getStorySlideTop(el, targetIdx);
    programmaticTargetRef.current = targetIdx;
    programmaticLockUntilRef.current = Date.now() + (behavior === 'smooth' ? 900 : 250);
    el.style.scrollSnapType = 'none';
    el.scrollTo({ top: targetTop, behavior });

    const reconcile = () => {
      if (snapVerifyTimerRef.current) {
        clearTimeout(snapVerifyTimerRef.current);
        snapVerifyTimerRef.current = null;
      }
      if (snapScrollEndCleanupRef.current) {
        snapScrollEndCleanupRef.current();
        snapScrollEndCleanupRef.current = null;
      }
      const currentEl = scrollContainerRef.current;
      if (currentEl) {
        const exactTop = getStorySlideTop(currentEl, targetIdx);
        if (Math.abs(currentEl.scrollTop - exactTop) > 1) {
          currentEl.scrollTop = exactTop;
        }
        currentEl.style.scrollSnapType = '';
      }
      programmaticLockUntilRef.current = Date.now() + 180;
      programmaticTargetRef.current = null;
    };

    if (behavior === 'auto') {
      scrollSyncRafRef.current = requestAnimationFrame(reconcile);
      return;
    }

    el.addEventListener('scrollend', reconcile, { once: true });
    snapScrollEndCleanupRef.current = () => {
      el.removeEventListener('scrollend', reconcile);
    };
    snapVerifyTimerRef.current = setTimeout(reconcile, 560);
  };

  const setActiveSlide = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(Math.max(0, cards.length - 1), nextIdx));
    setExpandedCardId(null);
    if (!controlled) {
      setInternalIndex(clamped);
    }
    onActiveCardChange?.(clamped);
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    scrollContainerToSlide(clamped, reduced ? 'auto' : 'smooth');
  };

  useEffect(() => {
    if (!controlled) return;
    if (scrollSyncRafRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(scrollSyncRafRef.current);
      scrollSyncRafRef.current = null;
    }
    const clamped = Math.max(0, Math.min(Math.max(0, cards.length - 1), activeCardIndex));
    const elNow = scrollContainerRef.current;
    if (elNow && elNow.clientHeight > 0) {
      const immediateTop = getStorySlideTop(elNow, clamped);
      if (Math.abs(elNow.scrollTop - immediateTop) > 2) {
        programmaticTargetRef.current = clamped;
        programmaticLockUntilRef.current = Date.now() + 900;
      }
    }
    scrollSyncRafRef.current = requestAnimationFrame(() => {
      scrollSyncRafRef.current = null;
      const el = scrollContainerRef.current;
      if (!el || el.clientHeight <= 0) return;
      const targetTop = getStorySlideTop(el, clamped);
      if (Math.abs(el.scrollTop - targetTop) > 2) {
        const distance = Math.abs(el.scrollTop - targetTop);
        const reduced =
          typeof window !== 'undefined' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const behavior: 'smooth' | 'auto' =
          reduced || distance > el.clientHeight * 1.15 ? 'auto' : 'smooth';
        scrollContainerToSlide(clamped, behavior);
      } else {
        programmaticTargetRef.current = null;
      }
    });
    return () => {
      if (scrollSyncRafRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(scrollSyncRafRef.current);
        scrollSyncRafRef.current = null;
      }
    };
  }, [controlled, activeCardIndex, cards.length]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (el.clientHeight <= 0) return;
      if (programmaticTargetRef.current !== null) return;
      const exactTop = getStorySlideTop(el, currentIndexRef.current);
      if (Math.abs(el.scrollTop - exactTop) > 2) {
        programmaticLockUntilRef.current = Date.now() + 180;
        el.scrollTop = exactTop;
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const quizCards = cards.filter((c) => c.quizEnabled !== false);
  const answeredQuizCount = quizCards.filter((c) => Boolean(answersByCardId[c.id])).length;
  const correctCount = Object.values(answersByCardId).filter((a) => a.correct).length;
  const allCompleted =
    cards.length > 0 &&
    (quizCards.length > 0
      ? answeredQuizCount >= quizCards.length
      : currentIndex >= cards.length - 1);
  const safeStorySource = safeExternalHref(sourceUrl || undefined);

  useEffect(() => {
    if (allCompleted && !hasReportedCompletionRef.current) {
      hasReportedCompletionRef.current = true;
      onCompleteStory?.(correctCount, Math.max(1, quizCards.length));
    }
  }, [allCompleted, correctCount, quizCards.length, onCompleteStory]);

  const handleContainerScroll = () => {
    const el = scrollContainerRef.current;
    if (!el || el.clientHeight <= 0 || cards.length === 0) return;
    if (programmaticTargetRef.current !== null || Date.now() < programmaticLockUntilRef.current) {
      return;
    }
    const slides = el.querySelectorAll<HTMLElement>('[data-story-slide-index]');
    let closestIdx = Math.max(
      0,
      Math.min(cards.length - 1, Math.round(el.scrollTop / el.clientHeight))
    );
    if (slides.length > 0) {
      let bestDist = Infinity;
      slides.forEach((slide) => {
        const rawIdx = Number(slide.dataset.storySlideIndex);
        if (!Number.isFinite(rawIdx)) return;
        const dist = Math.abs(slide.offsetTop - el.scrollTop);
        if (dist < bestDist) {
          bestDist = dist;
          closestIdx = rawIdx;
        }
      });
    }
    const idx = Math.max(0, Math.min(cards.length - 1, closestIdx));
    if (idx !== currentIndexRef.current) {
      if (!controlled) setInternalIndex(idx);
      onActiveCardChange?.(idx);
    }
  };

  const resetReplay = () => {
    setAnswersByCardId({});
    hasReportedCompletionRef.current = false;
    setActiveSlide(0);
  };

  const overlayRatio = Math.max(
    0.2,
    Math.min(0.85, Number(theme.overlayOpacity ?? 58) / 100)
  );
  const sheetSurfaceClass =
    theme.surfaceStyle === 'solid'
      ? 'story-surface-solid'
      : theme.surfaceStyle === 'editorial'
        ? 'story-surface-editorial'
        : 'story-surface-glass';
  const isCentered = theme.textAlign === 'center';
  const alignClass = isCentered ? 'text-center items-center' : 'text-left items-start';
  const fontClass =
    theme.fontStyle === 'editorial'
      ? 'story-font-editorial'
      : theme.fontStyle === 'rounded'
        ? 'story-font-rounded'
        : 'story-font-modern';

  const effectiveAccent = brandTheme?.accent || theme.accent;
  const safeBrandLogoUrl =
    brandTheme?.logoUrl &&
    brandTheme.logoUrl.startsWith('/') &&
    !brandTheme.logoUrl.startsWith('//')
      ? encodeURI(brandTheme.logoUrl)
      : safeExternalHref(brandTheme?.logoUrl);
  const safeFinalCtaUrl = safeExternalHref(ctaConfig?.url || undefined);
  const finalCtaActive = Boolean(
    ctaConfig?.enabled &&
      (ctaConfig.type === 'newsletter' || (ctaConfig.label && safeFinalCtaUrl))
  );

  return (
    <div
      data-testid="scrolly-story-player"
      data-story-mode={theme.mode}
      style={
        {
          '--story-accent': effectiveAccent,
          '--story-overlay': String(overlayRatio),
        } as React.CSSProperties
      }
      className={`story-player-shell relative flex h-full w-full flex-col overflow-hidden rounded-[26px] border border-cik-line shadow-e3 ${fontClass} ${className}`}
    >
      {/* Top Progress & Deck Header */}
      <header className="relative z-hud shrink-0 border-b border-cik-line bg-cik-bg/90 px-3.5 pb-2 pt-2.5 backdrop-blur-md">
        <div className="mb-1.5 flex items-center gap-1" aria-label="Story progress">
          {cards.map((card, idx) => {
            const answered = Boolean(answersByCardId[card.id]);
            const active = idx === currentIndex;
            return (
              <button
                key={card.id}
                type="button"
                aria-label={`${language === 'tr' ? 'Kart' : 'Card'} ${idx + 1}`}
                onClick={() => setActiveSlide(idx)}
                className="group flex h-2.5 flex-1 items-center"
              >
                <span
                  className={`block h-1 w-full rounded-pill transition-all duration-200 ${
                    active
                      ? 'story-accent-bg'
                      : answered
                        ? 'bg-cik-mint-text opacity-80'
                        : 'bg-cik-line group-hover:opacity-80'
                  }`}
                />
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {safeBrandLogoUrl ? (
              <img
                src={safeBrandLogoUrl}
                alt={brandTheme?.brandName || title}
                className="h-7 w-7 shrink-0 rounded-lg border border-cik-line object-cover"
              />
            ) : null}
            <div className="min-w-0 flex-1">
              <p className="cik-caption-1 truncate text-cik-text" title={title}>
                {brandTheme?.brandName ? `${brandTheme.brandName} · ` : ''}
                {title || (language === 'tr' ? 'İnteraktif Hikâye' : 'Interactive Story')}
              </p>
              <p data-testid="story-slide-counter" className="cik-caption-2 text-cik-text-2">
                {cards.length > 0
                  ? `${currentIndex + 1} / ${cards.length}${
                      quizCards.length > 0
                        ? ` · ${answeredQuizCount}/${quizCards.length} ${
                            language === 'tr' ? 'tahmin' : 'answered'
                          }`
                        : ''
                    }`
                  : language === 'tr'
                    ? 'Kart bekleniyor'
                    : 'Waiting for cards'}
              </p>
            </div>
          </div>

          {safeStorySource ? (
            <a
              href={safeStorySource}
              target="_blank"
              rel="noopener noreferrer"
              className="scrolly-tactile inline-flex min-h-8 shrink-0 items-center gap-1 rounded-pill border border-cik-line bg-cik-surface px-2.5 py-1 text-[11px] font-bold text-cik-text-2 hover:text-cik-text"
            >
              <span>{language === 'tr' ? 'Kaynak' : 'Source'}</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          ) : null}
        </div>
      </header>

      {/* Full-Bleed GIF / Gradient Snap Stage */}
      <div className="relative min-h-0 flex-1 w-full">
        <div
          ref={scrollContainerRef}
          data-testid="scrolly-story-scroll"
          onScroll={handleContainerScroll}
          className="tiktok-feed-scroll no-scrollbar absolute inset-0 h-full w-full overflow-y-auto snap-y snap-mandatory"
        >
          {cards.length === 0 ? (
            <div className="flex h-full items-center justify-center p-6 text-center text-sm font-semibold text-cik-text-2">
              {language === 'tr'
                ? 'Önizleme için soldan içerik üretin veya boş kart ekleyin.'
                : 'Generate from a URL or add a blank card on the left to preview.'}
            </div>
          ) : (
            cards.map((card, idx) => {
              const candidateUrls = Array.from(
                new Set(
                  [
                    card.mediaUrl,
                    ...(card.mediaAlternatives?.map((alt) => alt.url) ?? []),
                  ].filter((u): u is string => Boolean(u && /^https:\/\//i.test(u)))
                )
              );
              const baseMediaKey = `${card.id}::${card.mediaUrl || ''}`;
              const attempt = mediaAttemptByKey[baseMediaKey] ?? 0;
              const resolvedMediaUrl = candidateUrls[attempt] || '';
              const loadedMediaKey = `${card.id}::${resolvedMediaUrl}`;
              const mediaLoaded = Boolean(loadedMediaKeys[loadedMediaKey]);
              const isVideo =
                Boolean(resolvedMediaUrl) &&
                /\.(mp4|webm|mov)(?:$|[?#])/i.test(resolvedMediaUrl);
              const posterUrl =
                card.mediaAlternatives?.find((alt) => alt.posterUrl)?.posterUrl || undefined;
              const gradientBg = getStoryGradientCss(card.gradientId, idx);
              const quizActive = card.quizEnabled !== false;
              const isExpanded = expandedCardId === card.id;
              const challenge: GuessChallenge = {
                type: 'binary',
                prompt: card.question,
                options: card.options,
                correctOptionIndex: card.correctIndex,
              };
              const existingAnswer = answersByCardId[card.id] ?? null;
              const safeCtaUrl = safeExternalHref(card.ctaUrl || undefined);
              const handleMediaLoad = () => {
                setLoadedMediaKeys((prev) =>
                  prev[loadedMediaKey] ? prev : { ...prev, [loadedMediaKey]: true }
                );
              };
              const handleMediaErr = () => {
                setMediaAttemptByKey((prev) => ({
                  ...prev,
                  [baseMediaKey]: attempt + 1,
                }));
              };

              return (
                <section
                  key={card.id}
                  data-story-slide-index={idx}
                  aria-label={`${idx + 1}. ${card.headline}`}
                  style={{ background: gradientBg }}
                  className="story-slide relative flex h-full w-full snap-start snap-always flex-col justify-between overflow-hidden"
                >
                  {/* Layer 1: Full-Bleed GIF / Video / Image Media Stage */}
                  {resolvedMediaUrl && !mediaLoaded ? (
                    <div
                      aria-hidden="true"
                      className="cik-skeleton pointer-events-none absolute inset-0 opacity-35"
                    />
                  ) : null}
                  {resolvedMediaUrl ? (
                    isVideo ? (
                      <AccessibleLoopVideo
                        src={resolvedMediaUrl}
                        poster={posterUrl}
                        active={idx === currentIndex}
                        preload={idx === 0 ? 'auto' : 'metadata'}
                        lang={language}
                        onLoadedData={handleMediaLoad}
                        onError={handleMediaErr}
                        buttonClassName="absolute right-3 top-3 z-20"
                        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                      />
                    ) : (
                      <img
                        ref={(node) => {
                          if (node && node.complete && node.naturalWidth > 0 && !loadedMediaKeys[loadedMediaKey]) {
                            handleMediaLoad();
                          }
                        }}
                        src={resolvedMediaUrl}
                        alt={card.headline}
                        loading={idx <= 1 ? 'eager' : 'lazy'}
                        fetchPriority={idx === 0 ? 'high' : 'auto'}
                        decoding={idx === 0 ? 'sync' : 'async'}
                        referrerPolicy="no-referrer"
                        onLoad={handleMediaLoad}
                        onError={handleMediaErr}
                        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                      />
                    )
                  ) : null}

                {/* Layer 2: Soft Top + Bottom Scrim Keeping Upper 45-50% Media Open */}
                <div
                  aria-hidden="true"
                  className="story-stage-scrim pointer-events-none absolute inset-0"
                />

                {/* Layer 3: Foreground Top Badges & Unified Bottom-Sheet Drawer */}
                <div
                  onClick={() => {
                    if (isExpanded) setExpandedCardId(null);
                  }}
                  className="relative z-content flex h-full min-h-0 flex-col justify-between overflow-hidden"
                >
                  <div className={`flex shrink-0 flex-wrap items-center justify-between gap-2 p-3 ${isVideo ? 'pr-16' : ''}`}>
                    <span className="inline-flex items-center gap-1.5 rounded-pill border border-cik-line bg-cik-bg/85 px-2.5 py-1 text-[11px] font-extrabold text-cik-cta backdrop-blur-md">
                      <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>
                        {language === 'tr' ? `Kart ${idx + 1}` : `Card ${idx + 1}`}
                      </span>
                    </span>
                    <span className="max-w-[210px] truncate rounded-pill border border-cik-line bg-cik-bg/85 px-2.5 py-0.5 text-[11px] font-bold text-cik-text-2 backdrop-blur-md">
                      {card.sourceLabel}
                    </span>
                  </div>

                  {/* Open Media Viewport Window (top 45-50%) */}
                  <div className="min-h-0 flex-1" aria-hidden="true" />

                  {/* Single Unified Bottom-Sheet Drawer (matches fact-bottom-sheet) */}
                  <div
                    data-testid="story-bottom-sheet"
                    data-expanded={isExpanded ? 'true' : 'false'}
                    data-scroll-contain={isExpanded ? 'true' : undefined}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!isExpanded) setExpandedCardId(card.id);
                    }}
                    className={`pointer-events-auto relative z-10 mt-auto flex min-h-0 w-full flex-col gap-2 rounded-t-3xl border-t border-cik-line px-4 pt-2 backdrop-blur-xl transition-[max-height,padding] duration-300 ease-out ${sheetSurfaceClass} ${alignClass} ${
                      isExpanded
                        ? 'scrollbar-thin max-h-[88%] overflow-y-auto overscroll-y-contain pb-5'
                        : 'max-h-[58%] cursor-pointer overflow-hidden pb-3'
                    }`}
                  >
                    <button
                      type="button"
                      aria-label={
                        isExpanded
                          ? language === 'tr'
                            ? 'Çekmeceyi daralt'
                            : 'Collapse drawer'
                          : language === 'tr'
                            ? 'Çekmeceyi genişlet'
                            : 'Expand drawer'
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpandedCardId((prev) => (prev === card.id ? null : card.id));
                      }}
                      className="mx-auto flex w-full shrink-0 items-center justify-center py-1"
                    >
                      <span
                        aria-hidden="true"
                        className="h-1 w-10 rounded-full bg-cik-text/25"
                      />
                    </button>

                    <div className="flex w-full shrink-0 items-start justify-between gap-2">
                      <h2
                        onClick={(e) => {
                          e.stopPropagation();
                          setExpandedCardId((prev) => (prev === card.id ? null : card.id));
                        }}
                        className={`flex-1 cursor-pointer text-base font-extrabold leading-snug text-cik-text sm:text-lg ${
                          isExpanded ? '' : 'line-clamp-2'
                        }`}
                      >
                        {card.headline}
                      </h2>
                      {isExpanded ? (
                        <button
                          type="button"
                          data-testid="story-sheet-collapse-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpandedCardId(null);
                          }}
                          className="shrink-0 rounded-pill border border-cik-line bg-cik-surface px-2.5 py-1 text-[11px] font-extrabold text-cik-cta hover:bg-cik-cta/10"
                        >
                          {language === 'tr' ? 'Daralt ▾' : 'Collapse ▾'}
                        </button>
                      ) : null}
                    </div>

                    <p
                      className={`w-full text-xs font-semibold leading-relaxed text-cik-text-2 sm:text-[13px] ${
                        isExpanded ? '' : 'line-clamp-2'
                      }`}
                    >
                      {card.body}
                    </p>

                    {!isExpanded ? (
                      <div
                        className={`relative z-20 flex w-full shrink-0 items-center pt-0.5 ${
                          isCentered ? 'justify-center' : 'justify-start'
                        }`}
                      >
                        <button
                          type="button"
                          data-testid="story-sheet-expand-btn"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setExpandedCardId(card.id);
                          }}
                          className={`scrolly-tactile pointer-events-auto relative z-20 inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-pill border border-cik-line bg-cik-surface px-3 py-1 text-xs font-extrabold text-cik-cta shadow-e1 hover:bg-cik-cta/10 ${
                            isCentered ? 'mx-auto' : ''
                          }`}
                        >
                          <span>
                            {quizActive
                              ? language === 'tr'
                                ? 'Tahmin Et / Genişlet ▴'
                                : 'Guess / Expand ▴'
                              : language === 'tr'
                                ? 'Genişlet ▴'
                                : 'Expand ▴'}
                          </span>
                        </button>
                      </div>
                    ) : null}

                    {/* Expanded Region: Optional CTA + Quick Guess + Completion */}
                    {isExpanded ? (
                      <div
                        className={`flex w-full flex-col gap-2 pb-1 pt-1 ${
                          isCentered ? 'items-center text-center' : 'items-stretch text-left'
                        }`}
                      >
                          {card.ctaLabel && safeCtaUrl ? (
                            <div className={`flex w-full ${isCentered ? 'justify-center' : 'justify-start'}`}>
                              <a
                                href={safeCtaUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() =>
                                  emitStoryEvent('cta_click', idx, { ctaUrl: safeCtaUrl })
                                }
                                className="scrolly-tactile story-accent-bg inline-flex min-h-9 items-center gap-1.5 rounded-pill px-3.5 py-1.5 text-xs font-extrabold text-cik-on-cta shadow-e1"
                              >
                                <span>{card.ctaLabel}</span>
                                <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              </a>
                            </div>
                          ) : null}

                          {idx === cards.length - 1 && finalCtaActive ? (
                            <div
                              data-testid="story-final-cta"
                              className={`w-full space-y-2 rounded-2xl border border-cik-line bg-cik-surface p-3 shadow-e1 ${
                                isCentered ? 'text-center' : 'text-left'
                              }`}
                            >
                              {ctaConfig?.description ? (
                                <p className="text-[11px] font-bold text-cik-text-2">
                                  {ctaConfig.description}
                                </p>
                              ) : null}
                              {ctaConfig?.type === 'newsletter' ? (
                                newsletterSubmitted ? (
                                  <p className="flex items-center gap-1.5 text-xs font-extrabold text-cik-mint-text">
                                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                                    <span>
                                      {ctaConfig.successMessage ||
                                        (language === 'tr'
                                          ? 'Bültene kaydın alındı!'
                                          : 'Subscribed successfully!')}
                                    </span>
                                  </p>
                                ) : (
                                  <form
                                    onSubmit={async (e) => {
                                      e.preventDefault();
                                      if (newsletterSubmitting) return;
                                      const cleanEmail = newsletterEmail.trim();
                                      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
                                        setNewsletterError(
                                          language === 'tr'
                                            ? 'Lütfen geçerli bir e-posta adresi gir.'
                                            : 'Please enter a valid email address.'
                                        );
                                        return;
                                      }
                                      setNewsletterSubmitting(true);
                                      setNewsletterError(null);
                                      try {
                                        if (isDemoOrPreviewStoryId(storyId)) {
                                          onStoryEvent?.({
                                            eventType: 'newsletter_signup',
                                            slideIndex: idx,
                                            meta: { email: cleanEmail },
                                          });
                                          setNewsletterSubmitted(true);
                                          return;
                                        }
                                        const activeStoryId = storyId as string;
                                        const res = await fetch(
                                          `/api/stories/${encodeURIComponent(activeStoryId)}`,
                                          {
                                            method: 'POST',
                                            credentials: 'omit',
                                            headers: { 'Content-Type': 'application/json' },
                                            body: JSON.stringify({
                                              eventType: 'newsletter_signup',
                                              slideIndex: idx,
                                              meta: { email: cleanEmail },
                                            }),
                                          }
                                        );
                                        const data = (await res
                                          .json()
                                          .catch(() => ({}))) as { ok?: boolean };
                                        if (res.ok && data.ok) {
                                          onStoryEvent?.({
                                            eventType: 'newsletter_signup',
                                            slideIndex: idx,
                                            meta: { email: cleanEmail },
                                          });
                                          setNewsletterSubmitted(true);
                                        } else if (res.status === 429) {
                                          setNewsletterError(
                                            language === 'tr'
                                              ? 'Çok fazla deneme yapıldı. Lütfen biraz sonra tekrar dene.'
                                              : 'Too many attempts. Please wait a moment and try again.'
                                          );
                                        } else if (res.status === 400) {
                                          setNewsletterError(
                                            language === 'tr'
                                              ? 'Lütfen geçerli bir e-posta adresi gir.'
                                              : 'Please enter a valid email address.'
                                          );
                                        } else {
                                          setNewsletterError(
                                            language === 'tr'
                                              ? 'Kaydın şu an tamamlanamadı. Lütfen tekrar dene.'
                                              : 'Could not save your signup right now. Please try again.'
                                          );
                                        }
                                      } catch {
                                        setNewsletterError(
                                          language === 'tr'
                                            ? 'Bağlantı sorunu oluştu. E-postan korundu, lütfen tekrar dene.'
                                            : 'Connection issue while saving. Your email is still here—please try again.'
                                        );
                                      } finally {
                                        setNewsletterSubmitting(false);
                                      }
                                    }}
                                    className="space-y-1.5"
                                  >
                                    <div className="flex gap-1.5">
                                      <input
                                        type="email"
                                        required
                                        disabled={newsletterSubmitting}
                                        value={newsletterEmail}
                                        onChange={(e) => {
                                          setNewsletterEmail(e.target.value);
                                          if (newsletterError) setNewsletterError(null);
                                        }}
                                        placeholder={
                                          ctaConfig.placeholder ||
                                          (language === 'tr'
                                            ? 'E-posta adresin...'
                                            : 'Your email address...')
                                        }
                                        className="min-w-0 flex-1 rounded-pill border border-cik-line bg-cik-bg-elevated px-3 py-1.5 text-xs font-semibold text-cik-text disabled:opacity-60"
                                      />
                                      <button
                                        type="submit"
                                        disabled={newsletterSubmitting}
                                        data-testid="story-newsletter-submit"
                                        className="scrolly-tactile story-accent-bg inline-flex shrink-0 items-center gap-1 rounded-pill px-3 py-1.5 text-xs font-extrabold text-cik-on-cta disabled:opacity-60"
                                      >
                                        {newsletterSubmitting ? (
                                          <Loader2
                                            className="h-3.5 w-3.5 animate-spin"
                                            aria-hidden="true"
                                          />
                                        ) : (
                                          <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                                        )}
                                        <span>
                                          {newsletterSubmitting
                                            ? language === 'tr'
                                              ? 'Kaydediliyor...'
                                              : 'Saving...'
                                            : ctaConfig.label ||
                                              (language === 'tr' ? 'Abone Ol' : 'Subscribe')}
                                        </span>
                                      </button>
                                    </div>
                                    {newsletterError ? (
                                      <p
                                        role="alert"
                                        data-testid="story-newsletter-error"
                                        className="text-[11px] font-bold text-cik-rose-text"
                                      >
                                        {newsletterError}
                                      </p>
                                    ) : null}
                                  </form>
                                )
                              ) : safeFinalCtaUrl ? (
                                <a
                                  href={safeFinalCtaUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={() =>
                                    emitStoryEvent('cta_click', idx, { ctaUrl: safeFinalCtaUrl })
                                  }
                                  className="scrolly-tactile story-accent-bg flex min-h-9 w-full items-center justify-center gap-1.5 rounded-pill px-4 py-2 text-xs font-extrabold text-cik-on-cta shadow-e1"
                                >
                                  <span>{ctaConfig?.label}</span>
                                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                </a>
                              ) : null}
                            </div>
                          ) : null}

                          {quizActive ? (
                            <GuessWidget
                              factId={`${storyId || 'preview'}-${card.id}`}
                              challenge={challenge}
                              lang={language}
                              hideFlipCta
                              hideXpBadge
                              compact
                              textAlign={theme.textAlign ?? 'left'}
                              initialAnsweredState={
                                existingAnswer
                                  ? {
                                      tier: existingAnswer.tier,
                                      earnedXp: existingAnswer.earnedXp,
                                      accuracyPct: existingAnswer.accuracyPct,
                                    }
                                  : null
                              }
                              onGuessAnswered={(xpAwarded, isAccurate, details) => {
                                const tier: 'spotOn' | 'close' | 'participated' = isAccurate
                                  ? 'spotOn'
                                  : 'participated';
                                setAnswersByCardId((prev) => ({
                                  ...prev,
                                  [card.id]: {
                                    tier,
                                    earnedXp: xpAwarded,
                                    accuracyPct: details.accuracyPct,
                                    correct: isAccurate,
                                  },
                                }));
                                emitStoryEvent('guess_answer', idx, { correct: isAccurate });
                              }}
                              onRequestFlip={() => {}}
                              onButtonPop={() => {}}
                            />
                          ) : null}

                          {allCompleted && idx === cards.length - 1 ? (
                            <div
                              data-testid="story-completion-banner"
                              className="flex w-full items-center justify-between gap-2 rounded-2xl border border-cik-line bg-cik-mint px-3.5 py-2.5 text-cik-mint-text shadow-e1"
                            >
                              <span className="flex items-center gap-2 text-xs font-extrabold">
                                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                                <span>
                                  {quizCards.length > 0
                                    ? language === 'tr'
                                      ? `Tamamlandı: ${correctCount}/${quizCards.length} doğru`
                                      : `Completed: ${correctCount}/${quizCards.length} correct`
                                    : language === 'tr'
                                      ? 'Hikâye tamamlandı'
                                      : 'Story completed'}
                                </span>
                              </span>
                              <button
                                type="button"
                                onClick={resetReplay}
                                className="scrolly-tactile inline-flex items-center gap-1 rounded-pill bg-cik-bg-elevated px-2.5 py-1 text-[11px] font-extrabold text-cik-text"
                              >
                                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                                <span>{language === 'tr' ? 'Tekrar' : 'Replay'}</span>
                              </button>
                            </div>
                          ) : null}
                        </div>
                    ) : null}
                  </div>
                </div>
              </section>
            );
          })
        )}
        </div>
      </div>

      {/* Fixed Bottom Controls Strip: Prev · Powered by Scrolly.live · Next/Replay */}
      <footer className="relative z-hud flex shrink-0 items-center justify-between gap-2 border-t border-cik-line bg-cik-bg/95 px-3 py-2 backdrop-blur-md">
        <button
          type="button"
          disabled={cards.length === 0 || currentIndex === 0}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setActiveSlide(currentIndex - 1);
          }}
          data-testid="story-prev-btn"
          className="scrolly-tactile pointer-events-auto relative z-20 inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-1 rounded-pill border border-cik-line bg-cik-surface px-2.5 text-[11px] font-bold text-cik-text disabled:cursor-not-allowed disabled:bg-cik-bg/80 disabled:text-cik-muted"
        >
          <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{language === 'tr' ? 'Önceki' : 'Prev'}</span>
        </button>

        {brandTheme?.hideBranding ? (
          <span className="truncate text-[11px] font-bold tracking-tight text-cik-text-2">
            {brandTheme.brandName || ''}
          </span>
        ) : (
          <a
            href="https://scrolly.live"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-w-0 items-center gap-1 truncate text-[11px] font-bold tracking-tight text-cik-text-2 transition-colors hover:text-cik-cta"
          >
            <span className="truncate">Powered by Scrolly.live</span>
            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
          </a>
        )}

        {allCompleted && currentIndex >= cards.length - 1 ? (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              resetReplay();
            }}
            data-testid="story-replay-btn"
            className="scrolly-tactile story-accent-bg pointer-events-auto relative z-20 inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-1 rounded-pill px-2.5 text-[11px] font-extrabold text-cik-on-cta shadow-e1"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>{language === 'tr' ? 'Tekrar' : 'Replay'}</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={cards.length === 0 || currentIndex >= cards.length - 1}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setActiveSlide(currentIndex + 1);
            }}
            data-testid="story-next-btn"
            className="scrolly-tactile pointer-events-auto relative z-20 inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-1 rounded-pill border border-cik-line bg-cik-surface px-2.5 text-[11px] font-bold text-cik-text disabled:cursor-not-allowed disabled:bg-cik-bg/80 disabled:text-cik-muted"
          >
            <span>{language === 'tr' ? 'Sonraki' : 'Next'}</span>
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </footer>
    </div>
  );
}
