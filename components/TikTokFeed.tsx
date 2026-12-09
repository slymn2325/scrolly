'use client';

import React, { forwardRef, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import MythFactSlide from '@/components/MythFactSlide';
import NotificationsBell from '@/components/NotificationsBell';
import QuizCtaSlide from '@/components/QuizCtaSlide';
import TikTokFactSlide from '@/components/TikTokFactSlide';
import TimelineSlide from '@/components/TimelineSlide';
import VocabularySlide from '@/components/VocabularySlide';
import { useHomeNavigationActions } from '@/contexts/HomeNavigationContext';
import { useLocaleActions, useLocaleState } from '@/contexts/LocaleProvider';
import { useOverlayActions, useOverlayState } from '@/contexts/OverlayCoordinatorProvider';
import { useUserProgressActions, useUserProgressState } from '@/contexts/UserProgressProvider';
import { useFeedScrollController } from '@/hooks/useFeedScrollController';
import {
  getCategoriesBySuperGroup,
  getCategoryMeta,
  SUPER_GROUPS,
  type CategoryFilter,
  type CategorySuperGroupId,
} from '@/i18n/translations';
import {
  getLanguageMeta,
  normalizeEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import { getUiChromeCopy } from '@/lib/uiChromeCopy';
import type { SrsCardState } from '@/lib/srs';
import type { FactCard } from '@/types/fact';
import type { VocabularyCard } from '@/types/vocabulary';
import { getVocabularyFacts } from '@/data/vocabularyFacts';
import {
  interleaveSrsCards,
  recordSrsReviewAndSync,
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

const VOCAB_LEVEL_OPTIONS: ReadonlyArray<{ id: VocabLevelFilter; labelTr: string; labelEn: string }> = [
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
  vocabularyCards?: VocabularyCard[];
  clilVocabPool?: VocabularyCard[];
  vocabLoading?: boolean;
  activeCategory: CategoryFilter;
  activeSuperGroup?: CategorySuperGroupId;
  vocabLevelFilter?: VocabLevelFilter;
  isExploreVisible?: boolean;
  isOverlayOpen?: boolean;
  suppressUrlSync?: boolean;
  initialSlideIndex?: number;
  cookieBannerVisible?: boolean;
  onSlideIndexChange?: (slideIndex: number) => void;
  onActiveSlideChange?: (slide: FeedSlideItem | null) => void;
}

const TikTokFeed = forwardRef<TikTokFeedHandle, TikTokFeedProps>(function TikTokFeed(
  {
    deckFacts,
    allFacts,
    vocabularyCards,
    clilVocabPool,
    vocabLoading = false,
    activeCategory,
    activeSuperGroup: controlledSuperGroup,
    vocabLevelFilter: controlledVocabLevelFilter,
    isExploreVisible = true,
    isOverlayOpen = false,
    suppressUrlSync = false,
    initialSlideIndex = 0,
    cookieBannerVisible = false,
    onSlideIndexChange,
    onActiveSlideChange,
  },
  ref
) {
  const { lang, uiLang, nativeLang, targetLang, cefrLevel } = useLocaleState();
  const { changeLanguagePair: onChangeLanguagePair } = useLocaleActions();
  const { isDark: darkMode, memory, mergedSavedFactIds: favoriteIds } = useUserProgressState();
  const {
    toggleDarkMode: onToggleDarkMode,
    markFactSeen: onMarkFactSeen,
    toggleFavorite: onToggleFavorite,
    earnXp: onEarnXp,
    playButtonPop: onButtonPop,
    playSuccessSound: onSuccessSound,
    playWrongSound: onWrongSound,
  } = useUserProgressActions();
  const { chromeBlocked } = useOverlayState();
  const { dismissAllCardOverlays: onBeforeSlideNavigate } = useOverlayActions();
  const {
    selectCategory: onSelectCategory,
    changeSuperGroup: onChangeSuperGroup,
    changeVocabLevel: onChangeVocabLevel,
    openLanguageModal: onOpenLanguageModal,
    openStoryShare: onOpenStoryShare,
    openShareVocab: onOpenShareVocab,
    openQuizHub: onOpenQuizHub,
    openDailyTriple: onOpenDailyTriple,
    retryVocab: onRetryVocab,
  } = useHomeNavigationActions();
  const cardsSinceLastQuiz = memory.cardsSinceLastQuiz;

  const [internalVocabLevelFilter, setInternalVocabLevelFilter] = useState<VocabLevelFilter>('all');
  const [internalActiveSuperGroup, setInternalActiveSuperGroup] = useState<CategorySuperGroupId>('all');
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
  const overlayLocked = Boolean(isOverlayOpen || isCategoryDrawerOpen || chromeBlocked);
  const effectiveUiLang: EnabledLanguageCode = normalizeEnabledLanguage(uiLang) ?? lang;
  const chrome = getUiChromeCopy(effectiveUiLang);
  const uiDir = getLanguageMeta(effectiveUiLang)?.dir ?? 'ltr';
  const activeCategoryMeta = getCategoryMeta(activeCategory);
  const activeGroupMeta = SUPER_GROUPS.find((g) => g.id === activeSuperGroup);
  const categoryTriggerLabel =
    activeCategory === 'all'
      ? activeSuperGroup !== 'all' && activeGroupMeta
        ? activeGroupMeta.label[effectiveUiLang] ?? activeGroupMeta.label[lang]
        : chrome.categoryAll
      : activeCategoryMeta.label[effectiveUiLang] ?? activeCategoryMeta.label[lang];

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
    void syncDueSrsItemsFromApi().then((items) => {
      if (!cancelled) setDueSrsItems(items);
    });
    return () => {
      cancelled = true;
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
    vocabPool,
    dueSrsItems,
    effectiveUiLang,
  ]);

  const { scrollRef, activeIndex, hudTraveling, scrollToSlide, resetToTopImmediate } =
    useFeedScrollController({
      ref,
      slides,
      activeCategory,
      vocabLevelFilter,
      initialSlideIndex,
      isExploreVisible,
      overlayLocked,
      suppressUrlSync,
      onBeforeSlideNavigate,
      onSlideIndexChange,
      onActiveSlideChange,
      onMarkFactSeen,
    });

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
                      <span aria-hidden="true" className="shrink-0">{group.emoji}</span>
                      <span className="truncate">{group.label[effectiveUiLang] ?? group.label[lang]}</span>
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
                        <Check size={16} strokeWidth={2.5} aria-hidden="true" className="shrink-0" />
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
            href="/studio"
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
          aria-label={effectiveUiLang === 'tr' ? 'Kelime seviye filtresi' : 'Vocabulary level filter'}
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
                  resetToTopImmediate();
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
                      <span>{effectiveUiLang === 'tr' ? 'Dil Ayarlarını Aç' : 'Language Settings'}</span>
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
                      isFavorite={favoriteIds.includes(slide.fact.id)}
                      cookieBannerVisible={cookieBannerVisible}
                      onEarnXp={onEarnXp}
                      onNextSlide={() => scrollToSlide(slideIdx + 1)}
                      onToggleFavorite={onToggleFavorite}
                      onOpenShare={onOpenStoryShare}
                      onButtonPop={onButtonPop}
                      onSuccessSound={onSuccessSound}
                      onWrongSound={onWrongSound}
                      onAnswer={(result) => {
                        if (slide.isSrsReview) {
                          void recordSrsReviewAndSync(
                            'fact',
                            slide.fact.id,
                            result.correct ? 'good' : 'hard'
                          );
                        }
                      }}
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
                      onNextSlide={() => scrollToSlide(slideIdx + 1)}
                      onButtonPop={onButtonPop}
                      onSuccessSound={onSuccessSound}
                      onWrongSound={onWrongSound}
                      onComplete={(result) => {
                        if (slide.isSrsReview) {
                          void recordSrsReviewAndSync(
                            'fact',
                            slide.fact.id,
                            result.isPerfect ? 'easy' : result.correctCount >= 2 ? 'good' : 'hard'
                          );
                        }
                      }}
                    />
                  </div>
                ) : (
                  <TikTokFactSlide
                    fact={slide.fact}
                    allFacts={allFacts ?? deckFacts}
                    vocabPool={effectiveClilVocabPool}
                    isSrsReview={Boolean(slide.isSrsReview)}
                    srsBadgeLabel={slide.srsBadgeLabel}
                    isFirstCard={slide.factIndex === 0}
                    isActive={effectiveSlideActive}
                    cookieBannerVisible={cookieBannerVisible}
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
                    onNextSlide={() => scrollToSlide(slideIdx + 1)}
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
                  onSkipNext={() => {
                    onButtonPop();
                    scrollToSlide(slideIdx + 1);
                  }}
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
});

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
  const chrome = getUiChromeCopy(uiLang);

  return (
    <button
      type="button"
      data-testid="mobile-lang-menu-btn"
      aria-label={chrome.langAndLearningAria}
      title={chrome.langAndLearningAria}
      disabled={blocked}
      onClick={() => {
        if (blocked) return;
        if (onOpenLanguageModal) {
          onOpenLanguageModal();
        } else if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('scrolly-open-language-picker'));
        }
      }}
      className="relative inline-flex h-9 shrink-0 items-center gap-0.5 rounded-xl border border-cik-line bg-cik-surface/95 px-1.5 text-[10px] font-extrabold tracking-wide text-cik-text shadow-e1 backdrop-blur-md transition-colors hover:bg-cik-surface-2 sm:gap-1 sm:px-2.5 sm:text-[11px]"
    >
      <Globe size={13} strokeWidth={2} aria-hidden="true" className="text-cik-cta sm:h-3.5 sm:w-3.5" />
      <span>{uiLang.toUpperCase()}</span>
      {targetLang ? (
        <>
          <span aria-hidden="true" className="text-cik-cta">
            →
          </span>
          <span>{targetLang.toUpperCase()}</span>
        </>
      ) : null}
    </button>
  );
}
