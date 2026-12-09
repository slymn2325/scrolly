'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { DockTabId } from '@/components/IosFloatingIslandDock';
import type { CefrLevelFilter } from '@/components/LanguagePickerBar';
import type { FeedSlideItem, TikTokFeedHandle, VocabLevelFilter } from '@/components/TikTokFeed';
import { useLocaleState } from '@/contexts/LocaleProvider';
import { useUserProgressActions } from '@/contexts/UserProgressProvider';
import { getVocabularyFacts } from '@/data/vocabularyFacts';
import type { CategoryFilter, CategoryId, CategorySuperGroupId } from '@/i18n/translations';
import {
  getDailyTriplePuzzleNumber,
  getUtcTodayIso,
  selectDailyTripleFactsFromPool,
  type DailyTripleBundle,
} from '@/lib/dailyTriple';
import { isShortRoomCode, normalizeRoomCode } from '@/lib/duelStore';
import { resolveInitialHomeTab } from '@/lib/homeTab';
import type { EnabledLanguageCode } from '@/lib/languages';
import {
  fetchFactsFromApiWithCache,
  fetchPaginatedFactsFromApi,
  initTelemetrySync,
} from '@/lib/telemetry';
import type { FactCard } from '@/types/fact';
import type { VocabularyCard } from '@/types/vocabulary';
import type { DuelPayload } from '@/utils/duelCodec';
import { interleaveFactsByCategory } from '@/utils/factsData';
import { vibrateTap } from '@/utils/haptics';
import { fisherYatesShuffle } from '@/utils/recommendation';
import { buildSeenLookup, getFactSeenTimestamp, isFactSeen } from '@/utils/seenFacts';
import {
  boostCategoryWeight,
  getTodayDateString,
  loadUserMemory,
  type UserMemoryState,
} from '@/utils/userMemory';
import { parseIsoDate } from '@/utils/viralShare';

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

const FEED_SESSION_STORAGE_KEY = 'scrolly_feed_session_v1';
const FEED_SESSION_SLIDE_INDEX_KEY = 'scrolly_feed_session_index_v1';

export interface StoredFeedSession {
  category: CategoryFilter;
  deckIds: string[];
  slideIndex: number;
}

let lastPersistedSessionCategory: CategoryFilter | null = null;
let lastPersistedSessionDeck: FactCard[] | null = null;
let lastPersistedSessionDeckLength = -1;

export function mergeFactsById(base: FactCard[], incoming: FactCard[]): FactCard[] {
  const seen = new Set<string>();
  const merged: FactCard[] = [];

  for (const item of [...incoming, ...base]) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

export function readFeedSession(): StoredFeedSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const navEntry = performance.getEntriesByType?.('navigation')?.[0] as
      | PerformanceNavigationTiming
      | undefined;
    if (navEntry?.type !== 'back_forward') {
      return null;
    }
    const raw = window.sessionStorage.getItem(FEED_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredFeedSession>;
    if (!Array.isArray(parsed.deckIds) || parsed.deckIds.length === 0) return null;
    const rawSlideIndex = window.sessionStorage.getItem(FEED_SESSION_SLIDE_INDEX_KEY);
    const parsedSlideIndex =
      rawSlideIndex !== null ? Number.parseInt(rawSlideIndex, 10) : Number.NaN;
    const slideIndex =
      Number.isFinite(parsedSlideIndex) && parsedSlideIndex >= 0
        ? Math.floor(parsedSlideIndex)
        : typeof parsed.slideIndex === 'number' && parsed.slideIndex >= 0
          ? Math.floor(parsed.slideIndex)
          : 0;
    return {
      category: (parsed.category as CategoryFilter) ?? 'all',
      deckIds: parsed.deckIds.filter((id): id is string => typeof id === 'string'),
      slideIndex,
    };
  } catch {
    return null;
  }
}

export function persistFeedSession(
  category: CategoryFilter,
  deck: FactCard[],
  slideIndex: number
): void {
  if (typeof window === 'undefined') return;
  try {
    const safeSlideIndex = Math.max(0, Math.floor(slideIndex));
    if (
      category === lastPersistedSessionCategory &&
      deck === lastPersistedSessionDeck &&
      deck.length === lastPersistedSessionDeckLength
    ) {
      window.sessionStorage.setItem(FEED_SESSION_SLIDE_INDEX_KEY, String(safeSlideIndex));
      return;
    }
    const payload: StoredFeedSession = {
      category,
      deckIds: deck.map((item) => item.id),
      slideIndex: safeSlideIndex,
    };
    window.sessionStorage.setItem(FEED_SESSION_STORAGE_KEY, JSON.stringify(payload));
    window.sessionStorage.setItem(FEED_SESSION_SLIDE_INDEX_KEY, String(safeSlideIndex));
    lastPersistedSessionCategory = category;
    lastPersistedSessionDeck = deck;
    lastPersistedSessionDeckLength = deck.length;
  } catch {
    // Ignore storage failures in private mode
  }
}

export function clearFeedSession(): void {
  lastPersistedSessionCategory = null;
  lastPersistedSessionDeck = null;
  lastPersistedSessionDeckLength = -1;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(FEED_SESSION_STORAGE_KEY);
    window.sessionStorage.removeItem(FEED_SESSION_SLIDE_INDEX_KEY);
  } catch {
    // Ignore storage failures
  }
}

function blendPreferredUnseenFacts(
  unseen: FactCard[],
  topCats: Set<CategoryId>,
  shuffle: boolean
): FactCard[] {
  const shuffledUnseen = shuffle ? fisherYatesShuffle(unseen) : [...unseen];
  if (!shuffle || topCats.size === 0) {
    return shuffledUnseen;
  }

  const preferred = shuffledUnseen.filter((fact) => topCats.has(fact.category));
  const rest = shuffledUnseen.filter((fact) => !topCats.has(fact.category));
  if (preferred.length === 0 || rest.length === 0) {
    return shuffledUnseen;
  }

  const blended: FactCard[] = [];
  let p = 0;
  let r = 0;
  const startWithRest =
    (preferred.length + rest.length) % 5 === 0 || fisherYatesShuffle([0, 1, 2])[0] === 0;
  if (startWithRest && r < rest.length) {
    blended.push(rest[r++]);
  }
  while (p < preferred.length || r < rest.length) {
    if (p < preferred.length) blended.push(preferred[p++]);
    if (p < preferred.length) blended.push(preferred[p++]);
    if (r < rest.length) blended.push(rest[r++]);
  }
  return blended;
}

function buildRecycledSeenDeck(
  seen: FactCard[],
  timestampByToken: Map<string, number>,
  shuffle: boolean
): FactCard[] {
  if (seen.length === 0) return [];
  const oldestFirst = [...seen].sort(
    (a, b) => getFactSeenTimestamp(a, timestampByToken) - getFactSeenTimestamp(b, timestampByToken)
  );
  if (!shuffle) return oldestFirst;

  const cohortSize = 10;
  const result: FactCard[] = [];
  for (let i = 0; i < oldestFirst.length; i += cohortSize) {
    result.push(...fisherYatesShuffle(oldestFirst.slice(i, i + cohortSize)));
  }
  return result;
}

export function buildPersonalizedDeck(
  allFacts: FactCard[],
  category: CategoryFilter,
  seenIds: string[],
  categoryWeights: Record<CategoryId, number>,
  shuffle: boolean
): FactCard[] {
  if (category === 'vocabulary') {
    return [];
  }
  const isAllPool = category === 'all';
  const pool = isAllPool
    ? [...allFacts]
    : allFacts.filter((fact) => fact.category === category);

  const { tokenSet, timestampByToken } = buildSeenLookup(seenIds);
  const unseen = pool.filter((f) => !isFactSeen(f, tokenSet));
  const seen = pool.filter((f) => isFactSeen(f, tokenSet));

  const sortedCategories = (Object.keys(categoryWeights) as CategoryId[])
    .filter((cat) => categoryWeights[cat] > 0)
    .sort((a, b) => categoryWeights[b] - categoryWeights[a]);
  const topCats = new Set(sortedCategories.slice(0, 2));

  if (unseen.length > 0) {
    const orderedUnseen = blendPreferredUnseenFacts(
      unseen,
      isAllPool ? topCats : new Set(),
      shuffle
    );
    return isAllPool ? interleaveFactsByCategory(orderedUnseen) : orderedUnseen;
  }

  const recycledSeen = buildRecycledSeenDeck(seen, timestampByToken, shuffle);
  if (recycledSeen.length === 0) return allFacts;
  return isAllPool ? interleaveFactsByCategory(recycledSeen) : recycledSeen;
}

export function normalizeCategoryParam(raw: string | null): CategoryFilter | null {
  if (!raw) return null;
  const clean = raw.trim().toLowerCase();
  if (clean === 'human-body') return 'human_body';
  if (clean === 'tech-ai') return 'tech_ai';
  if (clean === 'art-design') return 'art_design';
  if (clean === 'food-science') return 'food_science';
  if (clean === 'everyday-physics') return 'everyday_physics';
  if (clean === 'weird_records' || clean === 'weird-records') return 'records';
  if (clean === 'istatistik') return 'statistics';
  if (
    clean === 'all' ||
    clean === 'vocabulary' ||
    clean === 'space' ||
    clean === 'nature' ||
    clean === 'human_body' ||
    clean === 'history' ||
    clean === 'science' ||
    clean === 'records' ||
    clean === 'statistics' ||
    clean === 'psychology' ||
    clean === 'tech_ai' ||
    clean === 'economics' ||
    clean === 'art_design' ||
    clean === 'philosophy' ||
    clean === 'food_science' ||
    clean === 'geography' ||
    clean === 'mythology' ||
    clean === 'etymology' ||
    clean === 'everyday_physics'
  ) {
    return clean;
  }
  return null;
}

function hasFactSlugMatch(pool: FactCard[], targetSlug: string | null): boolean {
  if (!targetSlug) return false;
  return pool.some(
    (f) =>
      f.slug === targetSlug ||
      f.tr.slug === targetSlug ||
      f.en.slug === targetSlug ||
      f.id === targetSlug
  );
}

function promoteFactToFront(
  deck: FactCard[],
  pool: FactCard[],
  targetSlug: string | null,
  category: CategoryFilter = 'all'
): FactCard[] {
  if (!targetSlug || category === 'vocabulary') return deck;
  const match = pool.find(
    (f) =>
      (category === 'all' || f.category === category) &&
      (f.slug === targetSlug ||
        f.tr.slug === targetSlug ||
        f.en.slug === targetSlug ||
        f.id === targetSlug)
  );
  if (!match) return deck;
  return [match, ...deck.filter((f) => f.id !== match.id)];
}

export interface UseFeedDeckOptions {
  initialFacts: FactCard[];
  initialVocabulary?: VocabularyCard[];
  initialDailyTriple?: DailyTripleBundle;
  feedRef: React.RefObject<TikTokFeedHandle | null>;
  onInitialRouteParams?: (params: {
    resolvedTab: DockTabId | null;
    incomingLeagueCode: string | null;
    incomingRoomCode: string | null;
  }) => void;
  onHydratedDeepLink?: (payload: {
    roomCode?: string;
    legacyDuel?: DuelPayload;
    dailyQuiz?: { facts: FactCard[]; quizDate: string };
  }) => void;
  onCategorySelected?: () => void;
}

export function useFeedDeck({
  initialFacts,
  initialVocabulary,
  initialDailyTriple,
  feedRef,
  onInitialRouteParams,
  onHydratedDeepLink,
  onCategorySelected,
}: UseFeedDeckOptions) {
  const { nativeLang, targetLang, cefrLevel, hasHydratedLocale } = useLocaleState();
  const {
    setMemory,
    getMemorySnapshot,
    setSeedFactForTelemetry,
    markFirstCardInteraction,
    playButtonPop,
  } = useUserProgressActions();

  const allFactsRef = useRef<FactCard[]>(initialFacts);
  const [allFacts, setAllFacts] = useState<FactCard[]>(initialFacts);
  const [dbVocabulary, setDbVocabulary] = useState<VocabularyCard[]>(
    () => initialVocabulary ?? []
  );
  const [vocabLoading, setVocabLoading] = useState(false);
  const [usingLocalFallback, setUsingLocalFallback] = useState(false);

  const activeCategoryRef = useRef<CategoryFilter>('all');
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>('all');
  const [activeSuperGroup, setActiveSuperGroup] = useState<CategorySuperGroupId>('all');
  const [vocabLevelFilter, setVocabLevelFilter] = useState<VocabLevelFilter>('all');

  const [deckFacts, setDeckFacts] = useState<FactCard[]>(() => initialFacts);
  const deckFactsRef = useRef<FactCard[]>(deckFacts);
  deckFactsRef.current = deckFacts;

  const activeSlideIndexRef = useRef(0);
  const [exploreSlideIndex, setExploreSlideIndex] = useState(0);
  const [maxSwipedCards, setMaxSwipedCards] = useState(0);
  const [suppressInitialFactSync, setSuppressInitialFactSync] = useState(false);

  const [seedFact, setSeedFactState] = useState<FactCard>(initialFacts[0]);
  const [activeFact, setActiveFact] = useState<FactCard | null>(initialFacts[0] ?? null);
  const [activeSlide, setActiveSlide] = useState<FeedSlideItem | null>(null);

  const requestedFactSlugRef = useRef<string | null>(null);
  const restoredFeedSessionRef = useRef<StoredFeedSession | null>(null);
  const lastFetchedVocabKeyRef = useRef<string>('');
  const vocabFetchSeqRef = useRef<number>(0);
  const vocabRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onInitialRouteParamsRef = useRef(onInitialRouteParams);
  onInitialRouteParamsRef.current = onInitialRouteParams;
  const onHydratedDeepLinkRef = useRef(onHydratedDeepLink);
  onHydratedDeepLinkRef.current = onHydratedDeepLink;
  const onCategorySelectedRef = useRef(onCategorySelected);
  onCategorySelectedRef.current = onCategorySelected;

  const setSeedFact = useCallback(
    (fact: FactCard) => {
      setSeedFactState(fact);
      setSeedFactForTelemetry(fact);
    },
    [setSeedFactForTelemetry]
  );

  useEffect(() => {
    setSeedFactForTelemetry(seedFact ?? null);
  }, [seedFact, setSeedFactForTelemetry]);

  // Synchronous client hydration of URL params and restored session before first paint
  useIsomorphicLayoutEffect(() => {
    const loaded = loadUserMemory();
    let requestedCategory: CategoryFilter | null = null;
    let requestedFactSlug: string | null = null;
    let requestedVocabId: string | null = null;
    let duelParam: string | null = null;
    let roomCodeCandidate: string | null = null;
    let leagueCodeCandidate: string | null = null;
    let openQuizParam: string | null = null;
    let resolvedTab: DockTabId | null = null;

    if (typeof window !== 'undefined') {
      const searchParams = new URLSearchParams(window.location.search);
      requestedCategory = normalizeCategoryParam(searchParams.get('category'));
      requestedFactSlug = searchParams.get('fact');
      requestedVocabId = searchParams.get('vocab');
      duelParam = searchParams.get('duel');
      const roomParam = searchParams.get('room');
      const leagueParam = searchParams.get('league')?.trim().toUpperCase() ?? null;
      openQuizParam = searchParams.get('openQuiz');
      const rawTab = searchParams.get('tab')?.toLowerCase() ?? null;
      resolvedTab = resolveInitialHomeTab(searchParams).explicitTab;
      if ((rawTab === 'language' || rawTab === 'dil') && !requestedCategory) {
        requestedCategory = 'vocabulary';
      }

      if (leagueParam && /^[A-Z0-9]{6,8}$/.test(leagueParam)) {
        leagueCodeCandidate = leagueParam;
      }

      if (roomParam && isShortRoomCode(roomParam)) {
        roomCodeCandidate = normalizeRoomCode(roomParam);
      } else if (duelParam && isShortRoomCode(duelParam)) {
        roomCodeCandidate = normalizeRoomCode(duelParam);
      }

      requestedFactSlugRef.current =
        requestedCategory === 'vocabulary' || requestedVocabId ? null : requestedFactSlug;

      onInitialRouteParamsRef.current?.({
        resolvedTab,
        incomingLeagueCode: leagueCodeCandidate,
        incomingRoomCode: roomCodeCandidate,
      });
    }

    const effectiveInitialCategory: CategoryFilter =
      requestedCategory ?? (requestedVocabId ? 'vocabulary' : 'all');

    const restoredSession =
      !duelParam &&
      !roomCodeCandidate &&
      openQuizParam !== 'daily' &&
      !requestedFactSlug &&
      !requestedVocabId &&
      !requestedCategory &&
      !resolvedTab
        ? readFeedSession()
        : null;

    if (effectiveInitialCategory === 'vocabulary') {
      restoredFeedSessionRef.current = null;
      activeCategoryRef.current = 'vocabulary';
      setActiveCategory('vocabulary');
      setDeckFacts([]);
      setActiveFact(null);
      const vocabBase =
        initialVocabulary && initialVocabulary.length > 0
          ? initialVocabulary
          : getVocabularyFacts();
      const targetIdx = requestedVocabId
        ? Math.max(
            0,
            vocabBase.findIndex(
              (c) =>
                c.id === requestedVocabId ||
                c.word.toLowerCase() === requestedVocabId.toLowerCase()
            )
          )
        : 0;
      activeSlideIndexRef.current = targetIdx;
      setExploreSlideIndex(targetIdx);
      setSuppressInitialFactSync(false);
      return;
    }

    if (restoredSession && restoredSession.category !== 'vocabulary') {
      restoredFeedSessionRef.current = restoredSession;
      activeCategoryRef.current = restoredSession.category;
      setActiveCategory(restoredSession.category);
      const byId = new Map(initialFacts.map((fact) => [fact.id, fact]));
      const restoredSubset = restoredSession.deckIds
        .map((id) => byId.get(id))
        .filter((fact): fact is FactCard => Boolean(fact));
      const fallbackTail = buildPersonalizedDeck(
        initialFacts,
        restoredSession.category,
        loaded.seenIds,
        loaded.categoryWeights,
        true
      );
      const seenInRestored = new Set(restoredSubset.map((f) => f.id));
      const initialDeck =
        restoredSubset.length > 0
          ? [...restoredSubset, ...fallbackTail.filter((f) => !seenInRestored.has(f.id))]
          : fallbackTail;
      const clampedIdx = Math.max(
        0,
        Math.min(restoredSession.slideIndex, Math.max(0, initialDeck.length - 1))
      );
      activeSlideIndexRef.current = clampedIdx;
      setExploreSlideIndex(clampedIdx);
      setDeckFacts(initialDeck);
      if (initialDeck[clampedIdx]) {
        setSeedFact(initialDeck[clampedIdx]);
        setActiveFact(initialDeck[clampedIdx]);
      }
    } else {
      restoredFeedSessionRef.current = null;
      activeCategoryRef.current = effectiveInitialCategory;
      setActiveCategory(effectiveInitialCategory);
      const baseDeck = buildPersonalizedDeck(
        initialFacts,
        effectiveInitialCategory,
        loaded.seenIds,
        loaded.categoryWeights,
        !requestedFactSlug
      );
      const initialDeck = promoteFactToFront(
        baseDeck,
        initialFacts,
        requestedFactSlug,
        effectiveInitialCategory
      );
      activeSlideIndexRef.current = 0;
      setExploreSlideIndex(0);
      setDeckFacts(initialDeck);
      if (initialDeck[0]) {
        setSeedFact(initialDeck[0]);
        setActiveFact(initialDeck[0]);
      }
    }

    const matchedInInitial = hasFactSlugMatch(initialFacts, requestedFactSlugRef.current);
    if (
      requestedFactSlugRef.current &&
      !matchedInInitial &&
      !resolvedTab &&
      !duelParam &&
      !roomCodeCandidate &&
      openQuizParam !== 'daily'
    ) {
      setSuppressInitialFactSync(true);
    } else {
      setSuppressInitialFactSync(false);
    }
  }, [initialFacts, initialVocabulary, setSeedFact]);

  // Background paginated feed hydration & deep link resolution
  useEffect(() => {
    initTelemetrySync();

    let duelParam: string | null = null;
    let roomParam: string | null = null;
    let openQuizParam: string | null = null;
    let linkedQuizDate: string | null = null;
    if (typeof window !== 'undefined') {
      const searchParams = new URLSearchParams(window.location.search);
      duelParam = searchParams.get('duel');
      roomParam = searchParams.get('room');
      openQuizParam = searchParams.get('openQuiz');
      linkedQuizDate = parseIsoDate(searchParams.get('quizDate'));
    }

    let cancelled = false;

    const applyFactBatch = (incoming: FactCard[]) => {
      if (cancelled || incoming.length === 0) return;
      const merged = mergeFactsById(allFactsRef.current, incoming);
      allFactsRef.current = merged;
      setAllFacts(merged);

      const currentMem = loadUserMemory();
      const targetSlug =
        activeCategoryRef.current !== 'vocabulary' ? requestedFactSlugRef.current : null;

      if (restoredFeedSessionRef.current && !targetSlug) {
        const session = restoredFeedSessionRef.current;
        const byId = new Map(merged.map((fact) => [fact.id, fact]));
        const restoredFacts = session.deckIds
          .map((id) => byId.get(id))
          .filter((fact): fact is FactCard => Boolean(fact));
        const restoredIds = new Set(restoredFacts.map((fact) => fact.id));
        const unseenExtras = buildPersonalizedDeck(
          merged.filter((fact) => !restoredIds.has(fact.id)),
          session.category,
          currentMem.seenIds,
          currentMem.categoryWeights,
          true
        );
        const rebuiltDeck =
          restoredFacts.length > 0 ? [...restoredFacts, ...unseenExtras] : unseenExtras;
        const clampedIdx = Math.max(
          0,
          Math.min(session.slideIndex, Math.max(0, rebuiltDeck.length - 1))
        );
        setDeckFacts(rebuiltDeck);
        activeSlideIndexRef.current = clampedIdx;
        setExploreSlideIndex(clampedIdx);
        if (rebuiltDeck[clampedIdx]) {
          setSeedFact(rebuiltDeck[clampedIdx]);
          setActiveFact(rebuiltDeck[clampedIdx]);
        }
        return merged;
      }

      if (activeSlideIndexRef.current > 0 && !targetSlug) {
        setDeckFacts((prevDeck) => {
          const category = activeCategoryRef.current;
          const pinnedPrefix = prevDeck.slice(0, activeSlideIndexRef.current + 1);
          const pinnedIds = new Set(pinnedPrefix.map((f) => f.id));
          const { tokenSet } = buildSeenLookup(currentMem.seenIds);
          const remainingPool = merged.filter(
            (f) =>
              !pinnedIds.has(f.id) && (category === 'all' || f.category === category)
          );
          const remainingUnseen = remainingPool.filter((f) => !isFactSeen(f, tokenSet));
          if (remainingUnseen.length === 0) {
            return prevDeck;
          }
          const orderedExtras = buildPersonalizedDeck(
            remainingUnseen,
            category,
            currentMem.seenIds,
            currentMem.categoryWeights,
            true
          );
          const nextDeck = [...pinnedPrefix, ...orderedExtras];
          persistFeedSession(category, nextDeck, activeSlideIndexRef.current);
          return nextDeck;
        });
        return merged;
      }

      const category = activeCategoryRef.current;
      const baseLiveDeck = buildPersonalizedDeck(
        merged,
        category,
        currentMem.seenIds,
        currentMem.categoryWeights,
        !targetSlug
      );

      if (!targetSlug && deckFactsRef.current.length > 0) {
        const currentHead = deckFactsRef.current[0];
        const { tokenSet } = buildSeenLookup(currentMem.seenIds);
        const headMatchesCategory =
          category === 'all' || currentHead.category === category;
        if (headMatchesCategory && !isFactSeen(currentHead, tokenSet)) {
          const stabilized = [
            currentHead,
            ...baseLiveDeck.filter((f) => f.id !== currentHead.id),
          ];
          setDeckFacts(stabilized);
          persistFeedSession(category, stabilized, activeSlideIndexRef.current);
          return merged;
        }
      }

      const updatedDeck = promoteFactToFront(baseLiveDeck, merged, targetSlug, category);
      setDeckFacts(updatedDeck);
      persistFeedSession(category, updatedDeck, 0);
      if (updatedDeck[0] && category !== 'vocabulary') {
        setSeedFact(updatedDeck[0]);
        setActiveFact(updatedDeck[0]);
      }
      if (targetSlug && hasFactSlugMatch(merged, targetSlug)) {
        requestedFactSlugRef.current = null;
        setSuppressInitialFactSync(false);
        requestAnimationFrame(() => feedRef.current?.scrollToTop());
      }
      return merged;
    };

    const hydratePaginatedFeed = async () => {
      const deepLinkSlug = requestedFactSlugRef.current;
      if (deepLinkSlug && !hasFactSlugMatch(allFactsRef.current, deepLinkSlug)) {
        try {
          const { getAllFacts } = await import('@/utils/factsServerData');
          const localFacts = getAllFacts();
          if (!cancelled && localFacts.length > 0) {
            applyFactBatch(localFacts);
          }
        } catch {
          // Continue with paginated API resolution
        }
      }

      const FIRST_PAGE_LIMIT = 30;
      const PAGE_SIZE = 200;
      const MAX_PAGES = 20;
      let workingPool: FactCard[] | undefined;
      let loadedAnyPage = false;
      let offset = 0;

      for (let page = 0; page < MAX_PAGES && !cancelled; page += 1) {
        const limit = page === 0 ? FIRST_PAGE_LIMIT : PAGE_SIZE;
        const pageRes = await fetchPaginatedFactsFromApi({ offset, limit });
        if (!pageRes || pageRes.facts.length === 0 || cancelled) {
          break;
        }
        if (!loadedAnyPage) {
          loadedAnyPage = true;
          setUsingLocalFallback(false);
          if (pageRes.vocabulary && pageRes.vocabulary.length > 0) {
            setDbVocabulary(pageRes.vocabulary);
          }
        }
        workingPool = applyFactBatch(pageRes.facts) ?? workingPool;
        offset += pageRes.facts.length;
        if (!pageRes.hasMore) {
          break;
        }
      }

      if (!loadedAnyPage) {
        const offlineOrCached = await fetchFactsFromApiWithCache();
        if (offlineOrCached && offlineOrCached.length > 0) {
          workingPool = applyFactBatch(offlineOrCached);
        } else {
          try {
            const { getAllFacts } = await import('@/utils/factsServerData');
            const localFacts = getAllFacts();
            if (!cancelled && localFacts.length > 0) {
              setUsingLocalFallback(true);
              workingPool = applyFactBatch(localFacts);
            }
          } catch {
            // Retain SSR initialFacts gracefully
          }
        }
      }

      if (cancelled) return;
      setSuppressInitialFactSync(false);
      const activePool = workingPool ?? allFactsRef.current;

      const directRoomCode =
        roomParam && isShortRoomCode(roomParam)
          ? normalizeRoomCode(roomParam)
          : duelParam && isShortRoomCode(duelParam)
            ? normalizeRoomCode(duelParam)
            : null;

      if (directRoomCode) {
        onHydratedDeepLinkRef.current?.({ roomCode: directRoomCode });
      } else if (duelParam) {
        const [{ decodeDuelPayload }, { resolveFactsByIds }] = await Promise.all([
          import('@/utils/duelCodec'),
          import('@/utils/duelLobby'),
        ]);
        const decoded = decodeDuelPayload(duelParam);
        if (decoded && decoded.cardIds.length > 0) {
          const resolved = resolveFactsByIds(activePool, decoded.cardIds);
          const cardIds =
            resolved.length > 0 ? resolved.map((f) => f.id) : decoded.cardIds;
          onHydratedDeepLinkRef.current?.({
            legacyDuel: { ...decoded, cardIds },
          });
        }
      } else if (openQuizParam === 'daily') {
        const { pickSeededFacts } = await import('@/utils/seededRandom');
        const quizDate = linkedQuizDate || getTodayDateString();
        const dailyFacts = pickSeededFacts(activePool, 5, `daily-${quizDate}`);
        onHydratedDeepLinkRef.current?.({
          dailyQuiz: { facts: dailyFacts, quizDate },
        });
      }
    };

    void hydratePaginatedFeed();
    return () => {
      cancelled = true;
    };
  }, [initialFacts, feedRef, setSeedFact]);

  // Vocabulary pair fetching with polling retry
  useEffect(() => {
    return () => {
      if (vocabRetryTimerRef.current) {
        clearTimeout(vocabRetryTimerRef.current);
        vocabRetryTimerRef.current = null;
      }
    };
  }, []);

  const fetchVocabForPair = useCallback(
    async (
      pairNative: EnabledLanguageCode,
      pairTarget: EnabledLanguageCode,
      pairCefr: CefrLevelFilter,
      force = false,
      pollAttempt = 0
    ) => {
      const pairKey = `${pairNative}::${pairTarget}::${pairCefr}`;
      if (!force && lastFetchedVocabKeyRef.current === pairKey) return;
      lastFetchedVocabKeyRef.current = pairKey;
      if (vocabRetryTimerRef.current) {
        clearTimeout(vocabRetryTimerRef.current);
        vocabRetryTimerRef.current = null;
      }
      const reqSeq = pollAttempt === 0 ? ++vocabFetchSeqRef.current : vocabFetchSeqRef.current;
      let retryScheduled = false;
      setVocabLoading(true);
      try {
        const params = new URLSearchParams({
          nativeLang: pairNative,
          targetLang: pairTarget,
          cefr: pairCefr,
          limit: '60',
        });
        const res = await fetch(`/api/vocab?${params.toString()}`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const json = (await res.json()) as {
          ok?: boolean;
          cards?: VocabularyCard[];
          generating?: boolean;
        };
        if (vocabFetchSeqRef.current !== reqSeq) return;
        if (json.ok && Array.isArray(json.cards)) {
          const incoming = json.cards;
          setDbVocabulary((prev) => {
            const keepOtherPairs = prev.filter(
              (c) =>
                (c.targetLang || 'en').toLowerCase() !== pairTarget ||
                (c.nativeLang || 'tr').toLowerCase() !== pairNative
            );
            return [...incoming, ...keepOtherPairs];
          });
          if (json.generating && incoming.length === 0 && pollAttempt < 5) {
            retryScheduled = true;
            vocabRetryTimerRef.current = setTimeout(() => {
              vocabRetryTimerRef.current = null;
              if (vocabFetchSeqRef.current === reqSeq) {
                void fetchVocabForPair(
                  pairNative,
                  pairTarget,
                  pairCefr,
                  true,
                  pollAttempt + 1
                );
              }
            }, 3000);
          }
        }
      } catch {
        // Keep existing vocabulary pool gracefully
      } finally {
        if (!retryScheduled && vocabFetchSeqRef.current === reqSeq) {
          setVocabLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    if (!hasHydratedLocale) return;
    if (
      targetLang !== 'en' ||
      nativeLang !== 'tr' ||
      cefrLevel !== 'ALL' ||
      activeCategory === 'vocabulary'
    ) {
      void fetchVocabForPair(nativeLang, targetLang, cefrLevel);
    }
  }, [hasHydratedLocale, nativeLang, targetLang, cefrLevel, activeCategory, fetchVocabForPair]);

  const dailyTripleData = useMemo<DailyTripleBundle>(() => {
    if (initialDailyTriple && initialDailyTriple.facts.length > 0) {
      return initialDailyTriple;
    }
    const utcToday = getUtcTodayIso();
    return {
      date: utcToday,
      puzzleNumber: getDailyTriplePuzzleNumber(utcToday),
      facts: selectDailyTripleFactsFromPool(allFacts, utcToday),
    };
  }, [initialDailyTriple, allFacts]);

  const mergedVocabulary = useMemo(() => {
    const staticVocab = initialVocabulary ?? [];
    const normalizedPairDb = dbVocabulary.filter(
      (c) =>
        (c.targetLang || 'en').toLowerCase() === targetLang &&
        (c.nativeLang || 'tr').toLowerCase() === nativeLang
    );
    const sameTargetDb =
      normalizedPairDb.length > 0
        ? []
        : dbVocabulary.filter((c) => (c.targetLang || 'en').toLowerCase() === targetLang);
    const baseDb = normalizedPairDb.length > 0 ? normalizedPairDb : sameTargetDb;
    const shouldIncludeStaticEn =
      targetLang === 'en' && (nativeLang === 'tr' || baseDb.length === 0);
    const candidates = shouldIncludeStaticEn
      ? [...baseDb, ...staticVocab.filter((c) => (c.targetLang || 'en').toLowerCase() === 'en')]
      : baseDb;
    if (candidates.length === 0) return [];
    const seenWords = new Set<string>();
    const seenIds = new Set<string>();
    const merged: VocabularyCard[] = [];
    for (const card of candidates) {
      const wordKey = card.word.trim().toLowerCase();
      if (!wordKey || seenWords.has(wordKey) || seenIds.has(card.id)) continue;
      seenWords.add(wordKey);
      seenIds.add(card.id);
      merged.push(card);
    }
    return merged;
  }, [dbVocabulary, initialVocabulary, targetLang, nativeLang]);

  const clilVocabPool = useMemo(() => {
    const staticVocab = initialVocabulary ?? [];
    const seenWords = new Set<string>();
    const out: VocabularyCard[] = [];
    for (const card of [...mergedVocabulary, ...dbVocabulary, ...staticVocab]) {
      const key = card.word.trim().toLowerCase();
      if (!key || seenWords.has(key)) continue;
      seenWords.add(key);
      out.push(card);
    }
    return out;
  }, [mergedVocabulary, dbVocabulary, initialVocabulary]);

  const handleSelectCategory = useCallback(
    (cat: CategoryFilter) => {
      vibrateTap(12);
      playButtonPop();
      onCategorySelectedRef.current?.();
      restoredFeedSessionRef.current = null;
      requestedFactSlugRef.current = null;
      setSuppressInitialFactSync(false);
      activeCategoryRef.current = cat;
      activeSlideIndexRef.current = 0;
      setExploreSlideIndex(0);
      setActiveCategory(cat);

      if (typeof window !== 'undefined') {
        try {
          const currentUrl = new URL(window.location.href);
          currentUrl.searchParams.delete('fact');
          currentUrl.searchParams.delete('vocab');
          if (cat !== 'vocabulary') {
            currentUrl.searchParams.delete('level');
          }
          if (cat === 'all') {
            currentUrl.searchParams.delete('category');
          } else {
            currentUrl.searchParams.set('category', cat);
          }
          window.history.replaceState(
            window.history.state,
            '',
            `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`
          );
        } catch {
          // Ignore history API errors in restricted webviews
        }
      }

      const prevMem = getMemorySnapshot();
      const nextMem =
        cat !== 'all' && cat !== 'vocabulary'
          ? boostCategoryWeight(prevMem, cat, 1)
          : prevMem;
      if (nextMem !== prevMem) {
        setMemory(nextMem);
      }

      const newDeck = buildPersonalizedDeck(
        allFactsRef.current,
        cat,
        nextMem.seenIds,
        nextMem.categoryWeights,
        true
      );
      setDeckFacts(newDeck);
      persistFeedSession(cat, newDeck, 0);
      if (cat === 'vocabulary') {
        setActiveFact(null);
      } else if (newDeck[0]) {
        setSeedFact(newDeck[0]);
        setActiveFact(newDeck[0]);
      }

      feedRef.current?.scrollToTop();

      if (cat !== 'all' && cat !== 'vocabulary') {
        const currentCount = allFactsRef.current.filter((f) => f.category === cat).length;
        if (currentCount < 10) {
          void fetchPaginatedFactsFromApi({ offset: 0, limit: 60, category: cat }).then((res) => {
            if (!res || res.facts.length === 0) return;
            const merged = mergeFactsById(allFactsRef.current, res.facts);
            allFactsRef.current = merged;
            setAllFacts(merged);
            if (activeCategoryRef.current === cat) {
              const mem = loadUserMemory();
              const refreshed = buildPersonalizedDeck(
                merged,
                cat,
                mem.seenIds,
                mem.categoryWeights,
                true
              );
              setDeckFacts(refreshed);
              persistFeedSession(cat, refreshed, 0);
              if (refreshed[0]) {
                setSeedFact(refreshed[0]);
                setActiveFact(refreshed[0]);
              }
            }
          });
        }
      }
    },
    [feedRef, getMemorySnapshot, playButtonPop, setMemory, setSeedFact]
  );

  const refreshExploreDeck = useCallback(
    (shuffle = true) => {
      restoredFeedSessionRef.current = null;
      const mem = getMemorySnapshot();
      const refreshed = buildPersonalizedDeck(
        allFactsRef.current,
        activeCategoryRef.current,
        mem.seenIds,
        mem.categoryWeights,
        shuffle
      );
      setDeckFacts(refreshed);
      if (refreshed[0]) setSeedFact(refreshed[0]);
      activeSlideIndexRef.current = 0;
      setExploreSlideIndex(0);
      persistFeedSession(activeCategoryRef.current, refreshed, 0);
      requestAnimationFrame(() => feedRef.current?.scrollToTop());
    },
    [feedRef, getMemorySnapshot, setSeedFact]
  );

  const handleSelectRelatedFact = useCallback(
    (relatedFact: FactCard) => {
      vibrateTap(10);
      playButtonPop();
      if (activeCategoryRef.current === 'vocabulary') {
        activeCategoryRef.current = 'all';
        setActiveCategory('all');
      }
      setDeckFacts((prev) => {
        if (prev.some((f) => f.id === relatedFact.id)) return prev;
        const insertAt = Math.min(prev.length, Math.max(1, activeSlideIndexRef.current + 1));
        const next = [...prev];
        next.splice(insertAt, 0, relatedFact);
        return next;
      });
      requestAnimationFrame(() => {
        feedRef.current?.scrollToFactId?.(relatedFact.id);
      });
    },
    [feedRef, playButtonPop]
  );

  const resetDeckForCleanMemory = useCallback(
    (fresh: UserMemoryState) => {
      clearFeedSession();
      setMaxSwipedCards(0);
      restoredFeedSessionRef.current = null;
      activeCategoryRef.current = 'all';
      activeSlideIndexRef.current = 0;
      setExploreSlideIndex(0);
      setActiveCategory('all');
      const cleanDeck = buildPersonalizedDeck(
        allFactsRef.current,
        'all',
        [],
        fresh.categoryWeights,
        true
      );
      setDeckFacts(cleanDeck);
      persistFeedSession('all', cleanDeck, 0);
      if (cleanDeck[0]) {
        setSeedFact(cleanDeck[0]);
        setActiveFact(cleanDeck[0]);
      }
      feedRef.current?.scrollToTop();
    },
    [feedRef, setSeedFact]
  );

  const handleSlideIndexChange = useCallback(
    (idx: number) => {
      activeSlideIndexRef.current = idx;
      setExploreSlideIndex(idx);
      setMaxSwipedCards((prev) => Math.max(prev, idx));
      if (idx > 0) {
        markFirstCardInteraction();
      }
      persistFeedSession(activeCategoryRef.current, deckFactsRef.current, idx);
    },
    [markFirstCardInteraction]
  );

  const handleActiveSlideChange = useCallback((slide: FeedSlideItem | null) => {
    setActiveSlide(slide);
    setActiveFact(slide?.type === 'fact' ? slide.fact : null);
  }, []);

  return {
    allFacts,
    allFactsRef,
    deckFacts,
    deckFactsRef,
    mergedVocabulary,
    clilVocabPool,
    vocabLoading,
    usingLocalFallback,
    activeCategory,
    activeCategoryRef,
    activeSuperGroup,
    setActiveSuperGroup,
    vocabLevelFilter,
    setVocabLevelFilter,
    seedFact,
    setSeedFact,
    activeFact,
    activeSlide,
    exploreSlideIndex,
    maxSwipedCards,
    suppressInitialFactSync,
    dailyTripleData,
    fetchVocabForPair,
    handleSelectCategory,
    refreshExploreDeck,
    handleSelectRelatedFact,
    resetDeckForCleanMemory,
    handleSlideIndexChange,
    handleActiveSlideChange,
  };
}
