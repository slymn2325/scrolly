'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  BookOpen,
  Bookmark,
  ChevronUp,
  ExternalLink,
  Heart,
  Info,
  Loader2,
  Share,
  X,
} from 'lucide-react';
import CardMediaStage from '@/components/CardMediaStage';
import CategoryMotionArt from '@/components/CategoryMotionArt';
import { ClilHighlightText, ClilWordDrawer } from '@/components/ClilWordDrawer';
import IconButton from '@/components/cikartma/IconButton';
import GuessWidget from '@/components/GuessWidget';
import RelatedFactChain from '@/components/RelatedFactChain';
import { getSyncUiStrings, type UiStrings } from '@/i18n/lazyLoader';
import { getCategoryMeta, type Language } from '@/i18n/translations';
import MediaAttributionBadge from '@/components/MediaAttributionBadge';
import { resolveClientFactContent } from '@/lib/factTranslationClient';
import {
  getLanguageMeta,
  normalizeEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import { getUiChromeCopy } from '@/lib/uiChromeCopy';
import { detectMediaProvider } from '@/lib/mediaProvider';
import { trackEvent, fetchCardMediaFromApi } from '@/lib/telemetry';
import type { CategoryId, FactCard, LocalizedContent } from '@/types/fact';
import type { VocabularyCard } from '@/types/vocabulary';
import { cryptoRandomInt } from '@/utils/cryptoRandom';
import { motionSpring } from '@/lib/motion';
import { vibrateTap } from '@/utils/haptics';
import { isFactLiked, toggleLikedFact } from '@/utils/likedFacts';
import { safeExternalHref } from '@/utils/phoneticDisplay';
import { markFactSeenInStorage } from '@/utils/seenFacts';
import { recordSrsReviewAndSync } from '@/utils/srsQueue';
import { resolveFallbackVisualQuery } from '@/utils/topicMotif';
import { staticPosterUrl } from '@/utils/cardMediaUrl';
import SpoilerRevealText from '@/components/SpoilerRevealText';
import type { SpoilerTarget } from '@/utils/spoilerMask';

type CardAction = 'like' | 'save' | 'detail' | 'flip' | 'duel' | 'share';
type CardOverlay = 'source';

function isCardAction(value: string | undefined): value is CardAction {
  return (
    value === 'like' ||
    value === 'save' ||
    value === 'detail' ||
    value === 'flip' ||
    value === 'duel' ||
    value === 'share'
  );
}

function providerLabelFromUrls(urls: Array<string | null | undefined>): string | null {
  const provider = detectMediaProvider({
    videoUrl: urls[0],
    gifUrl: urls[1],
    posterUrl: urls[2],
    mediaUrl: urls[3],
  });
  if (!provider) return null;
  if (provider.id === 'wikimedia') return 'Wikimedia';
  return provider.label;
}

const CLIENT_GIF_CACHE = new Map<string, string | null>();
const CLIENT_MEDIA_META = new Map<
  string,
  { mediaType: string | null; mediaSource: string | null; posterUrl: string | null }
>();
const PRELOADED_MEDIA_URLS = new Set<string>();
const INFLIGHT_MEDIA_PREFETCH = new Set<string>();

function triggerMediaUrlPreload(
  rawUrl: string | null | undefined,
  _mediaType?: string | null,
  posterUrl?: string | null
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const poster = staticPosterUrl(rawUrl, posterUrl);

  if (poster && !PRELOADED_MEDIA_URLS.has(poster)) {
    PRELOADED_MEDIA_URLS.add(poster);
    const img = new window.Image();
    img.decoding = 'async';
    img.src = poster;
  }
}

export function preloadFactCardMedia(fact: FactCard): void {
  if (typeof window === 'undefined' || !fact) return;
  if (fact.gifUrl) {
    CLIENT_GIF_CACHE.set(fact.id, fact.gifUrl);
    triggerMediaUrlPreload(fact.gifUrl, fact.mediaType, fact.posterUrl);
    return;
  }
  if (CLIENT_GIF_CACHE.has(fact.id)) {
    const cachedUrl = CLIENT_GIF_CACHE.get(fact.id) ?? null;
    const meta = CLIENT_MEDIA_META.get(fact.id);
    triggerMediaUrlPreload(
      cachedUrl,
      meta?.mediaType ?? fact.mediaType,
      meta?.posterUrl ?? fact.posterUrl
    );
    return;
  }
  if (fact.posterUrl) {
    triggerMediaUrlPreload(null, fact.mediaType, fact.posterUrl);
  }
  const query =
    fact.visualQuery?.trim() ||
    resolveFallbackVisualQuery({
      category: fact.category,
      title: fact.en?.title || fact.tr?.title || '',
      factText: fact.en?.factText || fact.tr?.factText || '',
      tag: fact.en?.tag || fact.tr?.tag,
    });
  if (!query || INFLIGHT_MEDIA_PREFETCH.has(fact.id)) return;
  const factSlug = fact.slug || fact.en?.slug || fact.tr?.slug || fact.id;
  INFLIGHT_MEDIA_PREFETCH.add(fact.id);
  void fetchCardMediaFromApi(query, factSlug, false)
    .then((media) => {
      INFLIGHT_MEDIA_PREFETCH.delete(fact.id);
      const url = media?.url || null;
      CLIENT_GIF_CACHE.set(fact.id, url);
      const meta = {
        mediaType: media?.mediaType || null,
        mediaSource: media?.mediaSource || null,
        posterUrl: media?.posterUrl || null,
      };
      CLIENT_MEDIA_META.set(fact.id, meta);
      triggerMediaUrlPreload(url, meta.mediaType, meta.posterUrl);
    })
    .catch(() => {
      INFLIGHT_MEDIA_PREFETCH.delete(fact.id);
    });
}

export function preloadVocabCardMedia(card: VocabularyCard): void {
  if (typeof window === 'undefined' || !card) return;
  const mediaUrl = card.mediaMp4Url || card.gifUrl || null;
  const poster = card.mediaPosterUrl || card.posterUrl || null;
  if (mediaUrl || poster) {
    triggerMediaUrlPreload(mediaUrl, card.mediaType, poster);
  }
}

function isImageCachedInBrowser(url: string | null): boolean {
  if (!url || typeof window === 'undefined') return false;
  const probe = new window.Image();
  probe.src = url;
  return probe.complete && probe.naturalWidth > 0;
}

interface TikTokFactSlideProps {
  fact: FactCard;
  lang: Language;
  uiLang?: EnabledLanguageCode | string;
  nativeLang?: EnabledLanguageCode | string;
  uiStrings?: UiStrings;
  translatedContent?: Partial<LocalizedContent> | null;
  isTranslating?: boolean;
  allFacts?: FactCard[];
  seenIds?: string[];
  vocabPool?: VocabularyCard[];
  isSrsReview?: boolean;
  srsBadgeLabel?: string;
  darkMode?: boolean;
  isFavorite: boolean;
  isFirstCard?: boolean;
  hasSwipedPastFirst?: boolean;
  isActive?: boolean;
  isGuessLocked?: boolean;
  cookieBannerVisible?: boolean;
  onCardExpand?: (fact: FactCard) => void;
  onFlip: (fact: FactCard) => void;
  onDoubleTapLike: (fact: FactCard) => void;
  onDwellRead: (fact: FactCard) => void;
  onNextSlide: () => void;
  onOpenDuel: (fact: FactCard) => void;
  onOpenDetail?: (fact: FactCard, resolvedGifUrl?: string | null) => void;
  onOpenStoryShare: (fact: FactCard) => void;
  onGuessReward: (
    xp: number,
    accurate: boolean,
    category?: CategoryId,
    accuracyPct?: number
  ) => void;
  onGuessLocked?: (factId: string) => void;
  onToggleFavorite: (fact: FactCard) => void;
  onButtonPop: () => void;
  onEarnXp?: (xp: number, source?: string) => void;
  onSuccessSound?: () => void;
  onWrongSound?: () => void;
  onSelectRelatedFact?: (fact: FactCard) => void;
  onSeriesCompleted?: (seriesKey: string, xpAwarded: number) => void;
}

interface HeartBurst {
  id: number;
  x: number;
  y: number;
}

export function areTikTokFactSlidePropsEqual(
  prev: TikTokFactSlideProps,
  next: TikTokFactSlideProps
): boolean {
  const prevKeys = Object.keys(prev) as Array<keyof TikTokFactSlideProps>;
  const nextKeys = Object.keys(next) as Array<keyof TikTokFactSlideProps>;
  if (prevKeys.length !== nextKeys.length) return false;
  const bothInactive = !prev.isActive && !next.isActive;
  for (let i = 0; i < prevKeys.length; i += 1) {
    const key = prevKeys[i];
    if (key === 'seenIds' && bothInactive) continue;
    if (!Object.is(prev[key], next[key])) return false;
  }
  return true;
}

const TikTokFactSlide = React.memo(function TikTokFactSlide({
  fact,
  lang,
  uiLang,
  nativeLang,
  uiStrings,
  translatedContent,
  isTranslating = false,
  allFacts,
  seenIds,
  vocabPool,
  isSrsReview = false,
  srsBadgeLabel,
  darkMode: _darkMode = true,
  isFavorite,
  isFirstCard = false,
  hasSwipedPastFirst = false,
  isActive = true,
  isGuessLocked = false,
  cookieBannerVisible = false,
  onCardExpand,
  onFlip: _onFlip,
  onDoubleTapLike,
  onDwellRead,
  onNextSlide,
  onOpenDuel,
  onOpenDetail,
  onOpenStoryShare,
  onGuessReward,
  onGuessLocked,
  onToggleFavorite,
  onButtonPop,
  onEarnXp: _onEarnXp,
  onSuccessSound: _onSuccessSound,
  onWrongSound: _onWrongSound,
  onSelectRelatedFact,
  onSeriesCompleted,
}: TikTokFactSlideProps) {
  const prefersReducedMotion = useReducedMotion() === true;
  const effectiveUiLang: EnabledLanguageCode = normalizeEnabledLanguage(uiLang) ?? lang;
  const chrome = getUiChromeCopy(effectiveUiLang);
  const effectiveNativeLang: EnabledLanguageCode =
    normalizeEnabledLanguage(nativeLang) ?? effectiveUiLang;
  const uiDir = getLanguageMeta(effectiveUiLang)?.dir ?? 'ltr';
  const t = uiStrings ?? getSyncUiStrings(effectiveUiLang);
  const localized = useMemo(
    () => resolveClientFactContent(fact, effectiveUiLang, translatedContent),
    [fact, effectiveUiLang, translatedContent]
  );
  const hasGuessChallenge = Boolean(localized.guessChallenge);
  const shouldAutoExpandFirstCard = Boolean(
    isFirstCard && hasGuessChallenge && !hasSwipedPastFirst
  );
  const shouldAutoExpandFirstCardRef = useRef<boolean>(shouldAutoExpandFirstCard);
  shouldAutoExpandFirstCardRef.current = shouldAutoExpandFirstCard;
  const userCollapsedRef = useRef<boolean>(false);
  const preserveAutoExpandRef = useRef<boolean>(false);
  preserveAutoExpandRef.current = Boolean(
    isActive && shouldAutoExpandFirstCard && !userCollapsedRef.current
  );

  const [isFlipped, setIsFlipped] = useState(false);
  const [isFlipping, setIsFlipping] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [heartBursts, setHeartBursts] = useState<HeartBurst[]>([]);
  const [localGuessLocked, setLocalGuessLocked] = useState(false);
  const [savedGuessResult, setSavedGuessResult] = useState<{
    tier: 'spotOn' | 'close' | 'participated';
    earnedXp: number;
    accuracyPct: number;
    userGuess?: number;
  } | null>(null);
  const [isExpanded, setIsExpanded] = useState<boolean>(() => shouldAutoExpandFirstCard);
  const [cardOverlay, setCardOverlay] = useState<CardOverlay | null>(null);
  const [clilCard, setClilCard] = useState<VocabularyCard | null>(null);
  const isFlippedRef = useRef(false);
  isFlippedRef.current = isFlipped;

  useEffect(() => {
    setLocalGuessLocked(false);
    setSavedGuessResult(null);
  }, [fact.id]);

  useEffect(() => {
    userCollapsedRef.current = false;
    setIsExpanded(shouldAutoExpandFirstCardRef.current);
    setCardOverlay(null);
    setClilCard(null);
  }, [fact.id]);

  useEffect(() => {
    if (isActive && shouldAutoExpandFirstCard && !userCollapsedRef.current) {
      setIsExpanded(true);
    }
  }, [isActive, shouldAutoExpandFirstCard]);

  const slideRef = useRef<HTMLDivElement>(null);
  const bottomSheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isExpanded || !bottomSheetRef.current) return;
    const sheet = bottomSheetRef.current;
    if (!localGuessLocked) {
      sheet.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    const timer = window.setTimeout(() => {
      const banner = sheet.querySelector<HTMLElement>('[data-testid="guess-result-banner"]');
      if (!banner) return;
      const sheetRect = sheet.getBoundingClientRect();
      const bannerRect = banner.getBoundingClientRect();
      if (bannerRect.bottom > sheetRect.bottom - 12) {
        const delta = Math.min(bannerRect.bottom - sheetRect.bottom + 24, 140);
        if (delta > 0) {
          sheet.scrollBy({ top: delta, behavior: 'smooth' });
        }
      }
    }, 160);
    return () => window.clearTimeout(timer);
  }, [isExpanded, localGuessLocked]);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggeredRef = useRef<boolean>(false);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const pointerMovedRef = useRef<boolean>(false);
  const flipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dwellTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const burstTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const lastTapTimeRef = useRef<number>(0);
  const lastBurstTimeRef = useRef<number>(0);
  const hasCountedDwellRef = useRef<boolean>(false);
  const visibleEnterTimeRef = useRef<number | null>(null);
  const hasSentDwellEventRef = useRef<boolean>(false);

  const catMeta = getCategoryMeta(fact.category);
  const factSlug = fact.slug || fact.en.slug || fact.tr.slug || fact.id;
  const isSpoilerRevealed = isGuessLocked || localGuessLocked || isFlipped;
  const spoilerTarget = useMemo<SpoilerTarget | null>(() => {
    const ch = localized.guessChallenge;
    if (!ch) return null;
    if (typeof ch.correctValue === 'number' && Number.isFinite(ch.correctValue)) {
      return { correctValue: ch.correctValue, unit: ch.unit };
    }
    if (
      ch.type === 'binary' &&
      typeof ch.correctOptionIndex === 'number' &&
      Array.isArray(ch.options)
    ) {
      return { binaryOption: ch.options[ch.correctOptionIndex] ?? null };
    }
    return null;
  }, [localized.guessChallenge]);
  const topicText = useMemo(
    () =>
      [localized.title, localized.factText, localized.tag, fact.sketchType]
        .filter(Boolean)
        .join(' '),
    [localized.title, localized.factText, localized.tag, fact.sketchType]
  );

  const initialGifUrl = fact.gifUrl || CLIENT_GIF_CACHE.get(fact.id) || null;
  const [resolvedGifUrl, setResolvedGifUrl] = useState<string | null>(initialGifUrl);
  const [mediaMeta, setMediaMeta] = useState<{
    mediaType: string | null;
    mediaSource: string | null;
    posterUrl: string | null;
  } | null>(
    () =>
      CLIENT_MEDIA_META.get(fact.id) ||
      (fact.mediaType
        ? {
            mediaType: fact.mediaType,
            mediaSource: fact.mediaSource || null,
            posterUrl: fact.posterUrl || null,
          }
        : null)
  );
  const [gifFailed, setGifFailed] = useState(false);
  const resolvedPosterUrl = mediaMeta?.posterUrl || fact.posterUrl || null;
  const hasResolvedMedia = Boolean(!gifFailed && (resolvedGifUrl || resolvedPosterUrl));
  const [, setGifLoaded] = useState(() => isImageCachedInBrowser(initialGifUrl));
  const gifImgRef = useRef<HTMLImageElement>(null);

  const effectiveVisualQuery = useMemo(
    () =>
      fact.visualQuery?.trim() ||
      resolveFallbackVisualQuery({
        category: fact.category,
        title: fact.en.title || localized.title,
        factText: fact.en.factText || localized.factText,
        tag: localized.tag,
      }),
    [
      fact.visualQuery,
      fact.category,
      fact.en.title,
      fact.en.factText,
      localized.title,
      localized.factText,
      localized.tag,
    ]
  );

  // Lazy-fetch & cache topic-relevant GIF once when slide becomes active
  useEffect(() => {
    setGifFailed(false);
    if (fact.gifUrl) {
      CLIENT_GIF_CACHE.set(fact.id, fact.gifUrl);
      setResolvedGifUrl(fact.gifUrl);
      setGifLoaded(isImageCachedInBrowser(fact.gifUrl));
      return;
    }
    if (CLIENT_GIF_CACHE.has(fact.id)) {
      const cached = CLIENT_GIF_CACHE.get(fact.id) ?? null;
      setResolvedGifUrl(cached);
      setMediaMeta(CLIENT_MEDIA_META.get(fact.id) || null);
      setGifLoaded(isImageCachedInBrowser(cached));
      return;
    }
    setGifLoaded(false);
    setResolvedGifUrl(null);
    if (!isActive || !effectiveVisualQuery) return;

    let cancelled = false;
    void fetchCardMediaFromApi(effectiveVisualQuery, factSlug, false).then((media) => {
      if (cancelled) return;
      const url = media?.url || null;
      CLIENT_GIF_CACHE.set(fact.id, url);
      const meta = {
        mediaType: media?.mediaType || null,
        mediaSource: media?.mediaSource || null,
        posterUrl: media?.posterUrl || null,
      };
      CLIENT_MEDIA_META.set(fact.id, meta);
      setMediaMeta(meta);
      if (url) {
        setResolvedGifUrl(url);
        if (isImageCachedInBrowser(url)) setGifLoaded(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [fact.id, fact.gifUrl, effectiveVisualQuery, factSlug, isActive]);

  useEffect(() => {
    if (gifImgRef.current?.complete && gifImgRef.current.naturalWidth > 0) {
      setGifLoaded(true);
    }
  }, [resolvedGifUrl]);

  const latestCardActionsRef = useRef<{
    toggleLike: () => void;
    toggleSave: () => void;
    openDetail: () => void;
    toggleFlip: () => void;
    openDuel: () => void;
    share: () => void;
  } | null>(null);

  useEffect(() => {
    if (!isActive) return;
    const handleCardAction = (ev: Event) => {
      const detail = (ev as CustomEvent<{ factId?: string; action?: string }>).detail;
      if (!detail || (detail.factId && detail.factId !== fact.id)) return;
      if (!isCardAction(detail.action)) return;
      const actions = latestCardActionsRef.current;
      if (!actions) return;
      switch (detail.action) {
        case 'like':
          actions.toggleLike();
          break;
        case 'save':
          actions.toggleSave();
          break;
        case 'detail':
          actions.openDetail();
          break;
        case 'flip':
          actions.toggleFlip();
          break;
        case 'duel':
          actions.openDuel();
          break;
        case 'share':
          actions.share();
          break;
        default: {
          const unreachable: never = detail.action;
          return unreachable;
        }
      }
    };
    window.addEventListener('scrolly-card-action', handleCardAction as EventListener);
    return () =>
      window.removeEventListener('scrolly-card-action', handleCardAction as EventListener);
  }, [isActive, fact.id]);

  // Deterministic fallback likes when running completely offline without DB counts
  const baseLikesCount = useMemo(() => {
    let sum = 120;
    for (let i = 0; i < fact.id.length; i += 1) {
      sum += fact.id.charCodeAt(i) * 19;
    }
    return 400 + (sum % 890);
  }, [fact.id]);

  const [isLiked, setIsLiked] = useState(false);

  useEffect(() => {
    setIsLiked(isFactLiked(fact.id));
    isFlippedRef.current = false;
    setIsFlipped(false);
    setIsFlipping(false);
    setIsDragging(false);
    hasCountedDwellRef.current = false;
    hasSentDwellEventRef.current = false;
    visibleEnterTimeRef.current = null;
  }, [fact.id, fact.likesCount]);

  useEffect(() => {
    const syncLiked = () => setIsLiked(isFactLiked(fact.id));
    window.addEventListener('scrolly-liked-facts-updated', syncLiked);
    return () => window.removeEventListener('scrolly-liked-facts-updated', syncLiked);
  }, [fact.id]);

  // Settle 150ms debounce + 1.5s dwell read tracking + off-screen timer cleanup driven by parent isActive
  useEffect(() => {
    const flushDwellDuration = () => {
      if (visibleEnterTimeRef.current !== null && !hasSentDwellEventRef.current) {
        const dwellMs = Math.max(0, Date.now() - visibleEnterTimeRef.current);
        const dwellSec = dwellMs / 1000;
        visibleEnterTimeRef.current = null;
        if (dwellSec >= 1.2) {
          hasSentDwellEventRef.current = true;
          void trackEvent(factSlug, fact.category, 'card_dwell', {
            dwell_ms: Math.round(dwellMs),
            dwell_sec: Number(dwellSec.toFixed(1)),
          });
        }
      } else {
        visibleEnterTimeRef.current = null;
      }
    };

    const clearPendingTimers = () => {
      if (settleTimerRef.current) {
        clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
      if (dwellTimerRef.current) {
        clearTimeout(dwellTimerRef.current);
        dwellTimerRef.current = null;
      }
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      if (flipTimerRef.current) {
        clearTimeout(flipTimerRef.current);
        flipTimerRef.current = null;
      }
      if (burstTimersRef.current.length > 0) {
        burstTimersRef.current.forEach((tid) => clearTimeout(tid));
        burstTimersRef.current = [];
      }
    };

    if (!isActive) {
      clearPendingTimers();
      setIsExpanded(false);
      setCardOverlay(null);
      setIsFlipped(false);
      setIsFlipping(false);
      setIsDragging(false);
      setHeartBursts([]);
      flushDwellDuration();
      return;
    }

    // Wait 150ms for swipe momentum to settle, then count card seen/read after 1.2s total view
    settleTimerRef.current = setTimeout(() => {
      settleTimerRef.current = null;
      if (visibleEnterTimeRef.current === null) {
        visibleEnterTimeRef.current = Date.now();
      }
      if (!hasCountedDwellRef.current && !dwellTimerRef.current) {
        dwellTimerRef.current = setTimeout(() => {
          dwellTimerRef.current = null;
          if (!hasCountedDwellRef.current) {
            hasCountedDwellRef.current = true;
            markFactSeenInStorage(fact);
            onDwellRead(fact);
            const enterMs = visibleEnterTimeRef.current
              ? Math.max(1050, Date.now() - visibleEnterTimeRef.current)
              : 1200;
            void trackEvent(factSlug, fact.category, 'view', {
              dwell_ms: Math.round(enterMs),
            });
          }
        }, 1050);
      }
    }, 150);

    return () => {
      clearPendingTimers();
      flushDwellDuration();
    };
  }, [isActive, fact, factSlug, onDwellRead]);

  const baseDisplayLikes =
    typeof fact.likesCount === 'number' ? Math.max(0, fact.likesCount) : baseLikesCount;
  // Liked adds +1 locally; unlike removes that +1. Never tied to favorite/save.
  const displayLikes = Math.max(0, baseDisplayLikes + (isLiked ? 1 : 0));

  useEffect(() => {
    if (!isFlipped && !cardOverlay) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (cardOverlay) setCardOverlay(null);
        if (isFlipped) setIsFlipped(false);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isFlipped, cardOverlay]);

  useEffect(() => {
    if (!isActive) return;
    const handleCollapseDrawer = () => {
      userCollapsedRef.current = true;
      setIsExpanded(false);
    };
    window.addEventListener('scrolly-collapse-active-drawer', handleCollapseDrawer);
    return () => window.removeEventListener('scrolly-collapse-active-drawer', handleCollapseDrawer);
  }, [isActive]);

  useEffect(() => {
    const handleCloseOverlays = () => {
      if (!preserveAutoExpandRef.current) {
        setIsExpanded(false);
      }
      setCardOverlay(null);
      setIsFlipped(false);
    };
    window.addEventListener('scrolly-close-card-overlays', handleCloseOverlays);
    return () => window.removeEventListener('scrolly-close-card-overlays', handleCloseOverlays);
  }, []);

  // Detail must sit above feed HUD/dock (separate stacking contexts). Broadcast so chrome disables hits.
  useEffect(() => {
    const open = Boolean(isFlipped && isActive);
    window.dispatchEvent(new CustomEvent('scrolly-chrome-block', { detail: { open } }));
    return () => {
      window.dispatchEvent(new CustomEvent('scrolly-chrome-block', { detail: { open: false } }));
    };
  }, [isFlipped, isActive]);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
      }
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
      }
      if (flipTimerRef.current) {
        clearTimeout(flipTimerRef.current);
      }
      if (settleTimerRef.current) {
        clearTimeout(settleTimerRef.current);
      }
      if (dwellTimerRef.current) {
        clearTimeout(dwellTimerRef.current);
      }
      burstTimersRef.current.forEach((tid) => clearTimeout(tid));
      burstTimersRef.current = [];
    };
  }, []);

  const triggerHeartBurstAt = (clientX?: number, clientY?: number) => {
    const now = Date.now();
    // Prevent duplicate firing when click#2 + dblclick fire sequentially
    if (now - lastBurstTimeRef.current < 150) {
      return;
    }
    lastBurstTimeRef.current = now;

    const nextLiked = toggleLikedFact(fact.id);
    setIsLiked(nextLiked);
    void trackEvent(factSlug, fact.category, nextLiked ? 'like' : 'unlike', {
      trigger: 'double_tap',
    });
    onDoubleTapLike(fact);

    // Burst animation only when liking (not on unlike)
    if (!nextLiked) return;

    const rect = slideRef.current?.getBoundingClientRect();
    const x =
      rect && typeof clientX === 'number' && clientX > 0
        ? clientX - rect.left
        : (rect?.width ?? 360) * 0.5;
    const y =
      rect && typeof clientY === 'number' && clientY > 0
        ? clientY - rect.top
        : (rect?.height ?? 640) * 0.45;

    const burstId = now + cryptoRandomInt(1000);
    setHeartBursts((prev) => [...prev, { id: burstId, x, y }]);
    const burstTimer = setTimeout(() => {
      setHeartBursts((prev) => prev.filter((item) => item.id !== burstId));
    }, 900);
    burstTimersRef.current.push(burstTimer);
  };

  const handleToggleLikeClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    markFactSeenInStorage(fact);
    const nextLiked = toggleLikedFact(fact.id);
    setIsLiked(nextLiked);
    void trackEvent(factSlug, fact.category, nextLiked ? 'like' : 'unlike', {
      trigger: 'heart_btn',
    });
    onDoubleTapLike(fact);
    vibrateTap(18);
  };

  const openSharedDetail = () => {
    onButtonPop();
    markFactSeenInStorage(fact);
    void trackEvent(factSlug, fact.category, 'detail_open', {
      source: localized.sourceName || fact.sourceName || localized.sourceHint,
    });
    onOpenDetail?.(fact, resolvedGifUrl);
  };

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pointerStartRef.current = null;
  };

  const handlePointerDownSlide = (e: React.PointerEvent<HTMLDivElement>) => {
    setIsDragging(true);
    longPressTriggeredRef.current = false;
    pointerMovedRef.current = false;
    clearLongPressTimer();
    if (isFlipped) return;
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
    longPressTimerRef.current = setTimeout(() => {
      longPressTimerRef.current = null;
      longPressTriggeredRef.current = true;
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      vibrateTap(22);
    }, 500);
  };

  const handlePointerMoveSlide = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointerStartRef.current) return;
    const dx = Math.abs(e.clientX - pointerStartRef.current.x);
    const dy = Math.abs(e.clientY - pointerStartRef.current.y);
    if (dx > 12 || dy > 12) {
      pointerMovedRef.current = true;
      clearLongPressTimer();
    }
  };

  // 250 ms smart single-tap vs double-tap disambiguation
  const handleSceneClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }

    const now = Date.now();
    const delta = now - lastTapTimeRef.current;
    lastTapTimeRef.current = now;

    if (delta > 0 && delta <= 250) {
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      lastTapTimeRef.current = 0;
      triggerHeartBurstAt(e.clientX, e.clientY);
      return;
    }

    if (pointerMovedRef.current) {
      pointerMovedRef.current = false;
      return;
    }

    if (isExpanded) {
      onButtonPop();
      userCollapsedRef.current = true;
      setIsExpanded(false);
    }
  };

  const handleNativeDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (singleTapTimerRef.current) {
      clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = null;
    }
    triggerHeartBurstAt(e.clientX, e.clientY);
  };

  const handleShareClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onButtonPop();
    void trackEvent(factSlug, fact.category, 'share');
    onOpenStoryShare(fact);
  };
  const resolvedSourceName = localized.sourceName || fact.sourceName || localized.sourceHint;
  const resolvedSourceUrl = safeExternalHref(localized.sourceUrl || fact.sourceUrl);
  const mediaProviderLabel = providerLabelFromUrls([
    resolvedGifUrl,
    fact.gifUrl,
    mediaMeta?.posterUrl || fact.posterUrl,
    null,
  ]);

  latestCardActionsRef.current = {
    toggleLike: () => handleToggleLikeClick({ stopPropagation: () => {} } as React.MouseEvent),
    toggleSave: () => {
      onToggleFavorite(fact);
      vibrateTap(18);
    },
    openDetail: () => {
      if (onOpenDetail) {
        onOpenDetail(fact, resolvedGifUrl);
        return;
      }
      setCardOverlay('source');
    },
    toggleFlip: () => {
      openSharedDetail();
    },
    openDuel: () => {
      void trackEvent(factSlug, fact.category, 'duel');
      onOpenDuel(fact);
    },
    share: () => handleShareClick({ stopPropagation: () => {} } as React.MouseEvent),
  };

  return (
    <div
      ref={slideRef}
      data-testid="fact-card"
      data-fact-id={fact.id}
      data-active={isActive ? 'true' : 'false'}
      onClick={handleSceneClick}
      onDoubleClick={handleNativeDoubleClick}
      onPointerDown={handlePointerDownSlide}
      onPointerMove={handlePointerMoveSlide}
      onPointerUp={() => {
        clearLongPressTimer();
        setIsDragging(false);
      }}
      onPointerCancel={() => {
        clearLongPressTimer();
        setIsDragging(false);
      }}
      onTouchStart={() => setIsDragging(true)}
      onTouchEnd={() => setIsDragging(false)}
      style={{
        contain: 'layout style',
        willChange: isFlipping || isDragging ? 'transform' : 'auto',
      }}
      className="relative flex h-full min-h-full w-full shrink-0 flex-col overflow-hidden select-none bg-cik-bg text-cik-text"
    >
      <div className="perspective-1000 relative mx-auto flex h-full w-full flex-col overflow-hidden bg-cik-bg">
        <div className="pointer-events-none absolute inset-0 top-0 overflow-hidden rounded-none bg-cik-cta/10 lg:rounded-t-2xl">
          <CategoryMotionArt
            variant="hero"
            factId={fact.id}
            sketchType={fact.sketchType}
            category={fact.category}
            accentColor={fact.accentColor}
            iconName={fact.iconName}
            emoji={fact.emoji ?? catMeta.emoji}
            lang={lang}
            isFirstCard={isFirstCard}
            isActive={isActive}
            showMotionControl={!(resolvedGifUrl && !gifFailed)}
            onButtonPop={onButtonPop}
            topicText={topicText}
            tag={localized.tag}
          />

          {hasResolvedMedia ? (
            <CardMediaStage
              url={resolvedGifUrl}
              posterUrl={resolvedPosterUrl}
              mediaType={mediaMeta?.mediaType || fact.mediaType}
              mediaSource={mediaMeta?.mediaSource || fact.mediaSource}
              isActive={isActive}
              priority={isFirstCard}
              title={localized.title}
              failed={gifFailed}
              onFailed={() => setGifFailed(true)}
            />
          ) : null}
        </div>

        <div
          data-testid="fact-card-front"
          className={`pointer-events-none absolute inset-0 z-content flex flex-col justify-end overflow-hidden text-cik-text ${
            isFlipped ? 'hidden' : ''
          }`}
        >
          <div
            ref={bottomSheetRef}
            data-testid="fact-bottom-sheet"
            data-expanded={isExpanded ? 'true' : 'false'}
            data-story-scroll={isExpanded ? 'true' : undefined}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              if (!isExpanded) {
                onButtonPop();
                userCollapsedRef.current = false;
                setIsExpanded(true);
                onCardExpand?.(fact);
                void trackEvent(factSlug, fact.category, 'expand', { surface: 'bottom_sheet' });
              }
            }}
            className={`pointer-events-auto flex min-h-0 flex-col rounded-t-3xl border-t border-cik-line bg-cik-bg pl-4 pr-14 pt-0 shadow-[0_-12px_36px_rgba(0,0,0,0.16)] transition-[max-height,padding] duration-300 ease-out lg:pr-4 ${
              isExpanded && isSpoilerRevealed ? 'gap-1' : 'gap-2'
            } ${
              isExpanded
                ? `h-auto max-h-[calc(100%-2.5rem)] md:max-h-[90%] overflow-y-auto overscroll-y-contain scrollbar-thin ${
                    cookieBannerVisible
                      ? isSpoilerRevealed
                        ? 'pb-[calc(4.75rem+env(safe-area-inset-bottom)+72px)] md:pb-16'
                        : 'pb-[calc(5.25rem+env(safe-area-inset-bottom)+72px)] md:pb-16'
                      : isSpoilerRevealed
                        ? 'pb-[calc(4.75rem+env(safe-area-inset-bottom))] md:pb-2.5'
                        : 'pb-[calc(5.25rem+env(safe-area-inset-bottom))] md:pb-3.5'
                  }`
                : 'cursor-pointer overflow-hidden pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-4'
            }`}
          >
            <div
              className={`sticky top-0 z-10 -mx-1 shrink-0 bg-cik-bg px-1 ${
                isExpanded && isSpoilerRevealed ? 'pb-0.5 pt-1.5' : 'pb-1.5 pt-2.5 lg:pt-3'
              }`}
            >
              <div
                aria-hidden="true"
                className={`mx-auto h-1 w-9 shrink-0 rounded-full bg-cik-line ${
                  isExpanded && isSpoilerRevealed ? 'mb-1' : 'mb-1.5'
                }`}
              />

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1 rounded-full border border-cik-line bg-cik-surface px-2.5 py-0.5 text-[11px] font-medium leading-tight text-cik-text-2">
                  <img
                    src={catMeta.iconPath}
                    alt=""
                    aria-hidden="true"
                    width={12}
                    height={12}
                    loading="eager"
                    decoding="sync"
                    className="h-3 w-3 shrink-0 object-contain"
                  />
                  <span>{catMeta.label[effectiveUiLang] ?? catMeta.label[lang]}</span>
                </div>

                <button
                  type="button"
                  data-testid="front-see-details-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    onButtonPop();
                    setCardOverlay('source');
                  }}
                  onDoubleClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                  aria-label={chrome.sourceLabel}
                  className="pointer-events-auto inline-flex items-center gap-1 rounded-full border border-cik-line bg-cik-surface px-2.5 py-0.5 text-[11px] font-medium leading-tight text-cik-text-2 hover:bg-cik-surface-2 hover:text-cik-cta"
                >
                  <Info className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{chrome.sourceLabel}</span>
                </button>

                {isSrsReview ? (
                  <span
                    data-testid="srs-review-badge"
                    className="inline-flex items-center gap-1 rounded-full border border-cik-butter-text/20 bg-cik-butter px-2.5 py-0.5 text-[11px] font-extrabold leading-tight text-cik-butter-text"
                  >
                    {srsBadgeLabel || (effectiveUiLang === 'tr' ? 'Tekrar Zamanı' : 'Review Time')}
                  </span>
                ) : null}

                {isTranslating ? (
                  <span
                    data-testid="translating-badge"
                    className="inline-flex items-center gap-1 rounded-full border border-cik-line bg-cik-surface px-2.5 py-0.5 text-[11px] font-medium leading-tight text-cik-text-2"
                  >
                    <Loader2 className="h-3 w-3 shrink-0 animate-spin" aria-hidden="true" />
                    <span>{chrome.translatingLabel}</span>
                  </span>
                ) : null}
              </div>
            </div>

            <button
              type="button"
              data-testid="fact-headline-toggle"
              aria-expanded={isExpanded}
              onClick={(e) => {
                e.stopPropagation();
                onButtonPop();
                setIsExpanded((prev) => {
                  const next = !prev;
                  if (next) {
                    userCollapsedRef.current = false;
                    onCardExpand?.(fact);
                    void trackEvent(factSlug, fact.category, 'expand', { surface: 'headline' });
                  } else {
                    userCollapsedRef.current = true;
                  }
                  return next;
                });
              }}
              onDoubleClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              className="pointer-events-auto w-full shrink-0 cursor-pointer rounded-cik-sm text-left"
            >
              <h2
                data-testid="fact-headline"
                dir={uiDir}
                className="cik-title-2 cursor-pointer text-cik-text"
              >
                <SpoilerRevealText
                  text={localized.title}
                  target={spoilerTarget}
                  revealed={isSpoilerRevealed}
                  badgeLabel={chrome.hiddenAnswerLabel}
                />
              </h2>
            </button>

            {!isExpanded && (
              <button
                type="button"
                data-testid="fact-expand-hint"
                onClick={(e) => {
                  e.stopPropagation();
                  onButtonPop();
                  userCollapsedRef.current = false;
                  setIsExpanded(true);
                  onCardExpand?.(fact);
                  void trackEvent(factSlug, fact.category, 'expand', { surface: 'expand_hint' });
                }}
                onDoubleClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                className="inline-flex w-fit items-center gap-1 text-xs font-bold text-cik-cta"
              >
                {localized.guessChallenge ? chrome.readMoreGuess : chrome.readMore}
              </button>
            )}

            {isExpanded ? (
              <div
                className={`flex flex-col ${isSpoilerRevealed ? 'gap-1 pt-0' : 'gap-2.5 pt-0.5'}`}
              >
                <div
                  data-testid="fact-details-drawer"
                  onClick={(e) => {
                    e.stopPropagation();
                    onButtonPop();
                    setIsExpanded((prev) => {
                      const next = !prev;
                      userCollapsedRef.current = !next;
                      return next;
                    });
                  }}
                  onDoubleClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                  className="pointer-events-auto min-h-0 cursor-pointer"
                >
                  <p
                    data-testid="fact-body"
                    dir={uiDir}
                    className="cik-body line-clamp-none text-cik-text-2"
                  >
                    <SpoilerRevealText
                      text={localized.factText}
                      target={spoilerTarget}
                      revealed={isSpoilerRevealed}
                      badgeLabel={chrome.hiddenAnswerLabel}
                      renderPlain={
                        vocabPool && vocabPool.length > 0
                          ? (plain) => (
                              <ClilHighlightText
                                text={plain}
                                vocabPool={vocabPool}
                                uiLang={effectiveUiLang}
                                enableInternalDrawer={false}
                                onSelectWord={(card) => {
                                  onButtonPop();
                                  setClilCard(card);
                                }}
                              />
                            )
                          : undefined
                      }
                    />
                  </p>
                  <span
                    data-testid="fact-collapse-hint"
                    className={`cik-caption-2 inline-flex items-center gap-1 font-bold text-cik-cta ${
                      isSpoilerRevealed ? 'mt-0.5' : 'mt-1.5'
                    }`}
                  >
                    {chrome.collapse}
                  </span>
                </div>

                {localized.guessChallenge && (
                  <div className={isSpoilerRevealed ? 'pt-0' : 'pt-0.5'}>
                    <GuessWidget
                      factId={fact.id}
                      challenge={localized.guessChallenge}
                      lang={lang}
                      uiLang={effectiveUiLang}
                      initialAnsweredState={savedGuessResult}
                      onGuessLocked={(id) => {
                        markFactSeenInStorage(fact);
                        setLocalGuessLocked(true);
                        onGuessLocked?.(id);
                      }}
                      onGuessAnswered={(xpAwarded, accurate, details) => {
                        const nextTier: 'spotOn' | 'close' | 'participated' =
                          xpAwarded >= 20 ? 'spotOn' : xpAwarded >= 15 ? 'close' : 'participated';
                        setSavedGuessResult({
                          tier: nextTier,
                          earnedXp: xpAwarded,
                          accuracyPct: details.accuracyPct,
                          ...(typeof details.userGuess === 'number' &&
                          Number.isFinite(details.userGuess)
                            ? { userGuess: details.userGuess }
                            : {}),
                        });
                        setLocalGuessLocked(true);
                        onGuessLocked?.(fact.id);
                        onGuessReward(xpAwarded, accurate, fact.category, details.accuracyPct);
                        if (isSrsReview) {
                          void recordSrsReviewAndSync('fact', fact.id, accurate ? 'good' : 'hard');
                        }
                        void trackEvent(factSlug, fact.category, 'quick_guess', {
                          guess: details.userGuess,
                          target: details.correctValue,
                          accuracy: details.accuracyPct,
                          accurate,
                          category: fact.category,
                          xp_awarded: xpAwarded,
                        });
                      }}
                      onRequestFlip={() => openSharedDetail()}
                      onButtonPop={onButtonPop}
                    />
                  </div>
                )}

                {isFirstCard && !hasSwipedPastFirst && !isFlipped ? (
                  <div className="flex shrink-0 justify-center pt-1 pb-0.5">
                    <button
                      type="button"
                      data-testid="first-card-swipe-cue"
                      data-reduced-motion={prefersReducedMotion ? 'true' : 'false'}
                      onClick={(e) => {
                        e.stopPropagation();
                        onButtonPop();
                        onNextSlide();
                      }}
                      onDoubleClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => e.stopPropagation()}
                      onTouchStart={(e) => e.stopPropagation()}
                      className={`pointer-events-auto inline-flex min-h-8 items-center gap-1.5 rounded-full border px-4 py-1.5 text-xs font-semibold transition-colors ${
                        isSpoilerRevealed
                          ? 'border-cik-cta bg-cik-cta text-cik-on-cta shadow-e1 hover:opacity-95'
                          : 'border-cik-berry/25 bg-cik-pink text-cik-berry hover:bg-cik-pink/80'
                      }`}
                    >
                      <motion.span
                        aria-hidden="true"
                        className="inline-flex items-center"
                        animate={prefersReducedMotion ? undefined : { y: [0, -2.5, 0] }}
                        transition={
                          prefersReducedMotion
                            ? undefined
                            : { duration: 1.8, repeat: Infinity, ease: 'easeInOut' }
                        }
                      >
                        <ChevronUp className="h-3.5 w-3.5" strokeWidth={2.25} />
                      </motion.span>
                      <span>{chrome.swipeUpNext}</span>
                    </button>
                  </div>
                ) : null}

                {allFacts && allFacts.length > 1 ? (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                    onTouchStart={(e) => e.stopPropagation()}
                  >
                    <RelatedFactChain
                      fact={fact}
                      allFacts={allFacts}
                      lang={effectiveUiLang}
                      seenIds={seenIds}
                      onSelectFact={onSelectRelatedFact}
                      onSeriesCompleted={onSeriesCompleted}
                      className={isSpoilerRevealed ? 'mt-0' : 'mt-1'}
                    />
                  </div>
                ) : null}
              </div>
            ) : isFirstCard && !hasSwipedPastFirst && !isFlipped ? (
              <div className="flex shrink-0 justify-center pt-1.5 pb-0.5">
                <button
                  type="button"
                  data-testid="first-card-swipe-cue"
                  data-reduced-motion={prefersReducedMotion ? 'true' : 'false'}
                  onClick={(e) => {
                    e.stopPropagation();
                    onButtonPop();
                    onNextSlide();
                  }}
                  onDoubleClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                  className={`pointer-events-auto inline-flex min-h-8 items-center gap-1.5 rounded-full border px-4 py-1.5 text-xs font-semibold transition-colors ${
                    isSpoilerRevealed
                      ? 'border-cik-cta bg-cik-cta text-cik-on-cta shadow-e1 hover:opacity-95'
                      : 'border-cik-berry/25 bg-cik-pink text-cik-berry hover:bg-cik-pink/80'
                  }`}
                >
                  <motion.span
                    aria-hidden="true"
                    className="inline-flex items-center"
                    animate={prefersReducedMotion ? undefined : { y: [0, -2.5, 0] }}
                    transition={
                      prefersReducedMotion
                        ? undefined
                        : { duration: 1.8, repeat: Infinity, ease: 'easeInOut' }
                    }
                  >
                    <ChevronUp className="h-3.5 w-3.5" strokeWidth={2.25} />
                  </motion.span>
                  <span>{chrome.swipeUpNext}</span>
                </button>
              </div>
            ) : null}
          </div>
        </div>

        {!isFlipped && (
          <div
            data-testid="reels-action-column"
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            className="absolute right-2 bottom-[calc(6rem+env(safe-area-inset-bottom))] z-rail flex flex-col items-center gap-2 md:bottom-5 lg:hidden"
          >
            <div className="flex flex-col items-center gap-0.5">
              <IconButton
                label={
                  displayLikes > 0
                    ? `${chrome.likeLabel} ${displayLikes}`
                    : lang === 'tr'
                      ? isLiked
                        ? 'Beğeniyi kaldır'
                        : 'Beğen'
                      : isLiked
                        ? 'Unlike'
                        : 'Like'
                }
                aria-pressed={isLiked}
                data-testid="card-like-btn"
                data-liked={isLiked ? 'true' : 'false'}
                onClick={handleToggleLikeClick}
                className={isLiked ? 'bg-cik-cta text-cik-on-cta' : ''}
              >
                <Heart size={24} strokeWidth={2} className={isLiked ? 'fill-current' : ''} />
              </IconButton>
              {displayLikes > 0 ? (
                <span className="cik-caption-2 cik-tabular text-cik-text-2">
                  {displayLikes > 999 ? `${(displayLikes / 1000).toFixed(1)}k` : displayLikes}
                </span>
              ) : null}
            </div>
            <IconButton
              label={t.favorite}
              aria-pressed={isFavorite}
              data-testid="card-favorite-btn"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite(fact);
                vibrateTap(8);
              }}
              className={isFavorite ? 'bg-cik-butter text-cik-butter-text' : ''}
            >
              <Bookmark size={24} strokeWidth={2} className={isFavorite ? 'fill-current' : ''} />
            </IconButton>
            <IconButton
              label={t.flipToBack}
              data-testid="flip-card-btn"
              onClick={(e) => {
                e.stopPropagation();
                openSharedDetail();
              }}
            >
              <BookOpen size={24} strokeWidth={2} />
            </IconButton>
            <IconButton label={t.shareFact} data-testid="card-share-btn" onClick={handleShareClick}>
              <Share size={24} strokeWidth={2} />
            </IconButton>
          </div>
        )}
      </div>

      {cardOverlay === 'source' &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-testid="source-modal-backdrop"
            className="cik-scrim pointer-events-auto fixed inset-0 z-[100] flex items-end justify-center px-4 pt-4 pb-24 sm:items-center sm:p-4"
            onClick={(e) => {
              e.stopPropagation();
              setCardOverlay(null);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={chrome.sourceLabel}
              data-testid="source-modal"
              className="pointer-events-auto relative z-10 w-full max-w-[420px] rounded-sheet border border-cik-line bg-cik-bg-elevated/95 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-cik-text shadow-e3 backdrop-blur-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                aria-label={chrome.closeLabel}
                data-testid="source-modal-close"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setCardOverlay(null);
                }}
                className="pointer-events-auto absolute right-3 top-3 z-20 flex h-11 w-11 cursor-pointer items-center justify-center rounded-pill bg-cik-surface text-cik-text shadow-e1"
              >
                <X className="h-4 w-4" />
              </button>
              <p className="cik-footnote pr-12 text-cik-text-2">{chrome.sourceLabel}</p>
              <p className="cik-headline mt-2 text-cik-text" data-testid="fact-source-name">
                {resolvedSourceName}
              </p>
              {mediaProviderLabel ? (
                <p className="cik-subhead mt-1 text-cik-text-2" data-testid="source-provider-label">
                  {mediaProviderLabel}
                </p>
              ) : null}
              {resolvedSourceUrl ? (
                <a
                  href={resolvedSourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="cik-subhead mt-3 inline-flex min-h-11 items-center gap-2 text-cik-cta underline"
                >
                  <span>{lang === 'tr' ? 'Kaynağı aç' : 'Open source'}</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : null}
              <MediaAttributionBadge
                className="mt-3"
                lang={lang}
                card={{
                  gifUrl: resolvedGifUrl || fact.gifUrl,
                  posterUrl: mediaMeta?.posterUrl || fact.posterUrl,
                  mediaSource: mediaMeta?.mediaSource || fact.mediaSource,
                  mediaProvider: fact.mediaSource,
                  mediaCredit: fact.mediaCredit,
                }}
              />
            </div>
          </div>,
          document.body
        )}

      <AnimatePresence>
        {heartBursts.map((burst) => (
          <motion.div
            key={burst.id}
            data-testid="heart-burst"
            initial={{ scale: 0.25, opacity: 1, y: 0, rotate: -14 }}
            animate={{ scale: 1.9, opacity: 0, y: -76, rotate: 10 }}
            exit={{ opacity: 0 }}
            transition={motionSpring.stickerSlap}
            style={{ left: burst.x - 42, top: burst.y - 42 }}
            className="pointer-events-none absolute z-toast text-cik-cta"
          >
            <Heart className="h-20 w-20 fill-current" />
          </motion.div>
        ))}
      </AnimatePresence>

      <div
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
      >
        <ClilWordDrawer
          card={clilCard}
          open={Boolean(clilCard)}
          uiLang={effectiveUiLang}
          nativeLang={effectiveNativeLang}
          onClose={() => setClilCard(null)}
        />
      </div>
    </div>
  );
}, areTikTokFactSlidePropsEqual);

export default TikTokFactSlide;
