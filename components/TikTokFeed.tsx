'use client';

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  CalendarCheck,
  Check,
  ChevronDown,
  Globe,
  Moon,
  RefreshCw,
  Sparkles,
  Sun,
} from 'lucide-react';
import AdSlot, { ADS_ENABLED } from '@/components/AdSlot';
import CategoryIcon from '@/components/CategoryIcon';
import Skeleton from '@/components/cikartma/Skeleton';
import { type CefrLevelFilter, type LanguagePairSelection } from '@/components/LanguagePickerBar';
import LanguageSwitchButton from '@/components/LanguageSwitchButton';
import MythFactSlide, { type MythFactAnswerResult } from '@/components/MythFactSlide';
import NotificationsBell from '@/components/NotificationsBell';
import QuizCtaSlide from '@/components/QuizCtaSlide';
import TikTokFactSlide, {
  preloadFactCardMedia,
  preloadVocabCardMedia,
} from '@/components/TikTokFactSlide';
import TimelineSlide, { type TimelineCompleteResult } from '@/components/TimelineSlide';
import VocabularySlide from '@/components/VocabularySlide';
import type { UiStrings } from '@/i18n/lazyLoader';
import {
  getCategoriesBySuperGroup,
  getCategoryMeta,
  SUPER_GROUPS,
  type CategoryFilter,
  type CategoryId,
  type CategorySuperGroupId,
  type Language,
} from '@/i18n/translations';
import {
  getLanguageMeta,
  normalizeEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import { getUiChromeCopy } from '@/lib/uiChromeCopy';
import type { SrsCardState } from '@/lib/srs';
import type { FactCard, LocalizedContent } from '@/types/fact';
import type { VocabularyCard } from '@/types/vocabulary';
import { getVocabularyFacts } from '@/data/vocabularyFacts';
import { markFactSeenInStorage } from '@/utils/seenFacts';
import {
  getDueLocalSrsItems,
  interleaveSrsCards,
  recordSrsReviewAndSync,
  SRS_UPDATED_EVENT,
  syncDueSrsItemsFromApi,
  type WithSrsMeta,
} from '@/utils/srsQueue';

const TR_LANGUAGE_NAMES: Record<EnabledLanguageCode, string> = {
  tr: 'Türkçe',
  en: 'İngilizce',
  es: 'İspanyolca',
  de: 'Almanca',
  fr: 'Fransızca',
  it: 'İtalyanca',
  pt: 'Portekizce',
  ja: 'Japonca',
  ko: 'Korece',
  ar: 'Arapça',
  ru: 'Rusça',
  zh: 'Çince',
};

function getFriendlyTargetLanguageLabel(
  code: EnabledLanguageCode,
  uiLang: EnabledLanguageCode
): string {
  if (uiLang === 'tr') return TR_LANGUAGE_NAMES[code] ?? code.toUpperCase();
  const meta = getLanguageMeta(code);
  return meta?.englishName ?? code.toUpperCase();
}

export type VocabLevelFilter = 'all' | 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';

const VOCAB_LEVEL_OPTIONS: ReadonlyArray<{
  id: VocabLevelFilter;
  labelTr: string;
  labelEn: string;
}> = [
  { id: 'all', labelTr: 'Tümü', labelEn: 'All' },
  { id: 'A1', labelTr: 'A1', labelEn: 'A1' },
  { id: 'A2', labelTr: 'A2', labelEn: 'A2' },
  { id: 'B1', labelTr: 'B1', labelEn: 'B1' },
  { id: 'B2', labelTr: 'B2', labelEn: 'B2' },
  { id: 'C1', labelTr: 'C1', labelEn: 'C1' },
  { id: 'C2', labelTr: 'C2', labelEn: 'C2' },
];

function normalizeVocabLevelParam(raw: string | null): VocabLevelFilter {
  const clean = (raw || '').trim().toUpperCase();
  if (
    clean === 'A1' ||
    clean === 'A2' ||
    clean === 'B1' ||
    clean === 'B2' ||
    clean === 'C1' ||
    clean === 'C2'
  ) {
    return clean;
  }
  return 'all';
}

function matchesVocabLevel(cefrLevel: string | undefined, filter: VocabLevelFilter): boolean {
  if (filter === 'all') return true;
  const tokens = (cefrLevel || 'B2').toUpperCase().split(/[^A-Z0-9]+/);
  return tokens.includes(filter);
}

const GESTURE_LOCK_MS = 450;
const WHEEL_THRESHOLD_PX = 50;
const EMPTY_SEEN_IDS: string[] = [];

function normalizeWheelDelta(event: WheelEvent): number {
  if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) return event.deltaY * WHEEL_THRESHOLD_PX;
  if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE)
    return Math.sign(event.deltaY) * WHEEL_THRESHOLD_PX;
  return event.deltaY;
}

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export type FeedSlideItem =
  | { type: 'fact'; key: string; fact: FactCard; factIndex: number }
  | { type: 'vocabulary'; key: string; card: VocabularyCard; vocabIndex: number }
  | { type: 'quizCta'; key: string; ctaIndex: number }
  | { type: 'ad'; key: string; adIndex: number };

export type FeedRenderSlideItem = WithSrsMeta<FeedSlideItem>;

export interface TikTokFeedHandle {
  scrollToTop: () => void;
  scrollToNext: (fromSlideIdx?: number) => void;
  scrollToPrev: (fromSlideIdx?: number) => void;
  scrollToFactId?: (factId: string) => boolean;
}

interface TikTokFeedProps {
  deckFacts: FactCard[];
  allFacts?: FactCard[];
  seenIds?: string[];
  lang: Language;
  uiLang?: EnabledLanguageCode;
  nativeLang?: EnabledLanguageCode;
  targetLang?: EnabledLanguageCode;
  cefrLevel?: CefrLevelFilter;
  uiStrings?: UiStrings;
  factTranslations?: Record<string, Partial<LocalizedContent>>;
  translatingFactKeys?: Record<string, boolean>;
  darkMode: boolean;
  soundEnabled: boolean;
  activeCategory: CategoryFilter;
  activeSuperGroup?: CategorySuperGroupId;
  vocabLevelFilter?: VocabLevelFilter;
  favoriteIds: string[];
  cardsSinceLastQuiz: number;
  cookieBannerVisible?: boolean;
  isExploreVisible?: boolean;
  isOverlayOpen?: boolean;
  suppressUrlSync?: boolean;
  initialSlideIndex?: number;
  onSelectCategory: (cat: CategoryFilter) => void;
  onChangeSuperGroup?: (group: CategorySuperGroupId) => void;
  onChangeVocabLevel?: (level: VocabLevelFilter) => void;
  onOpenLanguageModal?: () => void;
  onChangeLang?: (lang: Language) => void;
  onChangeUiLang?: (lang: EnabledLanguageCode) => void;
  onChangeLanguagePair?: (next: LanguagePairSelection) => void;
  onToggleDarkMode: () => void;
  onToggleSound: () => void;
  onCardExpand?: (fact: FactCard) => void;
  onFlipCard: (fact: FactCard) => void;
  onBeforeSlideNavigate?: () => void;
  onOpenDetail?: (fact: FactCard, resolvedGifUrl?: string | null) => void;
  onDoubleTapLike: (fact: FactCard) => void;
  onDwellRead: (fact: FactCard) => void;
  onMarkFactSeen?: (fact: FactCard) => void;
  onOpenDuelFromCard: (fact: FactCard) => void;
  onOpenStoryShare: (fact: FactCard) => void;
  onOpenShareVocab?: (card: VocabularyCard) => void;
  onGuessReward: (
    xp: number,
    accurate: boolean,
    category?: CategoryId,
    accuracyPct?: number
  ) => void;
  onGuessLocked?: (factId: string) => void;
  lockedFactIds?: Record<string, boolean>;
  onToggleFavorite: (fact: FactCard) => void;
  onOpenQuizHub: () => void;
  onOpenDailyTriple?: () => void;
  onButtonPop: () => void;
  onSlideIndexChange?: (slideIndex: number) => void;
  onEarnXp?: (xp: number, source?: string) => void;
  onActiveFactChange?: (fact: FactCard | null) => void;
  onActiveSlideChange?: (slide: FeedSlideItem | null) => void;
  onSuccessSound?: () => void;
  onWrongSound?: () => void;
  vocabularyCards?: VocabularyCard[];
  clilVocabPool?: VocabularyCard[];
  vocabLoading?: boolean;
  onRetryVocab?: () => void;
  onSelectRelatedFact?: (fact: FactCard) => void;
  onSeriesCompleted?: (seriesKey: string, xpAwarded: number) => void;
}

const TikTokFeed = React.memo(
  forwardRef<TikTokFeedHandle, TikTokFeedProps>(function TikTokFeed(
    {
      deckFacts,
      allFacts,
      seenIds,
      lang,
      uiLang,
      nativeLang,
      targetLang,
      cefrLevel,
      uiStrings,
      factTranslations,
      translatingFactKeys,
      darkMode,
      soundEnabled: _soundEnabled,
      activeCategory,
      activeSuperGroup: controlledSuperGroup,
      vocabLevelFilter: controlledVocabLevelFilter,
      favoriteIds,
      cardsSinceLastQuiz,
      cookieBannerVisible = false,
      isExploreVisible = true,
      isOverlayOpen = false,
      suppressUrlSync = false,
      initialSlideIndex = 0,
      onSelectCategory,
      onChangeSuperGroup,
      onChangeVocabLevel,
      onOpenLanguageModal,
      onChangeLanguagePair,
      onToggleDarkMode,
      onCardExpand,
      onFlipCard,
      onBeforeSlideNavigate,
      onOpenDetail,
      onDoubleTapLike,
      onDwellRead,
      onMarkFactSeen,
      onOpenDuelFromCard,
      onOpenStoryShare,
      onOpenShareVocab,
      onGuessReward,
      onGuessLocked,
      lockedFactIds,
      onToggleFavorite,
      onOpenQuizHub,
      onOpenDailyTriple,
      onButtonPop,
      onSlideIndexChange,
      onEarnXp,
      onActiveFactChange,
      onActiveSlideChange,
      onSuccessSound,
      onWrongSound,
      vocabularyCards,
      clilVocabPool,
      vocabLoading = false,
      onRetryVocab,
      onSelectRelatedFact,
      onSeriesCompleted,
    },
    ref
  ) {
    const scrollRef = useRef<HTMLDivElement>(null);
    const favoriteIdSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);
    const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const safeInitialIndex = Math.max(0, initialSlideIndex);
    const activeIndexRef = useRef<number>(safeInitialIndex);
    const prevSafeInitialIndexRef = useRef<number>(safeInitialIndex);
    const hasRestoredInitialScrollRef = useRef<boolean>(false);
    const prevTrackedSlideIdxRef = useRef<number | null>(null);
    const lastProgrammaticStepRef = useRef<{ index: number; at: number } | null>(null);
    const programmaticTargetRef = useRef<{ index: number; until: number } | null>(null);
    const snapVerifyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const snapScrollEndCleanupRef = useRef<(() => void) | null>(null);
    const prevCategoryRef = useRef<CategoryFilter>(activeCategory);
    const gestureLockUntilRef = useRef<number>(0);
    const wheelAccumRef = useRef<number>(0);
    const wheelAccumAtRef = useRef<number>(0);
    const scrollAnimRef = useRef<{ raf: number; velocity: number } | null>(null);
    const touchDrawerRef = useRef<{
      startX: number;
      startY: number;
      startScrollTop: number;
      insideSheet: boolean;
      closedDuringGesture: boolean;
      lockedVertical: boolean;
    } | null>(null);
    const onSlideIndexChangeRef = useRef(onSlideIndexChange);
    onSlideIndexChangeRef.current = onSlideIndexChange;
    const onActiveFactChangeRef = useRef(onActiveFactChange);
    onActiveFactChangeRef.current = onActiveFactChange;
    const onActiveSlideChangeRef = useRef(onActiveSlideChange);
    onActiveSlideChangeRef.current = onActiveSlideChange;
    const onMarkFactSeenRef = useRef(onMarkFactSeen);
    onMarkFactSeenRef.current = onMarkFactSeen;
    const isExploreVisibleRef = useRef(isExploreVisible);
    isExploreVisibleRef.current = isExploreVisible;
    const suppressUrlSyncRef = useRef(suppressUrlSync);
    suppressUrlSyncRef.current = suppressUrlSync;
    const onBeforeSlideNavigateRef = useRef(onBeforeSlideNavigate);
    onBeforeSlideNavigateRef.current = onBeforeSlideNavigate;
    const [activeIndex, setActiveIndex] = useState<number>(safeInitialIndex);
    const [hasSwipedPastFirst, setHasSwipedPastFirst] = useState<boolean>(
      () => safeInitialIndex > 0
    );
    useEffect(() => {
      if (activeIndex > 0) {
        setHasSwipedPastFirst(true);
      }
    }, [activeIndex]);
    const isReturningUser = (seenIds?.length ?? 0) > 1;
    const [internalVocabLevelFilter, setInternalVocabLevelFilter] =
      useState<VocabLevelFilter>('all');
    const [internalActiveSuperGroup, setInternalActiveSuperGroup] =
      useState<CategorySuperGroupId>('all');
    const vocabLevelFilter = controlledVocabLevelFilter ?? internalVocabLevelFilter;
    const activeSuperGroup = controlledSuperGroup ?? internalActiveSuperGroup;
    const setVocabLevelFilter = useCallback(
      (next: VocabLevelFilter) => {
        setInternalVocabLevelFilter(next);
        onChangeVocabLevel?.(next);
      },
      [onChangeVocabLevel]
    );
    const setActiveSuperGroup = useCallback(
      (next: CategorySuperGroupId) => {
        setInternalActiveSuperGroup(next);
        onChangeSuperGroup?.(next);
      },
      [onChangeSuperGroup]
    );
    const [drawerSuperGroup, setDrawerSuperGroup] = useState<CategorySuperGroupId>('all');
    const [dueSrsItems, setDueSrsItems] = useState<SrsCardState[]>([]);
    const [isCategoryDrawerOpen, setIsCategoryDrawerOpen] = useState<boolean>(false);
    const [showCategorySkeleton, setShowCategorySkeleton] = useState(false);
    const categoryMenuRef = useRef<HTMLDivElement>(null);
    const categoryBtnRef = useRef<HTMLButtonElement>(null);
    const [chromeBlocked, setChromeBlocked] = useState<boolean>(false);
    const [hudTraveling, setHudTraveling] = useState(false);
    const overlayLocked = Boolean(isOverlayOpen || isCategoryDrawerOpen || chromeBlocked);
    const overlayLockedRef = useRef<boolean>(overlayLocked);
    overlayLockedRef.current = overlayLocked;
    const effectiveUiLang: EnabledLanguageCode = normalizeEnabledLanguage(uiLang) ?? lang;
    const chrome = getUiChromeCopy(effectiveUiLang);
    const uiDir = getLanguageMeta(effectiveUiLang)?.dir ?? 'ltr';
    const activeCategoryMeta = getCategoryMeta(activeCategory);
    const activeGroupMeta = SUPER_GROUPS.find((g) => g.id === activeSuperGroup);
    const categoryTriggerLabel =
      activeCategory === 'all'
        ? activeSuperGroup !== 'all' && activeGroupMeta
          ? (activeGroupMeta.label[effectiveUiLang] ?? activeGroupMeta.label[lang])
          : chrome.categoryAll
        : (activeCategoryMeta.label[effectiveUiLang] ?? activeCategoryMeta.label[lang]);

    useEffect(() => {
      if (
        cefrLevel &&
        (cefrLevel === 'ALL' ||
          cefrLevel === 'A1' ||
          cefrLevel === 'A2' ||
          cefrLevel === 'B1' ||
          cefrLevel === 'B2' ||
          cefrLevel === 'C1' ||
          cefrLevel === 'C2')
      ) {
        setVocabLevelFilter(cefrLevel === 'ALL' ? 'all' : cefrLevel);
      }
    }, [cefrLevel, setVocabLevelFilter]);

    useEffect(() => {
      if (activeCategory === 'all') return;
      const ownerGroup = SUPER_GROUPS.find(
        (g) => g.id !== 'all' && g.categories.includes(activeCategory)
      );
      if (ownerGroup && ownerGroup.id !== activeSuperGroup) {
        setActiveSuperGroup(ownerGroup.id);
      }
    }, [activeCategory, activeSuperGroup, setActiveSuperGroup]);

    useEffect(() => {
      let cancelled = false;
      const refreshLocalDue = () => {
        if (!cancelled) {
          setDueSrsItems(getDueLocalSrsItems());
        }
      };
      refreshLocalDue();
      void syncDueSrsItemsFromApi().then((items) => {
        if (!cancelled) setDueSrsItems(items);
      });
      window.addEventListener(SRS_UPDATED_EVENT, refreshLocalDue);
      return () => {
        cancelled = true;
        window.removeEventListener(SRS_UPDATED_EVENT, refreshLocalDue);
      };
    }, []);

    const normalizedTargetLang = normalizeEnabledLanguage(targetLang) ?? 'en';

    const vocabPool = useMemo(() => {
      const staticVocab = getVocabularyFacts();
      if (!vocabularyCards || vocabularyCards.length === 0) {
        return normalizedTargetLang === 'en' ? staticVocab : [];
      }
      const basePool =
        normalizedTargetLang === 'en' ? [...vocabularyCards, ...staticVocab] : vocabularyCards;
      const seenWords = new Set<string>();
      const seenIds = new Set<string>();
      const merged: VocabularyCard[] = [];
      for (const card of basePool) {
        const wordKey = card.word.trim().toLowerCase();
        if (!wordKey || seenWords.has(wordKey) || seenIds.has(card.id)) continue;
        seenWords.add(wordKey);
        seenIds.add(card.id);
        merged.push(card);
      }
      return merged;
    }, [vocabularyCards, normalizedTargetLang]);

    const effectiveClilVocabPool = useMemo(() => {
      if (clilVocabPool && clilVocabPool.length > 0) return clilVocabPool;
      return vocabPool;
    }, [clilVocabPool, vocabPool]);

    const filteredVocabPool = useMemo(() => {
      const targetMatched = vocabPool.filter(
        (card) => (normalizeEnabledLanguage(card.targetLang) ?? 'en') === normalizedTargetLang
      );
      if (targetMatched.length === 0) return [];
      if (vocabLevelFilter === 'all') return targetMatched;
      const filtered = targetMatched.filter((card) =>
        matchesVocabLevel(card.cefrLevel, vocabLevelFilter)
      );
      return filtered.length > 0 ? filtered : targetMatched;
    }, [vocabPool, normalizedTargetLang, vocabLevelFilter]);

    useIsomorphicLayoutEffect(() => {
      if (typeof window === 'undefined') return;
      const levelParam = normalizeVocabLevelParam(
        new URLSearchParams(window.location.search).get('level')
      );
      if (levelParam !== 'all') {
        setVocabLevelFilter(levelParam);
      }
    }, [setVocabLevelFilter]);

    const slides: FeedRenderSlideItem[] = useMemo(() => {
      const items: FeedSlideItem[] = [];
      let adCount = 0;
      let ctaCount = 0;
      const srsBadgeLabel = effectiveUiLang === 'tr' ? 'Tekrar Zamanı' : 'Review Time';

      if (activeCategory === 'vocabulary') {
        const vocabSlides: FeedSlideItem[] = filteredVocabPool.map((card, idx) => ({
          type: 'vocabulary' as const,
          key: `vocab-${card.id}-${idx}`,
          card,
          vocabIndex: idx,
        }));
        const vocabDue = dueSrsItems.filter((item) => item.itemType === 'vocab');
        const vocabLookup: FeedSlideItem[] = filteredVocabPool.map((card, idx) => ({
          type: 'vocabulary' as const,
          key: `srs-vocab-${card.id}-${idx}`,
          card,
          vocabIndex: idx,
        }));
        return interleaveSrsCards(vocabSlides, vocabDue, {
          interval: 6,
          badgeLabel: srsBadgeLabel,
          lookupPool: vocabLookup,
        });
      }

      const activeGroupCategories =
        activeCategory === 'all' && activeSuperGroup !== 'all'
          ? new Set<CategoryFilter>(
              SUPER_GROUPS.find((g) => g.id === activeSuperGroup)?.categories ?? []
            )
          : null;
      const factSource =
        activeGroupCategories && allFacts && allFacts.length > 0
          ? allFacts.filter((fact) => activeGroupCategories.has(fact.category))
          : activeGroupCategories
            ? deckFacts.filter((fact) => activeGroupCategories.has(fact.category))
            : deckFacts;
      const effectiveDeck = factSource.length > 0 ? factSource : deckFacts;

      let vocabCursor = 0;
      effectiveDeck.forEach((fact, idx) => {
        items.push({ type: 'fact', key: `fact-${fact.id}-${idx}`, fact, factIndex: idx });
        const position = idx + 1;

        if (
          activeSuperGroup === 'language_culture' &&
          activeCategory === 'all' &&
          position % 3 === 0 &&
          filteredVocabPool.length > 0
        ) {
          const vCard = filteredVocabPool[vocabCursor % filteredVocabPool.length];
          vocabCursor += 1;
          items.push({
            type: 'vocabulary',
            key: `lang-group-vocab-${vCard.id}-${idx}`,
            card: vCard,
            vocabIndex: vocabCursor - 1,
          });
        }

        const hasMoreFacts = idx < effectiveDeck.length - 1;
        if (!hasMoreFacts) return;

        if (position % 13 === 0) {
          items.push({ type: 'quizCta', key: `quiz-cta-${ctaCount}-${idx}`, ctaIndex: ctaCount });
          ctaCount += 1;
        } else if (ADS_ENABLED && position % 6 === 0) {
          items.push({ type: 'ad', key: `ad-${adCount}-${idx}`, adIndex: adCount });
          adCount += 1;
        }
      });

      const factLookupPoolSource = allFacts && allFacts.length > 0 ? allFacts : deckFacts;
      const scopedFactLookup: FeedSlideItem[] = factLookupPoolSource
        .filter((f) => {
          if (activeCategory !== 'all') return f.category === activeCategory;
          if (activeGroupCategories) return activeGroupCategories.has(f.category);
          return true;
        })
        .map((fact, idx) => ({
          type: 'fact' as const,
          key: `srs-fact-${fact.id}-${idx}`,
          fact,
          factIndex: idx,
        }));
      const lookupPool: FeedSlideItem[] =
        activeCategory === 'all' && activeSuperGroup === 'all'
          ? [
              ...scopedFactLookup,
              ...filteredVocabPool.map((card, idx) => ({
                type: 'vocabulary' as const,
                key: `srs-vocab-${card.id}-${idx}`,
                card,
                vocabIndex: idx,
              })),
            ]
          : scopedFactLookup;
      const filteredDue =
        activeCategory === 'all' && activeSuperGroup === 'all'
          ? dueSrsItems
          : dueSrsItems.filter((d) => d.itemType === 'fact');

      return interleaveSrsCards(items, filteredDue, {
        interval: 6,
        badgeLabel: srsBadgeLabel,
        lookupPool,
      });
    }, [
      deckFacts,
      allFacts,
      activeCategory,
      activeSuperGroup,
      filteredVocabPool,
      dueSrsItems,
      effectiveUiLang,
    ]);

    // Synchronously restore exact scrollTop when returning or resolving deep-linked ?vocab= / ?slide index
    useIsomorphicLayoutEffect(() => {
      const initialChanged = prevSafeInitialIndexRef.current !== safeInitialIndex;
      prevSafeInitialIndexRef.current = safeInitialIndex;
      if (
        hasRestoredInitialScrollRef.current &&
        !(initialChanged && safeInitialIndex > 0 && activeIndexRef.current === 0)
      ) {
        return;
      }
      const container = scrollRef.current;
      if (!container || slides.length === 0) return;
      hasRestoredInitialScrollRef.current = true;
      const clamped = Math.max(0, Math.min(safeInitialIndex, slides.length - 1));
      if (clamped > 0) {
        activeIndexRef.current = clamped;
        prevTrackedSlideIdxRef.current = clamped;
        setActiveIndex(clamped);
        const targetNode = container.querySelector<HTMLElement>(`[data-slide-index="${clamped}"]`);
        const slideHeight = container.clientHeight || window.innerHeight;
        const targetTop = targetNode ? targetNode.offsetTop : clamped * slideHeight;
        const prevBehavior = container.style.scrollBehavior;
        container.style.scrollBehavior = 'auto';
        container.scrollTop = targetTop;
        container.style.scrollBehavior = prevBehavior;
      }
    }, [safeInitialIndex, slides.length]);

    // Preserve active slide scrollTop when toggling back from full-page subviews (Detail, Share, Profile)
    useIsomorphicLayoutEffect(() => {
      if (!isExploreVisible) return;
      const container = scrollRef.current;
      if (!container || slides.length === 0) return;
      const currentIdx = Math.max(0, Math.min(activeIndexRef.current, slides.length - 1));
      if (currentIdx === 0) return;
      const targetNode = container.querySelector<HTMLElement>(`[data-slide-index="${currentIdx}"]`);
      const slideHeight = container.clientHeight || window.innerHeight;
      const targetTop = targetNode ? targetNode.offsetTop : currentIdx * slideHeight;
      if (Math.abs(container.scrollTop - targetTop) > 12) {
        const prevBehavior = container.style.scrollBehavior;
        container.style.scrollBehavior = 'auto';
        container.scrollTop = targetTop;
        container.style.scrollBehavior = prevBehavior;
      }
    }, [isExploreVisible, slides.length]);

    // Immediately record any swiped-past fact card in scrolly_seen_slugs_v1 without waiting for dwell or Guess Lock
    useEffect(() => {
      const prevIdx = prevTrackedSlideIdxRef.current;
      prevTrackedSlideIdxRef.current = activeIndex;
      if (prevIdx !== null && prevIdx !== activeIndex) {
        const prevSlide = slides[prevIdx];
        if (prevSlide?.type === 'fact') {
          markFactSeenInStorage(prevSlide.fact);
          onMarkFactSeenRef.current?.(prevSlide.fact);
        }
      }
    }, [activeIndex, slides]);

    const syncSlideUrl = useCallback(
      (settledIdx: number) => {
        if (
          !isExploreVisibleRef.current ||
          suppressUrlSyncRef.current ||
          typeof window === 'undefined'
        ) {
          return;
        }
        try {
          const currentUrl = new URL(window.location.href);
          const before = `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`;

          if (activeCategory === 'all') {
            currentUrl.searchParams.delete('category');
          } else {
            currentUrl.searchParams.set('category', activeCategory);
          }

          const settledSlide = slides[settledIdx];
          if (settledSlide?.type === 'fact') {
            // The open card stays in component state. The homepage URL is not a fact permalink.
            currentUrl.searchParams.delete('vocab');
            currentUrl.searchParams.delete('level');
            currentUrl.searchParams.delete('fact');
          } else if (settledSlide?.type === 'vocabulary') {
            currentUrl.searchParams.delete('fact');
            currentUrl.searchParams.set('vocab', settledSlide.card.id);
            if (vocabLevelFilter === 'all') {
              currentUrl.searchParams.delete('level');
            } else {
              currentUrl.searchParams.set('level', vocabLevelFilter);
            }
          } else {
            currentUrl.searchParams.delete('fact');
            currentUrl.searchParams.delete('vocab');
            currentUrl.searchParams.delete('level');
          }

          const after = `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`;
          if (after !== before) {
            window.history.replaceState(window.history.state, '', after);
          }
        } catch {
          // Ignore history API errors in restricted webviews
        }
      },
      [activeCategory, slides, vocabLevelFilter]
    );

    const scheduleSlideSettle = useCallback(
      (settledIdx: number) => {
        if (settleTimerRef.current) {
          clearTimeout(settleTimerRef.current);
        }
        settleTimerRef.current = setTimeout(() => {
          settleTimerRef.current = null;
          onSlideIndexChangeRef.current?.(settledIdx);
          syncSlideUrl(settledIdx);
        }, 150);
      },
      [syncSlideUrl]
    );

    useEffect(() => {
      const categoryChanged = prevCategoryRef.current !== activeCategory;
      prevCategoryRef.current = activeCategory;

      if (categoryChanged) {
        activeIndexRef.current = 0;
        prevTrackedSlideIdxRef.current = 0;
        lastProgrammaticStepRef.current = null;
        setActiveIndex(0);
        const container = scrollRef.current;
        if (container) {
          container.scrollTo({ top: 0, behavior: 'auto' });
        }
        syncSlideUrl(0);
        return;
      }

      // Clamp active index cleanly if deck shrinks without interrupting active swipe position
      if (slides.length > 0 && activeIndexRef.current >= slides.length) {
        const clamped = slides.length - 1;
        activeIndexRef.current = clamped;
        setActiveIndex(clamped);
      }
    }, [activeCategory, slides.length, syncSlideUrl]);

    // Detect active card with IntersectionObserver (threshold: 0.55) and debounce telemetry callback by 150ms
    useEffect(() => {
      const container = scrollRef.current;
      if (!container || slides.length === 0) return;

      const slideNodes = Array.from(container.querySelectorAll<HTMLElement>('[data-slide-index]'));
      if (slideNodes.length === 0) return;

      const observer = new IntersectionObserver(
        (entries) => {
          let bestIdx: number | null = null;
          let bestRatio = 0;

          for (const entry of entries) {
            if (
              entry.isIntersecting &&
              entry.intersectionRatio >= 0.55 &&
              entry.intersectionRatio >= bestRatio
            ) {
              const parsed = Number((entry.target as HTMLElement).dataset.slideIndex);
              if (Number.isFinite(parsed)) {
                bestIdx = parsed;
                bestRatio = entry.intersectionRatio;
              }
            }
          }

          if (bestIdx === null) return;
          const pendingTarget = programmaticTargetRef.current;
          if (pendingTarget && Date.now() < pendingTarget.until) {
            if (bestIdx !== pendingTarget.index) return;
            programmaticTargetRef.current = null;
          }
          const settledIdx = bestIdx;
          activeIndexRef.current = settledIdx;
          setActiveIndex((prev) => (prev === settledIdx ? prev : settledIdx));
          scheduleSlideSettle(settledIdx);
        },
        {
          root: container,
          threshold: [0.55, 0.75],
        }
      );

      slideNodes.forEach((node) => observer.observe(node));

      return () => {
        observer.disconnect();
        if (settleTimerRef.current) {
          clearTimeout(settleTimerRef.current);
          settleTimerRef.current = null;
        }
      };
    }, [slides, scheduleSlideSettle]);

    const getStepAnchorIndex = useCallback(() => {
      const recent = lastProgrammaticStepRef.current;
      if (recent && Date.now() - recent.at < GESTURE_LOCK_MS + 70) {
        return recent.index;
      }
      return activeIndexRef.current;
    }, []);

    const getSlideScrollTop = useCallback((container: HTMLElement, index: number): number => {
      const targetNode = container.querySelector<HTMLElement>(`[data-slide-index="${index}"]`);
      if (targetNode) {
        return targetNode.offsetTop;
      }
      return index * (container.clientHeight || window.innerHeight || 1);
    }, []);

    const findNearestSlideIndex = useCallback((container: HTMLElement): number => {
      const count = slidesRef.current.length;
      if (count === 0) return 0;
      const scrollTop = container.scrollTop;
      const nodes = container.querySelectorAll<HTMLElement>('[data-slide-index]');
      if (nodes.length > 0) {
        let bestIdx = -1;
        let bestDist = Infinity;
        nodes.forEach((node) => {
          const parsed = Number(node.dataset.slideIndex);
          if (!Number.isFinite(parsed)) return;
          const dist = Math.abs(node.offsetTop - scrollTop);
          if (dist < bestDist) {
            bestDist = dist;
            bestIdx = parsed;
          }
        });
        if (bestIdx >= 0) {
          return Math.max(0, Math.min(count - 1, bestIdx));
        }
      }
      const height = container.clientHeight || 1;
      return Math.max(0, Math.min(count - 1, Math.round(scrollTop / height)));
    }, []);

    const clearProgrammaticScrollSync = useCallback(() => {
      if (snapVerifyTimerRef.current) {
        clearTimeout(snapVerifyTimerRef.current);
        snapVerifyTimerRef.current = null;
      }
      if (snapScrollEndCleanupRef.current) {
        snapScrollEndCleanupRef.current();
        snapScrollEndCleanupRef.current = null;
      }
    }, []);

    const scrollToSlide = useCallback(
      (targetIndex: number) => {
        onBeforeSlideNavigateRef.current?.();
        const container = scrollRef.current;
        if (!container || slides.length === 0) return;
        const clamped = Math.max(0, Math.min(targetIndex, slides.length - 1));
        activeIndexRef.current = clamped;
        lastProgrammaticStepRef.current = { index: clamped, at: Date.now() };
        setActiveIndex((prev) => (prev === clamped ? prev : clamped));

        if (scrollAnimRef.current) {
          cancelAnimationFrame(scrollAnimRef.current.raf);
          scrollAnimRef.current = null;
        }
        clearProgrammaticScrollSync();

        const reduced =
          typeof window !== 'undefined' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        programmaticTargetRef.current = {
          index: clamped,
          until: Date.now() + (reduced ? 150 : 750),
        };

        const targetTop = getSlideScrollTop(container, clamped);
        container.scrollTo({
          top: targetTop,
          behavior: reduced ? 'auto' : 'smooth',
        });

        const reconcileAlignment = () => {
          clearProgrammaticScrollSync();
          const currentEl = scrollRef.current;
          if (currentEl) {
            const exactTop = getSlideScrollTop(currentEl, clamped);
            if (Math.abs(currentEl.scrollTop - exactTop) > 1) {
              currentEl.scrollTo({ top: exactTop, behavior: 'auto' });
            }
          }
          programmaticTargetRef.current = null;
        };

        const onScrollEnd = () => {
          reconcileAlignment();
        };
        container.addEventListener('scrollend', onScrollEnd, { once: true });
        snapScrollEndCleanupRef.current = () => {
          container.removeEventListener('scrollend', onScrollEnd);
        };
        snapVerifyTimerRef.current = setTimeout(reconcileAlignment, reduced ? 80 : 700);

        scheduleSlideSettle(clamped);
      },
      [slides.length, scheduleSlideSettle, getSlideScrollTop, clearProgrammaticScrollSync]
    );

    useImperativeHandle(
      ref,
      () => ({
        scrollToTop: () => {
          onBeforeSlideNavigateRef.current?.();
          if (scrollAnimRef.current) cancelAnimationFrame(scrollAnimRef.current.raf);
          scrollAnimRef.current = null;
          activeIndexRef.current = 0;
          lastProgrammaticStepRef.current = { index: 0, at: Date.now() };
          setActiveIndex(0);
          const container = scrollRef.current;
          if (container) {
            container.style.scrollSnapType = '';
            container.scrollTop = 0;
          }
          scheduleSlideSettle(0);
        },
        scrollToNext: (fromSlideIdx?: number) => {
          const current = typeof fromSlideIdx === 'number' ? fromSlideIdx : getStepAnchorIndex();
          scrollToSlide(current + 1);
        },
        scrollToPrev: (fromSlideIdx?: number) => {
          const current = typeof fromSlideIdx === 'number' ? fromSlideIdx : getStepAnchorIndex();
          scrollToSlide(current - 1);
        },
        scrollToFactId: (factId: string) => {
          const idx = slides.findIndex((s) => s.type === 'fact' && s.fact.id === factId);
          if (idx < 0) return false;
          scrollToSlide(idx);
          return true;
        },
      }),
      [getStepAnchorIndex, scheduleSlideSettle, scrollToSlide, slides]
    );

    const stepOneCard = useCallback(
      (direction: 1 | -1) => {
        const now = Date.now();
        if (now < gestureLockUntilRef.current) return;
        gestureLockUntilRef.current = now + GESTURE_LOCK_MS;
        scrollToSlide(getStepAnchorIndex() + direction);
      },
      [getStepAnchorIndex, scrollToSlide]
    );

    const slidesRef = useRef<FeedSlideItem[]>(slides);
    slidesRef.current = slides;

    // Preload poster & video metadata for the next 2 Explore slides
    useEffect(() => {
      if (!isExploreVisible || slides.length === 0) return;
      for (const offset of [1, 2]) {
        const nextSlide = slides[activeIndex + offset];
        if (!nextSlide) continue;
        if (nextSlide.type === 'fact') {
          preloadFactCardMedia(nextSlide.fact);
        } else if (nextSlide.type === 'vocabulary') {
          preloadVocabCardMedia(nextSlide.card);
        }
      }
    }, [activeIndex, slides, isExploreVisible]);

    const isBlockingOverlayDomOpen = (): boolean =>
      typeof document !== 'undefined' &&
      Boolean(
        document.querySelector(
          '[aria-modal="true"], [data-testid="desktop-category-drawer"], [data-testid="category-drawer"], [role="menu"]'
        )
      );

    // One key gesture = one card (arrows / J / K / PageUp / PageDown). Space flips or opens card details.
    useEffect(() => {
      const handleKeyDown = (e: KeyboardEvent) => {
        if (!isExploreVisibleRef.current) return;
        if (overlayLockedRef.current || isBlockingOverlayDomOpen()) return;
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)
        ) {
          return;
        }

        const key = e.key.toLowerCase();
        const isVerticalArrow = key === 'arrowdown' || key === 'arrowup';
        if (
          target &&
          target.closest('button, a, [role="button"]') &&
          (!isVerticalArrow ||
            Boolean(
              target.closest(
                '[role="menu"], [role="tablist"], [role="radiogroup"], [role="listbox"], [role="slider"]'
              )
            ))
        ) {
          return;
        }

        if (key === ' ' && !e.shiftKey) {
          const currentSlide = slidesRef.current[activeIndexRef.current];
          if (currentSlide?.type === 'fact') {
            e.preventDefault();
            window.dispatchEvent(
              new CustomEvent('scrolly-card-action', {
                detail: { factId: currentSlide.fact.id, action: 'flip' },
              })
            );
          } else if (currentSlide?.type === 'vocabulary') {
            e.preventDefault();
            window.dispatchEvent(
              new CustomEvent('scrolly-card-action', {
                detail: { vocabId: currentSlide.card.id, action: 'detail' },
              })
            );
          }
          return;
        }

        const forward = key === 'arrowdown' || key === 'pagedown' || key === 'j';
        const backward =
          key === 'arrowup' || key === 'pageup' || key === 'k' || (key === ' ' && e.shiftKey);
        if (!forward && !backward) return;
        e.preventDefault();
        stepOneCard(forward ? 1 : -1);
      };

      const handleFeedStep = (event: Event) => {
        if (!isExploreVisibleRef.current) return;
        if (overlayLockedRef.current || isBlockingOverlayDomOpen()) return;
        const direction = (event as CustomEvent<{ direction?: number }>).detail?.direction;
        if (direction !== 1 && direction !== -1) return;
        stepOneCard(direction);
      };

      window.addEventListener('keydown', handleKeyDown);
      window.addEventListener('scrolly-feed-step', handleFeedStep);
      return () => {
        window.removeEventListener('keydown', handleKeyDown);
        window.removeEventListener('scrolly-feed-step', handleFeedStep);
      };
    }, [stepOneCard]);

    const getActiveExpandedSheet = useCallback((): HTMLElement | null => {
      const container = scrollRef.current;
      if (!container) return null;
      return container.querySelector<HTMLElement>(
        '[data-testid="fact-card"][data-active="true"] [data-testid="fact-bottom-sheet"][data-expanded="true"]'
      );
    }, []);

    // Wheel and trackpad: collapse an open bottom sheet first, or step one card when closed.
    useEffect(() => {
      const handleWheel = (e: WheelEvent) => {
        if (!isExploreVisibleRef.current) return;
        const targetEl = e.target as HTMLElement | null;
        const insideOverlayContainer = Boolean(
          targetEl?.closest(
            '[role="menu"], [data-testid="desktop-category-drawer"], [data-testid="category-drawer"], [aria-modal="true"]'
          )
        );
        if (insideOverlayContainer) {
          return;
        }
        if (overlayLockedRef.current || isBlockingOverlayDomOpen()) {
          if (
            targetEl?.closest(
              '[data-testid="reels-desktop-shell"], [data-testid="tiktok-feed-container"]'
            )
          ) {
            e.preventDefault();
          }
          return;
        }
        if (
          !targetEl?.closest(
            '[data-testid="reels-desktop-shell"], [data-testid="tiktok-feed-container"]'
          )
        ) {
          return;
        }
        if (targetEl.closest('input, textarea, select, [contenteditable="true"]')) return;
        if (
          targetEl.closest('[data-testid="language-lab-overlay"], [data-testid="fact-card-back"]')
        )
          return;

        const vocabScroll = targetEl.closest('[data-vocab-scroll="true"]') as HTMLElement | null;
        if (vocabScroll && vocabScroll.scrollHeight > vocabScroll.clientHeight + 2) {
          const d = normalizeWheelDelta(e);
          const canInnerDown =
            d > 0 &&
            vocabScroll.scrollTop + vocabScroll.clientHeight < vocabScroll.scrollHeight - 2;
          const canInnerUp = d < 0 && vocabScroll.scrollTop > 2;
          if (!canInnerDown && !canInnerUp) {
            e.preventDefault();
            e.stopPropagation();
          }
          return;
        }

        const nested = targetEl.closest(
          '[data-scroll-contain="true"], [data-choice-scroll="true"]'
        ) as HTMLElement | null;
        if (nested && nested.scrollHeight > nested.clientHeight + 1) return;

        const otherStoryScroll = targetEl.closest(
          '[data-story-scroll="true"]'
        ) as HTMLElement | null;
        if (
          otherStoryScroll &&
          !otherStoryScroll.matches('[data-testid="fact-bottom-sheet"]') &&
          otherStoryScroll.scrollHeight > otherStoryScroll.clientHeight + 1
        ) {
          return;
        }

        const delta = normalizeWheelDelta(e);
        if (delta === 0) return;

        const expandedSheet = getActiveExpandedSheet();
        if (expandedSheet) {
          const insideSheet = expandedSheet.contains(targetEl);
          const canScrollInnerDown =
            delta > 0 &&
            expandedSheet.scrollTop + expandedSheet.clientHeight < expandedSheet.scrollHeight - 2;
          const canScrollInnerUp = delta < 0 && expandedSheet.scrollTop > 2;
          if (insideSheet && (canScrollInnerDown || canScrollInnerUp)) {
            return;
          }

          e.preventDefault();
          const now = Date.now();
          if (now < gestureLockUntilRef.current) {
            wheelAccumRef.current = 0;
            return;
          }
          if (now - wheelAccumAtRef.current > 160) wheelAccumRef.current = 0;
          if (
            Math.sign(wheelAccumRef.current) !== 0 &&
            Math.sign(wheelAccumRef.current) !== Math.sign(delta)
          ) {
            wheelAccumRef.current = 0;
          }
          wheelAccumRef.current += delta;
          wheelAccumAtRef.current = now;
          if (Math.abs(wheelAccumRef.current) < WHEEL_THRESHOLD_PX) return;
          wheelAccumRef.current = 0;
          gestureLockUntilRef.current = now + GESTURE_LOCK_MS;
          window.dispatchEvent(new CustomEvent('scrolly-collapse-active-drawer'));
          return;
        }

        e.preventDefault();

        const now = Date.now();
        if (now < gestureLockUntilRef.current) {
          wheelAccumRef.current = 0;
          return;
        }
        if (now - wheelAccumAtRef.current > 160) wheelAccumRef.current = 0;
        if (
          Math.sign(wheelAccumRef.current) !== 0 &&
          Math.sign(wheelAccumRef.current) !== Math.sign(delta)
        ) {
          wheelAccumRef.current = 0;
        }
        wheelAccumRef.current += delta;
        wheelAccumAtRef.current = now;
        if (Math.abs(wheelAccumRef.current) < WHEEL_THRESHOLD_PX) return;
        const direction: 1 | -1 = wheelAccumRef.current > 0 ? 1 : -1;
        wheelAccumRef.current = 0;
        stepOneCard(direction);
      };

      window.addEventListener('wheel', handleWheel, { capture: true, passive: false });
      return () => {
        window.removeEventListener('wheel', handleWheel, { capture: true });
        if (scrollAnimRef.current) cancelAnimationFrame(scrollAnimRef.current.raf);
      };
    }, [getActiveExpandedSheet, stepOneCard]);

    // Touch swipe down when drawer is open: collapse drawer instead of jumping to previous card.
    useEffect(() => {
      const container = scrollRef.current;
      if (!container) return;

      const handleTouchStart = (e: TouchEvent) => {
        if (e.touches.length !== 1 || !isExploreVisibleRef.current) {
          touchDrawerRef.current = null;
          return;
        }
        if (overlayLockedRef.current || isBlockingOverlayDomOpen()) {
          touchDrawerRef.current = null;
          return;
        }
        const targetEl = e.target as HTMLElement | null;
        if (
          targetEl?.closest(
            '[role="menu"], [data-testid="desktop-category-drawer"], [data-testid="category-drawer"]'
          )
        ) {
          touchDrawerRef.current = null;
          return;
        }
        if (
          targetEl?.closest(
            'input, textarea, select, [contenteditable="true"], [data-testid="guess-slider-input"]'
          )
        ) {
          touchDrawerRef.current = null;
          return;
        }
        const expandedSheet = getActiveExpandedSheet();
        if (!expandedSheet) {
          touchDrawerRef.current = null;
          return;
        }
        const touch = e.touches[0];
        touchDrawerRef.current = {
          startX: touch.clientX,
          startY: touch.clientY,
          startScrollTop: expandedSheet.scrollTop,
          insideSheet: expandedSheet.contains(targetEl),
          closedDuringGesture: false,
          lockedVertical: false,
        };
      };

      const handleTouchMove = (e: TouchEvent) => {
        const state = touchDrawerRef.current;
        if (!state || e.touches.length !== 1) return;
        if (state.closedDuringGesture) {
          e.preventDefault();
          return;
        }
        const expandedSheet = getActiveExpandedSheet();
        if (!expandedSheet) {
          touchDrawerRef.current = null;
          return;
        }
        const touch = e.touches[0];
        const dx = touch.clientX - state.startX;
        const dy = touch.clientY - state.startY;
        if (!state.lockedVertical && Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 10) {
          touchDrawerRef.current = null;
          return;
        }
        const atSheetTop = state.startScrollTop <= 2 && expandedSheet.scrollTop <= 0;
        if (dy > 0 && (!state.insideSheet || atSheetTop)) {
          state.lockedVertical = true;
          e.preventDefault();
          if (dy > 45) {
            state.closedDuringGesture = true;
            gestureLockUntilRef.current = Date.now() + GESTURE_LOCK_MS;
            window.dispatchEvent(new CustomEvent('scrolly-collapse-active-drawer'));
          }
        }
      };

      const clearTouchDrawer = () => {
        touchDrawerRef.current = null;
      };

      container.addEventListener('touchstart', handleTouchStart, { capture: true, passive: true });
      container.addEventListener('touchmove', handleTouchMove, { capture: true, passive: false });
      container.addEventListener('touchend', clearTouchDrawer, { capture: true, passive: true });
      container.addEventListener('touchcancel', clearTouchDrawer, { capture: true, passive: true });
      return () => {
        container.removeEventListener('touchstart', handleTouchStart, { capture: true });
        container.removeEventListener('touchmove', handleTouchMove, { capture: true });
        container.removeEventListener('touchend', clearTouchDrawer, { capture: true });
        container.removeEventListener('touchcancel', clearTouchDrawer, { capture: true });
      };
    }, [getActiveExpandedSheet]);

    useEffect(() => {
      if (chromeBlocked) setIsCategoryDrawerOpen(false);
    }, [chromeBlocked]);

    useEffect(() => {
      if (!isCategoryDrawerOpen) return;
      const onKey = (event: KeyboardEvent) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        setIsCategoryDrawerOpen(false);
        categoryBtnRef.current?.focus();
      };
      const onPointer = (event: PointerEvent) => {
        const root = categoryMenuRef.current;
        if (root && event.target instanceof Node && root.contains(event.target)) return;
        setIsCategoryDrawerOpen(false);
      };
      document.addEventListener('keydown', onKey);
      document.addEventListener('pointerdown', onPointer);
      return () => {
        document.removeEventListener('keydown', onKey);
        document.removeEventListener('pointerdown', onPointer);
      };
    }, [isCategoryDrawerOpen]);

    useEffect(() => {
      if (!showCategorySkeleton) return;
      const timer = window.setTimeout(() => setShowCategorySkeleton(false), 400);
      return () => window.clearTimeout(timer);
    }, [showCategorySkeleton, activeCategory]);

    // Share, flip, and notification sheets hide the HUD. The dock listens to the same event.
    useEffect(() => {
      const onChromeBlock = (event: Event) => {
        const detail = (event as CustomEvent<{ open?: boolean }>).detail;
        setChromeBlocked(Boolean(detail?.open));
      };
      window.addEventListener('scrolly-chrome-block', onChromeBlock as EventListener);
      return () =>
        window.removeEventListener('scrolly-chrome-block', onChromeBlock as EventListener);
    }, []);

    // Deference + snap-settle safety + instant right-rail sync on manual scroll & resize
    useEffect(() => {
      const el = scrollRef.current;
      if (!el) return;
      let frame = 0;
      let settleSnapTimer: ReturnType<typeof setTimeout> | null = null;

      const snapManualSettle = () => {
        if (settleSnapTimer) {
          clearTimeout(settleSnapTimer);
          settleSnapTimer = null;
        }
        const pendingTarget = programmaticTargetRef.current;
        if (pendingTarget && Date.now() < pendingTarget.until) {
          return;
        }
        const count = slidesRef.current.length;
        if (count === 0) return;
        const nearest = findNearestSlideIndex(el);
        const targetTop = getSlideScrollTop(el, nearest);
        if (Math.abs(el.scrollTop - targetTop) > 2) {
          el.scrollTo({ top: targetTop, behavior: 'auto' });
        }
        if (nearest !== activeIndexRef.current) {
          activeIndexRef.current = nearest;
          setActiveIndex(nearest);
          scheduleSlideSettle(nearest);
        }
      };

      const update = () => {
        frame = 0;
        const height = el.clientHeight || 1;
        const offset = el.scrollTop % height;
        const traveling = offset > 8 && height - offset > 8;
        setHudTraveling((prev) => (prev === traveling ? prev : traveling));

        const pendingTarget = programmaticTargetRef.current;
        if (pendingTarget && Date.now() < pendingTarget.until) {
          const expectedTop = getSlideScrollTop(el, pendingTarget.index);
          if (Math.abs(el.scrollTop - expectedTop) <= 2) {
            programmaticTargetRef.current = null;
          }
          return;
        }

        const count = slidesRef.current.length;
        if (count > 0) {
          const nearest = findNearestSlideIndex(el);
          if (nearest !== activeIndexRef.current) {
            activeIndexRef.current = nearest;
            setActiveIndex((prev) => (prev === nearest ? prev : nearest));
            scheduleSlideSettle(nearest);
          }
        }
      };

      const onScroll = () => {
        if (!frame) {
          frame = window.requestAnimationFrame(update);
        }
        const pendingTarget = programmaticTargetRef.current;
        if (pendingTarget && Date.now() < pendingTarget.until) {
          return;
        }
        if (settleSnapTimer) clearTimeout(settleSnapTimer);
        settleSnapTimer = setTimeout(snapManualSettle, 240);
      };

      const onResize = () => {
        const pendingTarget = programmaticTargetRef.current;
        const alignIdx =
          pendingTarget && Date.now() < pendingTarget.until
            ? pendingTarget.index
            : activeIndexRef.current;
        const exactTop = getSlideScrollTop(el, alignIdx);
        if (Math.abs(el.scrollTop - exactTop) > 1) {
          el.scrollTo({ top: exactTop, behavior: 'auto' });
        }
      };

      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
      ro?.observe(el);
      el.addEventListener('scroll', onScroll, { passive: true });
      el.addEventListener('scrollend', snapManualSettle, { passive: true });
      return () => {
        el.removeEventListener('scroll', onScroll);
        el.removeEventListener('scrollend', snapManualSettle);
        ro?.disconnect();
        if (frame) window.cancelAnimationFrame(frame);
        if (settleSnapTimer) clearTimeout(settleSnapTimer);
        clearProgrammaticScrollSync();
      };
    }, [
      scheduleSlideSettle,
      findNearestSlideIndex,
      getSlideScrollTop,
      clearProgrammaticScrollSync,
    ]);

    // Ambient accent + active fact/slide notification for desktop stage & side panel
    useEffect(() => {
      const slide = slides[activeIndex] ?? null;
      onActiveFactChangeRef.current?.(slide?.type === 'fact' ? slide.fact : null);
      onActiveSlideChangeRef.current?.(slide);
      let accent = '#818CF8';
      if (slide?.type === 'fact') accent = slide.fact.accentColor || accent;
      else if (slide?.type === 'vocabulary') accent = '#818CF8';
      else if (slide?.type === 'quizCta') accent = '#F59E0B';
      else if (slide?.type === 'ad') accent = '#0EA5E9';
      window.dispatchEvent(new CustomEvent('scrolly-ambient-accent', { detail: { accent } }));
    }, [activeIndex, slides]);

    const handleNextSlide = useCallback(() => {
      scrollToSlide(activeIndexRef.current + 1);
    }, [scrollToSlide]);

    const handleSkipQuizCta = useCallback(() => {
      onButtonPop();
      scrollToSlide(activeIndexRef.current + 1);
    }, [onButtonPop, scrollToSlide]);

    const handleMythSrsAnswer = useCallback((result: MythFactAnswerResult) => {
      void recordSrsReviewAndSync('fact', result.factId, result.correct ? 'good' : 'hard');
    }, []);

    const handleTimelineSrsComplete = useCallback((result: TimelineCompleteResult) => {
      void recordSrsReviewAndSync(
        'fact',
        result.factId,
        result.isPerfect ? 'easy' : result.correctCount >= 2 ? 'good' : 'hard'
      );
    }, []);

    return (
      <div
        data-theme={darkMode ? 'dark' : 'light'}
        className="relative mx-auto h-full w-full overflow-hidden bg-cik-bg text-cik-text"
      >
        {isCategoryDrawerOpen && !chromeBlocked ? (
          <div
            aria-hidden="true"
            className="fixed inset-0 z-30 lg:hidden"
            onClick={() => setIsCategoryDrawerOpen(false)}
            onWheel={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onTouchMove={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
          />
        ) : null}

        {/* Top HUD (mobile & tablet — desktop uses ExploreTopHeader outside the card). */}
        <header
          data-testid="feed-hud"
          dir={uiDir}
          data-chrome-blocked={chromeBlocked ? 'true' : 'false'}
          inert={chromeBlocked ? true : undefined}
          aria-hidden={chromeBlocked || undefined}
          className={`pointer-events-none absolute left-3 right-3 top-0 z-40 flex items-center justify-between gap-1.5 pt-[max(env(safe-area-inset-top),12px)] sm:gap-2 lg:hidden ${
            chromeBlocked
              ? 'pointer-events-none opacity-0'
              : hudTraveling
                ? '-translate-y-1 opacity-[0.92]'
                : 'opacity-100'
          }`}
        >
          <div
            ref={categoryMenuRef}
            className={`relative min-w-0 max-w-fit flex-1 ${
              chromeBlocked ? 'pointer-events-none' : 'pointer-events-auto'
            }`}
          >
            <motion.button
              ref={categoryBtnRef}
              type="button"
              whileTap={chromeBlocked ? undefined : { scale: 0.96 }}
              onClick={() => {
                onButtonPop();
                setIsCategoryDrawerOpen((prev) => !prev);
              }}
              aria-haspopup="menu"
              aria-expanded={isCategoryDrawerOpen}
              data-testid="choose-category-btn"
              className={`scrolly-tactile inline-flex h-9 w-full min-w-0 max-w-[138px] items-center gap-1.5 overflow-hidden rounded-pill border border-cik-line bg-cik-surface/95 px-2.5 py-1.5 text-xs font-semibold leading-none text-cik-text shadow-e1 backdrop-blur-md sm:max-w-[200px] sm:px-3 ${
                chromeBlocked ? 'pointer-events-none' : 'pointer-events-auto'
              }`}
            >
              <CategoryIcon id={activeCategory} size={14} className="h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 truncate">{categoryTriggerLabel}</span>
              <ChevronDown
                size={14}
                strokeWidth={2.2}
                aria-hidden="true"
                className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 motion-reduce:transition-none ${
                  isCategoryDrawerOpen ? 'rotate-180' : ''
                }`}
              />
            </motion.button>

            {isCategoryDrawerOpen ? (
              <div
                role="menu"
                aria-label={chrome.chooseTopic}
                data-testid="category-drawer"
                data-presentation="dropdown"
                data-scroll-contain="true"
                onWheel={(e) => e.stopPropagation()}
                onTouchMove={(e) => e.stopPropagation()}
                className="scrollbar-thin overscroll-contain pointer-events-auto absolute left-0 top-full z-50 mt-2 max-h-[68dvh] w-[min(21rem,calc(100vw-24px))] overflow-y-auto rounded-2xl border border-cik-line bg-cik-bg-elevated/95 p-2 shadow-e3 backdrop-blur-md outline-none ring-0 focus:outline-none focus:ring-0"
              >
                <div
                  role="tablist"
                  aria-label={chrome.categoryGroups}
                  className="mb-2 grid grid-cols-2 gap-1 border-b border-cik-line pb-2"
                >
                  {SUPER_GROUPS.map((group) => {
                    const groupSelected = drawerSuperGroup === group.id;
                    return (
                      <button
                        key={`drawer-group-${group.id}`}
                        type="button"
                        role="tab"
                        aria-selected={groupSelected}
                        data-testid={`drawer-super-group-${group.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          onButtonPop();
                          setDrawerSuperGroup(group.id);
                        }}
                        className={`inline-flex min-w-0 items-center justify-center gap-1 rounded-pill border px-2 py-1.5 text-[11px] font-bold transition ${
                          groupSelected
                            ? 'border-cik-cta bg-cik-cta text-cik-on-cta'
                            : 'border-cik-line bg-cik-surface text-cik-text hover:bg-cik-surface-2'
                        }`}
                      >
                        <span aria-hidden="true" className="shrink-0">
                          {group.emoji}
                        </span>
                        <span className="truncate">
                          {group.label[effectiveUiLang] ?? group.label[lang]}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="flex flex-col gap-0.5">
                  {getCategoriesBySuperGroup(drawerSuperGroup).map((cat) => {
                    const isActive = activeCategory === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={isActive}
                        data-testid={`category-option-${cat.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          onButtonPop();
                          if (cat.id === 'all') {
                            setActiveSuperGroup('all');
                          } else {
                            const owner = SUPER_GROUPS.find(
                              (g) => g.id !== 'all' && g.categories.includes(cat.id)
                            );
                            if (owner) setActiveSuperGroup(owner.id);
                          }
                          onSelectCategory(cat.id);
                          setIsCategoryDrawerOpen(false);
                          scrollToSlide(0);
                          setShowCategorySkeleton(true);
                        }}
                        className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm font-medium transition-colors ${
                          isActive
                            ? 'bg-cik-cta/10 font-semibold text-cik-cta'
                            : 'text-cik-text hover:bg-cik-surface-2'
                        }`}
                      >
                        <CategoryIcon id={cat.id} size={18} />
                        <span className="min-w-0 flex-1 truncate">
                          {cat.label[effectiveUiLang] ?? cat.label[lang]}
                        </span>
                        {isActive ? (
                          <Check
                            size={16}
                            strokeWidth={2.5}
                            aria-hidden="true"
                            className="shrink-0"
                          />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>

          <div
            className={`ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5 ${
              chromeBlocked ? 'pointer-events-none' : 'pointer-events-auto'
            }`}
          >
            <Link
              href={effectiveUiLang === 'en' ? '/en?tab=quiz&mode=daily' : '/?tab=quiz&mode=daily'}
              prefetch
              data-testid="hud-daily-link"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                if (
                  onOpenDailyTriple &&
                  !e.metaKey &&
                  !e.ctrlKey &&
                  !e.shiftKey &&
                  !e.altKey &&
                  e.button === 0
                ) {
                  e.preventDefault();
                  onOpenDailyTriple();
                }
              }}
              aria-label={chrome.dailyTriple}
              title={chrome.dailyTriple}
              className="scrolly-tactile inline-flex h-9 shrink-0 items-center gap-1 rounded-pill border border-cik-line bg-cik-butter px-2 text-xs font-extrabold text-cik-butter-text shadow-e1 hover:opacity-90 sm:px-2.5"
            >
              <CalendarCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{effectiveUiLang === 'tr' ? "3'lü" : '3x'}</span>
            </Link>
            <Link
              href={effectiveUiLang === 'en' ? '/studio?lang=en' : '/studio'}
              data-testid="hud-create-studio-link"
              aria-label={chrome.creatorStudio}
              title={chrome.creatorStudio}
              className="scrolly-tactile hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cik-line bg-cik-surface/95 text-cik-cta shadow-e1 backdrop-blur-md hover:bg-cik-surface-2 md:inline-flex lg:hidden"
            >
              <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
            </Link>
            <button
              type="button"
              data-testid="mobile-theme-toggle-btn"
              aria-label={darkMode ? chrome.switchToLight : chrome.switchToDark}
              title={darkMode ? chrome.switchToLight : chrome.switchToDark}
              disabled={chromeBlocked}
              onClick={() => {
                if (chromeBlocked) return;
                onButtonPop();
                onToggleDarkMode();
              }}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cik-line bg-cik-surface/95 text-cik-text shadow-e1 backdrop-blur-md transition-colors hover:bg-cik-surface-2"
            >
              {darkMode ? (
                <Sun className="h-4 w-4 text-cik-butter-text" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4 text-cik-cta" aria-hidden="true" />
              )}
            </button>
            <LanguageMenu
              uiLang={effectiveUiLang}
              targetLang={targetLang}
              blocked={chromeBlocked}
              onOpenLanguageModal={onOpenLanguageModal}
            />
            <NotificationsBell lang={lang} uiLang={effectiveUiLang} />
          </div>
        </header>

        {activeCategory === 'vocabulary' && !chromeBlocked ? (
          <nav
            data-testid="vocab-level-filter-bar"
            aria-label={
              effectiveUiLang === 'tr' ? 'Kelime seviye filtresi' : 'Vocabulary level filter'
            }
            className="no-scrollbar mask-fade-x pointer-events-auto absolute left-3 right-3 top-[calc(max(env(safe-area-inset-top),12px)+46px)] z-20 flex items-center gap-1.5 overflow-x-auto pb-1 sm:justify-center lg:hidden"
          >
            {VOCAB_LEVEL_OPTIONS.map((opt) => {
              const active = vocabLevelFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  data-testid={`vocab-level-${opt.id}`}
                  onClick={() => {
                    onButtonPop();
                    setVocabLevelFilter(opt.id);
                    activeIndexRef.current = 0;
                    setActiveIndex(0);
                    const container = scrollRef.current;
                    if (container) container.scrollTo({ top: 0, behavior: 'auto' });
                  }}
                  className={`scrolly-tactile shrink-0 rounded-xl border px-3 py-1 text-xs font-extrabold shadow-e1 backdrop-blur-md transition ${
                    active
                      ? 'border-cik-cta bg-cik-cta text-cik-on-cta'
                      : 'border-cik-line bg-cik-surface/95 text-cik-text hover:bg-cik-surface-2'
                  }`}
                >
                  {opt.id === 'all' ? chrome.allLevels : opt.labelEn}
                </button>
              );
            })}
          </nav>
        ) : null}

        {showCategorySkeleton ? (
          <div
            className="pointer-events-none absolute inset-0 z-content flex items-center justify-center bg-cik-bg px-4"
            aria-hidden="true"
          >
            <div className="flex w-full max-w-md flex-col gap-3">
              <Skeleton className="aspect-[4/5] w-full rounded-sticker" />
              <Skeleton className="h-6 w-2/3" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-11 w-full rounded-pill" />
            </div>
          </div>
        ) : null}

        {/* Vertical Full-Bleed TikTok Snap Scroll Container (Windowed DOM Virtualization: activeIndex - 2 .. activeIndex + 2) */}
        <div
          ref={scrollRef}
          data-testid="tiktok-feed-container"
          data-active-index={activeIndex}
          className={`tiktok-feed-scroll no-scrollbar relative flex h-full w-full flex-col snap-y snap-mandatory ${
            overlayLocked ? 'overflow-y-hidden touch-none' : 'overflow-y-scroll'
          }`}
        >
          {slides.length === 0 ? (
            activeCategory === 'vocabulary' ? (
              <div
                data-testid="vocab-feed-empty-state"
                className="flex h-full w-full flex-col items-center justify-center px-6 text-center"
              >
                {vocabLoading ? (
                  <div className="w-full max-w-xs space-y-4 rounded-cik-lg border border-cik-line bg-cik-surface/95 p-6 shadow-e2 backdrop-blur-md">
                    <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full border border-cik-line bg-cik-cta/10 text-cik-cta shadow-e1">
                      <RefreshCw className="h-5 w-5 animate-spin" aria-hidden="true" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-extrabold text-cik-text">
                        {effectiveUiLang === 'tr'
                          ? `${getFriendlyTargetLanguageLabel(normalizedTargetLang, 'tr')} kartların hazırlanıyor...`
                          : `Preparing ${getFriendlyTargetLanguageLabel(normalizedTargetLang, effectiveUiLang)} cards...`}
                      </p>
                      <p className="text-xs font-medium text-cik-text-2">
                        {effectiveUiLang === 'tr'
                          ? 'Kelimeler birkaç saniye içinde otomatik yüklenecek.'
                          : 'Cards will load automatically in a few seconds.'}
                      </p>
                    </div>
                    <div className="space-y-2 pt-1" aria-hidden="true">
                      <Skeleton className="mx-auto h-7 w-3/4 rounded-pill" />
                      <Skeleton className="h-4 w-full" />
                      <Skeleton className="mx-auto h-4 w-5/6" />
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-3">
                    <div className="inline-flex h-12 w-12 items-center justify-center rounded-full border border-cik-line bg-cik-surface text-cik-cta shadow-e1">
                      <RefreshCw className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <p className="max-w-xs text-sm font-bold text-cik-text">
                      {effectiveUiLang === 'tr'
                        ? `${getFriendlyTargetLanguageLabel(normalizedTargetLang, 'tr')} için kelime kartları henüz hazır değil.`
                        : `${getFriendlyTargetLanguageLabel(normalizedTargetLang, effectiveUiLang)} vocabulary cards are not ready yet.`}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {onRetryVocab ? (
                        <button
                          type="button"
                          onClick={onRetryVocab}
                          className="cik-footnote inline-flex min-h-11 items-center gap-1.5 rounded-pill bg-cik-cta px-4 font-bold text-cik-on-cta shadow-e1"
                        >
                          <RefreshCw className="h-4 w-4" aria-hidden="true" />
                          <span>{effectiveUiLang === 'tr' ? 'Tekrar Dene' : 'Try Again'}</span>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => {
                          if (onOpenLanguageModal) {
                            onOpenLanguageModal();
                          } else if (typeof window !== 'undefined') {
                            window.dispatchEvent(new CustomEvent('scrolly-open-language-picker'));
                          }
                        }}
                        className="cik-footnote inline-flex min-h-11 items-center gap-1.5 rounded-pill border border-cik-line bg-cik-surface px-4 font-bold text-cik-text shadow-e1 hover:bg-cik-surface-2"
                      >
                        <Globe className="h-4 w-4 text-cik-cta" aria-hidden="true" />
                        <span>
                          {effectiveUiLang === 'tr' ? 'Dil Ayarlarını Aç' : 'Language Settings'}
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-6 text-center">
                <p className="text-sm font-bold text-cik-text">
                  {lang === 'tr'
                    ? 'Bu kategoride henüz gösterilecek kart bulunamadı.'
                    : 'No cards found in this category yet.'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setActiveSuperGroup('all');
                    onSelectCategory('all');
                  }}
                  className="cik-footnote min-h-11 rounded-pill bg-cik-cta px-4 text-cik-on-cta"
                >
                  {lang === 'tr' ? 'Tüm Kategorileri Aç' : 'Show All Categories'}
                </button>
              </div>
            )
          ) : (
            slides.map((slide, slideIdx) => {
              const isWithinWindow = Math.abs(slideIdx - activeIndex) <= 2;
              const isSlideActive = slideIdx === activeIndex;
              const shouldHidePendingSync = suppressUrlSync && slideIdx === 0;
              const effectiveSlideActive = isSlideActive && isExploreVisible && !suppressUrlSync;
              const slideKey = slide.isSrsReview ? `srs-${slide.key}-${slideIdx}` : slide.key;

              return (
                <div
                  key={slideKey}
                  data-slide-index={slideIdx}
                  role="article"
                  aria-roledescription={lang === 'tr' ? 'kart' : 'card'}
                  aria-posinset={slideIdx + 1}
                  aria-setsize={slides.length}
                  style={{ height: '100%', minHeight: '100%' }}
                  className={`reels-slide relative h-full min-h-full w-full shrink-0 snap-start snap-always ${
                    shouldHidePendingSync ? 'pointer-events-none opacity-0' : ''
                  }`}
                  aria-hidden={!isWithinWindow ? true : undefined}
                >
                  {!isWithinWindow ? null : slide.type === 'fact' ? (
                    slide.fact.cardType === 'myth_fact' || slide.fact.cardType === 'myth_buster' ? (
                      <div className="relative h-full w-full">
                        {slide.isSrsReview ? (
                          <span
                            data-testid="srs-review-badge"
                            className="pointer-events-none absolute left-3 top-[calc(max(env(safe-area-inset-top),12px)+84px)] z-hud inline-flex items-center gap-1 rounded-pill border border-cik-butter-text/20 bg-cik-butter px-2.5 py-0.5 text-[11px] font-extrabold text-cik-butter-text shadow-e1 lg:left-4 lg:top-4"
                          >
                            {slide.srsBadgeLabel || 'Tekrar Zamanı'}
                          </span>
                        ) : null}
                        <MythFactSlide
                          fact={slide.fact}
                          lang={effectiveUiLang}
                          isActive={effectiveSlideActive}
                          isFavorite={favoriteIdSet.has(slide.fact.id)}
                          cookieBannerVisible={cookieBannerVisible}
                          onEarnXp={onEarnXp}
                          onNextSlide={handleNextSlide}
                          onToggleFavorite={onToggleFavorite}
                          onOpenShare={onOpenStoryShare}
                          onButtonPop={onButtonPop}
                          onSuccessSound={onSuccessSound}
                          onWrongSound={onWrongSound}
                          onAnswer={slide.isSrsReview ? handleMythSrsAnswer : undefined}
                        />
                      </div>
                    ) : slide.fact.cardType === 'timeline' ? (
                      <div className="relative h-full w-full">
                        {slide.isSrsReview ? (
                          <span
                            data-testid="srs-review-badge"
                            className="pointer-events-none absolute left-3 top-[calc(max(env(safe-area-inset-top),12px)+84px)] z-hud inline-flex items-center gap-1 rounded-pill border border-cik-butter-text/20 bg-cik-butter px-2.5 py-0.5 text-[11px] font-extrabold text-cik-butter-text shadow-e1 lg:left-4 lg:top-4"
                          >
                            {slide.srsBadgeLabel || 'Tekrar Zamanı'}
                          </span>
                        ) : null}
                        <TimelineSlide
                          fact={slide.fact}
                          lang={effectiveUiLang}
                          isActive={effectiveSlideActive}
                          cookieBannerVisible={cookieBannerVisible}
                          onEarnXp={onEarnXp}
                          onNextSlide={handleNextSlide}
                          onButtonPop={onButtonPop}
                          onSuccessSound={onSuccessSound}
                          onWrongSound={onWrongSound}
                          onComplete={slide.isSrsReview ? handleTimelineSrsComplete : undefined}
                        />
                      </div>
                    ) : (
                      <TikTokFactSlide
                        fact={slide.fact}
                        allFacts={allFacts ?? deckFacts}
                        seenIds={effectiveSlideActive ? seenIds : EMPTY_SEEN_IDS}
                        lang={lang}
                        uiLang={effectiveUiLang}
                        nativeLang={nativeLang}
                        uiStrings={uiStrings}
                        translatedContent={
                          factTranslations?.[`${slide.fact.id}::${effectiveUiLang}`] ??
                          slide.fact.translations?.[effectiveUiLang] ??
                          null
                        }
                        isTranslating={Boolean(
                          translatingFactKeys?.[`${slide.fact.id}::${effectiveUiLang}`]
                        )}
                        vocabPool={effectiveClilVocabPool}
                        isSrsReview={Boolean(slide.isSrsReview)}
                        srsBadgeLabel={slide.srsBadgeLabel}
                        darkMode={darkMode}
                        isFavorite={favoriteIdSet.has(slide.fact.id)}
                        isFirstCard={slide.factIndex === 0}
                        hasSwipedPastFirst={hasSwipedPastFirst || isReturningUser}
                        isActive={effectiveSlideActive}
                        isGuessLocked={Boolean(lockedFactIds?.[slide.fact.id])}
                        cookieBannerVisible={cookieBannerVisible}
                        onCardExpand={onCardExpand}
                        onFlip={onFlipCard}
                        onOpenDetail={onOpenDetail}
                        onDoubleTapLike={onDoubleTapLike}
                        onDwellRead={onDwellRead}
                        onNextSlide={handleNextSlide}
                        onOpenDuel={onOpenDuelFromCard}
                        onOpenStoryShare={onOpenStoryShare}
                        onGuessReward={onGuessReward}
                        onGuessLocked={onGuessLocked}
                        onToggleFavorite={onToggleFavorite}
                        onButtonPop={onButtonPop}
                        onEarnXp={onEarnXp}
                        onSuccessSound={onSuccessSound}
                        onWrongSound={onWrongSound}
                        onSelectRelatedFact={onSelectRelatedFact}
                        onSeriesCompleted={onSeriesCompleted}
                      />
                    )
                  ) : slide.type === 'vocabulary' ? (
                    <div className="relative h-full w-full">
                      {slide.isSrsReview ? (
                        <span
                          data-testid="srs-review-badge"
                          className="pointer-events-none absolute right-3 top-[calc(max(env(safe-area-inset-top),12px)+88px)] z-hud inline-flex items-center gap-1 rounded-pill border border-cik-butter-text/20 bg-cik-butter px-2.5 py-0.5 text-[11px] font-extrabold text-cik-butter-text shadow-e1 lg:right-4 lg:top-4"
                        >
                          {slide.srsBadgeLabel || 'Tekrar Zamanı'}
                        </span>
                      ) : null}
                      <VocabularySlide
                        card={slide.card}
                        vocabPool={filteredVocabPool.length > 0 ? filteredVocabPool : vocabPool}
                        lang={lang}
                        uiLang={effectiveUiLang}
                        nativeLang={nativeLang}
                        targetLang={targetLang}
                        onChangePair={onChangeLanguagePair}
                        darkMode={darkMode}
                        isActive={effectiveSlideActive}
                        priority={slideIdx === 0}
                        cookieBannerVisible={cookieBannerVisible}
                        onButtonPop={onButtonPop}
                        onEarnXp={onEarnXp}
                        onNextSlide={handleNextSlide}
                        onOpenShare={onOpenShareVocab}
                        onSuccessSound={onSuccessSound}
                        onWrongSound={onWrongSound}
                      />
                    </div>
                  ) : slide.type === 'quizCta' ? (
                    <QuizCtaSlide
                      lang={lang}
                      recentReadCount={cardsSinceLastQuiz}
                      cookieBannerVisible={cookieBannerVisible}
                      onOpenQuizHub={onOpenQuizHub}
                      onSkipNext={handleSkipQuizCta}
                    />
                  ) : (
                    <div
                      data-testid="feed-ad-slide"
                      onClick={(e) => e.stopPropagation()}
                      className="reels-slide relative flex h-full w-full shrink-0 flex-col items-center justify-center bg-cik-bg px-5 py-16 text-cik-text"
                    >
                      <div className="w-full max-w-xl space-y-4">
                        <AdSlot variant="in-feed" lang={lang} />
                        <button
                          type="button"
                          onClick={() => {
                            onButtonPop();
                            scrollToSlide(slideIdx + 1);
                          }}
                          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-pill border border-cik-line bg-cik-surface px-4 py-2 text-xs font-extrabold text-cik-text shadow-e1 hover:bg-cik-surface-2"
                        >
                          <span>{lang === 'tr' ? 'Akışa Devam Et' : 'Continue Scrolling'}</span>
                          <ChevronDown className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  })
);

TikTokFeed.displayName = 'TikTokFeed';

export default TikTokFeed;

function LanguageMenu({
  uiLang,
  targetLang,
  blocked,
  onOpenLanguageModal,
}: {
  uiLang: EnabledLanguageCode;
  targetLang?: EnabledLanguageCode;
  blocked: boolean;
  onOpenLanguageModal?: () => void;
}) {
  return (
    <LanguageSwitchButton
      variant="mobile"
      uiLang={uiLang}
      targetLang={targetLang}
      disabled={blocked}
      onClick={() => {
        if (blocked) return;
        if (onOpenLanguageModal) {
          onOpenLanguageModal();
        } else if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('scrolly-open-language-picker'));
        }
      }}
    />
  );
}
