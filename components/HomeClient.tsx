'use client';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { AnimatePresence, motion } from 'framer-motion';
import { Loader2 } from 'lucide-react';
import CookieBanner from '@/components/CookieBanner';
import Skeleton from '@/components/cikartma/Skeleton';
import { getVocabularyFacts } from '@/data/vocabularyFacts';
import { vocabCardToFactCard } from '@/utils/duelLobby';
import DeferredAdSense from '@/components/DeferredAdSense';
import ErrorBoundary from '@/components/ErrorBoundary';
import { applyGoogleConsentChoice } from '@/utils/consent';
import DuelModal, { type DuelChallengeConfig } from '@/components/DuelModal';
import DiplomaProfileModal from '@/components/DiplomaProfileModal';
import LeaderboardModal from '@/components/LeaderboardModal';
import DesktopLeftNav from '@/components/DesktopLeftNav';
import ExploreTopHeader from '@/components/ExploreTopHeader';
import IosFloatingIslandDock, { type DockTabId } from '@/components/IosFloatingIslandDock';
import LanguagePickerModal from '@/components/LanguagePickerModal';
import type { AuthTriggerSource } from '@/components/LazyAuthPrompt';
import { GUESS_CORRECT_EVENT } from '@/components/celebrations/events';
import { clearCelebrationFlags } from '@/components/celebrations/storage';
import type { ActiveQuizMode } from '@/components/MemoryQuizCard';
import OfflineManager from '@/components/OfflineManager';
import FactDetailPage from '@/components/FactDetailPage';
import StoryShareModal from '@/components/StoryShareModal';
import PwaInstallPrompt, {
  checkIsStandalone,
  clearPwaDismissed,
  type BeforeInstallPromptEvent,
} from '@/components/PwaInstallPrompt';
import QuizHubModal, { type QuizModeChoice } from '@/components/QuizHubModal';
import TikTokFeed, {
  type FeedSlideItem,
  type TikTokFeedHandle,
  type VocabLevelFilter,
} from '@/components/TikTokFeed';
import {
  LANGUAGE_PREFS_CHANGED_EVENT,
  readStoredLanguagePreferences,
  writeStoredLanguagePreferences,
  type CefrLevelFilter,
  type LanguagePairSelection,
} from '@/components/LanguagePickerBar';
import {
  getSyncUiStrings,
  getUiDirection,
  loadUiStrings,
  type UiStrings,
} from '@/i18n/lazyLoader';
import {
  SUPER_GROUPS,
  translations,
  type CategoryFilter,
  type CategoryId,
  type CategorySuperGroupId,
  type Language,
} from '@/i18n/translations';
import type { AccountProgressSummary, AuthUserDto } from '@/types/auth';
import type { ChallengeQuestionSnapshot } from '@/types/challenge';
import {
  hasFactLocaleSummary,
  hasFullFactDetail,
  type FactProjectionLang,
  type LocalizedContent,
} from '@/types/fact';
import type { VocabularyCard } from '@/types/vocabulary';
import {
  AUTH_CHANGED_EVENT,
  OPEN_AUTH_EVENT,
  fetchSession,
  getCachedAuthUserEmail,
  hydrateLocalMemoryFromAuthUser,
  type AuthChangedEventDetail,
} from '@/lib/authClient';
import {
  getDailyTriplePuzzleNumber,
  getUtcTodayIso,
  selectDailyTripleFactsFromPool,
  type DailyTripleBundle,
} from '@/lib/dailyTriple';
import { isShortRoomCode, normalizeRoomCode } from '@/lib/duelStore';
import { resolveInitialHomeTab } from '@/lib/homeTab';
import {
  getDefaultTargetLang,
  normalizeEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import { isValidFactTranslation } from '@/lib/factTranslationClient';
import {
  readLanguageCookie,
  readUiLanguageCookie,
  writeLanguageCookie,
  writeUiLanguageCookie,
} from '@/lib/locale';
import {
  applyAppearance,
  applyDocumentThemeSync,
  resolveDocumentDark,
  type AppearanceMode,
} from '@/lib/theme';
import {
  fetchFactsByIdsFromApi,
  fetchFactsFromApiWithCache,
  fetchPaginatedFactsFromApi,
  fetchProfileFromApi,
  getOrCreateDeviceId,
  initTelemetrySync,
  resetTelemetryClientState,
  syncProfileToApi,
  trackEvent,
} from '@/lib/telemetry';
import {
  type FactCard as FactCardType,
  interleaveFactsByCategory,
} from '@/utils/factsData';
import type { DuelPayload } from '@/utils/duelCodec';
import { clearLikedFacts, isFactLiked, loadLikedFactIds } from '@/utils/likedFacts';
import {
  clearSavedFacts,
  isFactSaved,
  loadSavedFactIds,
  removeSavedFact,
  SAVED_FACTS_UPDATED_EVENT,
  seedSavedFactsIfUnset,
  toggleSavedFact,
} from '@/utils/savedFacts';
import {
  clearVocabNotebook,
  isVocabWordSaved,
  loadSavedVocabNotebook,
  toggleSaveVocabularyCard,
} from '@/utils/vocabNotebook';
import {
  vibrateDoubleTap,
  vibrateFlip,
  vibrateSheet,
  vibrateSuccess,
  vibrateTap,
} from '@/utils/haptics';
import { fisherYatesShuffle, type QuizQuestionItem } from '@/utils/recommendation';
import {
  buildSeenLookup,
  clearSeenSlugsStorage,
  getFactSeenTimestamp,
  isFactSeen,
} from '@/utils/seenFacts';
import {
  playCelebration,
  playDing,
  playLeagueCelebration,
  playPop,
  playPopDing,
  playTick,
  playWhoosh,
  playWrong,
} from '@/utils/soundEngine';
import { parseIsoDate } from '@/utils/viralShare';
import {
  addUserXp,
  boostCategoryWeight,
  completeMemoryQuiz,
  getDefaultUserState,
  getLeagueInfo,
  getTodayDateString,
  getTopCategory,
  getTotalCardsViewed,
  loadUserMemory,
  localizeDisplayNickname,
  markFactIdSeen,
  mergeRemoteProfileIntoMemory,
  recordCardRead,
  recordCategoryGuessAccuracy,
  resetUserMemory,
  saveUserMemory,
  toggleFavoriteFact,
  toggleUserNotifications,
  updateUserNickname,
  type UserMemoryState,
} from '@/utils/userMemory';

function StageLoadingSkeleton() {
  return (
    <div
      data-testid="stage-loading-skeleton"
      className="flex h-full w-full flex-col gap-4 bg-cik-bg p-4 text-cik-text lg:p-8"
    >
      <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-4 rounded-2xl border border-cik-line bg-cik-surface p-6 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-7 w-40 rounded-xl" />
          <Loader2
            size={18}
            strokeWidth={2}
            className="animate-spin text-cik-cta"
            aria-hidden="true"
          />
        </div>
        <Skeleton className="h-3 w-full rounded-full" />
        <Skeleton className="h-28 w-full rounded-2xl" />
        <div className="mt-2 flex flex-col gap-2.5">
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

const MemoryQuizCard = dynamic(() => import('@/components/MemoryQuizCard'), {
  ssr: false,
  loading: () => <StageLoadingSkeleton />,
});
const ShareResultModal = dynamic(() => import('@/components/ShareResultModal'), { ssr: false });
const WelcomeExploreModal = dynamic(() => import('@/components/WelcomeExploreModal'), { ssr: false });
const MiniOnboardingHint = dynamic(() => import('@/components/MiniOnboardingHint'), { ssr: false });
const PwaInstallGuideModal = dynamic(() => import('@/components/PwaInstallGuideModal'), { ssr: false });
const DesktopFeedSideRail = dynamic(() => import('@/components/DesktopFeedSideRail'), { ssr: false });
const LazyAuthPrompt = dynamic(() => import('@/components/LazyAuthPrompt'), { ssr: false });

const WELCOME_DISMISS_KEY = 'scrolly_welcome_dismissed_v1';
const NICKNAME_ASKED_KEY = 'scrolly_nickname_asked_v1';
const VALUE_PROP_DISMISSED_KEY = 'scrolly_value_prop_dismissed_v1';
const MINI_ONBOARDING_DISMISSED_KEY = 'scrolly_mini_onboarding_dismissed_v1';
const DIAGRAM_INTERACTED_STORAGE_KEY = 'scrolly_diagram_interacted';
const AUTH_NUDGE_DISMISS_KEY = 'scrolly_auth_nudge_dismissed_until';
const AUTH_NUDGE_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

function readStorageFlag(key: string): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeStorageFlag(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, '1');
  } catch {
    // Ignore private-mode storage failures
  }
}

function removeStorageFlag(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore private-mode storage failures
  }
}

function readMiniOnboardingDismissed(): boolean {
  return readStorageFlag(MINI_ONBOARDING_DISMISSED_KEY);
}

function persistMiniOnboardingDismissed(): void {
  writeStorageFlag(MINI_ONBOARDING_DISMISSED_KEY);
}

function clearMiniOnboardingDismissed(): void {
  removeStorageFlag(MINI_ONBOARDING_DISMISSED_KEY);
}

function readValuePropDismissed(): boolean {
  return readStorageFlag(VALUE_PROP_DISMISSED_KEY);
}

function persistWelcomeDismissed(): void {
  writeStorageFlag(WELCOME_DISMISS_KEY);
}

function clearWelcomeDismissed(): void {
  removeStorageFlag(WELCOME_DISMISS_KEY);
}

function clearNicknameAsked(): void {
  removeStorageFlag(NICKNAME_ASKED_KEY);
}

function clearValuePropDismissed(): void {
  removeStorageFlag(VALUE_PROP_DISMISSED_KEY);
}

function isAuthNudgeCoolingDown(): boolean {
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

function persistAuthNudgeDismissed(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AUTH_NUDGE_DISMISS_KEY, String(Date.now() + AUTH_NUDGE_COOLDOWN_MS));
  } catch {
    // Ignore private-mode storage failures
  }
}

function clearAuthNudgeDismissed(): void {
  removeStorageFlag(AUTH_NUDGE_DISMISS_KEY);
}

interface ActiveQuizSession {
  key: string;
  mode: ActiveQuizMode;
  questions: QuizQuestionItem[];
  duelConfig?: DuelChallengeConfig | null;
  quizDate?: string;
}

interface HomeClientProps {
  initialFacts: FactCardType[];
  initialVocabulary?: VocabularyCard[];
  initialDailyTriple?: DailyTripleBundle;
  initialLang?: 'tr' | 'en';
  initialUiLang?: EnabledLanguageCode;
  initialUiStrings?: UiStrings;
  initialTab?: DockTabId;
}

type RemoteProfileWithLang = NonNullable<Awaited<ReturnType<typeof fetchProfileFromApi>>> & {
  uiLang?: EnabledLanguageCode | null;
  nativeLang?: EnabledLanguageCode | null;
  learningLangs?: EnabledLanguageCode[];
  activeTargetLang?: EnabledLanguageCode | null;
  weeklyDigestOptIn?: boolean;
};

async function syncLanguageProfileFields(payload: {
  uiLang: EnabledLanguageCode;
  nativeLang: EnabledLanguageCode;
  activeTargetLang: EnabledLanguageCode;
  learningLangs: EnabledLanguageCode[];
}): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const deviceId = getOrCreateDeviceId();
    await fetch('/api/profile', {
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId,
        uiLang: payload.uiLang,
        nativeLang: payload.nativeLang,
        activeTargetLang: payload.activeTargetLang,
        learningLangs: payload.learningLangs,
      }),
    });
  } catch {
    // Non-critical background sync
  }
}

function mergeLocalizedContent(
  existing?: LocalizedContent,
  incoming?: LocalizedContent
): LocalizedContent | undefined {
  if (!existing) return incoming;
  if (!incoming) return existing;
  const hasIncomingDetail =
    typeof incoming.deepDiveDetail === 'string' && incoming.deepDiveDetail.length > 0;
  const hasIncomingQuiz = Boolean(
    incoming.quiz &&
      typeof incoming.quiz.question === 'string' &&
      Array.isArray(incoming.quiz.options) &&
      incoming.quiz.options.length >= 2
  );
  return {
    ...existing,
    ...incoming,
    ...(hasIncomingDetail
      ? { deepDiveDetail: incoming.deepDiveDetail }
      : existing.deepDiveDetail !== undefined
        ? { deepDiveDetail: existing.deepDiveDetail }
        : {}),
    ...(hasIncomingQuiz
      ? { quiz: incoming.quiz }
      : existing.quiz !== undefined
        ? { quiz: existing.quiz }
        : {}),
  };
}

function mergeFactCard(existing: FactCardType, incoming: FactCardType): FactCardType {
  const mergedTr = mergeLocalizedContent(existing.tr, incoming.tr);
  const mergedEn = mergeLocalizedContent(existing.en, incoming.en);
  const mergedTranslations =
    existing.translations || incoming.translations
      ? { ...(existing.translations ?? {}), ...(incoming.translations ?? {}) }
      : undefined;
  return {
    ...existing,
    ...incoming,
    ...(mergedTr ? { tr: mergedTr } : {}),
    ...(mergedEn ? { en: mergedEn } : {}),
    ...(mergedTranslations ? { translations: mergedTranslations } : {}),
  };
}

function mergeFactsById(base: FactCardType[], incoming: FactCardType[]): FactCardType[] {
  const byId = new Map<string, FactCardType>();
  const order: string[] = [];

  for (const item of base) {
    if (!byId.has(item.id)) {
      order.push(item.id);
      byId.set(item.id, item);
    } else {
      byId.set(item.id, mergeFactCard(byId.get(item.id)!, item));
    }
  }

  for (const item of incoming) {
    if (!byId.has(item.id)) {
      order.push(item.id);
      byId.set(item.id, item);
    } else {
      byId.set(item.id, mergeFactCard(byId.get(item.id)!, item));
    }
  }

  return order.map((id) => byId.get(id)!);
}

const FEED_SESSION_STORAGE_KEY = 'scrolly_feed_session_v1';

interface StoredFeedSession {
  category: CategoryFilter;
  deckIds: string[];
  slideIndex: number;
}

function readFeedSession(): StoredFeedSession | null {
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
    return {
      category: (parsed.category as CategoryFilter) ?? 'all',
      deckIds: parsed.deckIds.filter((id): id is string => typeof id === 'string'),
      slideIndex:
        typeof parsed.slideIndex === 'number' && parsed.slideIndex >= 0
          ? Math.floor(parsed.slideIndex)
          : 0,
    };
  } catch {
    return null;
  }
}

function persistFeedSession(
  category: CategoryFilter,
  deck: FactCardType[],
  slideIndex: number
): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: StoredFeedSession = {
      category,
      deckIds: deck.map((item) => item.id),
      slideIndex: Math.max(0, Math.floor(slideIndex)),
    };
    window.sessionStorage.setItem(FEED_SESSION_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage failures in private mode
  }
}

function clearFeedSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(FEED_SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage failures
  }
}

function blendPreferredUnseenFacts(
  unseen: FactCardType[],
  topCats: Set<CategoryId>,
  shuffle: boolean
): FactCardType[] {
  const shuffledUnseen = shuffle ? fisherYatesShuffle(unseen) : [...unseen];
  if (!shuffle || topCats.size === 0) {
    return shuffledUnseen;
  }

  const preferred = shuffledUnseen.filter((fact) => topCats.has(fact.category));
  const rest = shuffledUnseen.filter((fact) => !topCats.has(fact.category));
  if (preferred.length === 0 || rest.length === 0) {
    return shuffledUnseen;
  }

  // Blend in 2 preferred + 1 general cadence so preferred categories rise gently
  // without producing a deterministic opening card across sessions.
  const blended: FactCardType[] = [];
  let p = 0;
  let r = 0;
  const startWithRest = (preferred.length + rest.length) % 5 === 0 || fisherYatesShuffle([0, 1, 2])[0] === 0;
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
  seen: FactCardType[],
  timestampByToken: Map<string, number>,
  shuffle: boolean
): FactCardType[] {
  if (seen.length === 0) return [];
  const oldestFirst = [...seen].sort(
    (a, b) => getFactSeenTimestamp(a, timestampByToken) - getFactSeenTimestamp(b, timestampByToken)
  );
  if (!shuffle) return oldestFirst;

  const cohortSize = 10;
  const result: FactCardType[] = [];
  for (let i = 0; i < oldestFirst.length; i += cohortSize) {
    result.push(...fisherYatesShuffle(oldestFirst.slice(i, i + cohortSize)));
  }
  return result;
}

function buildPersonalizedDeck(
  allFacts: FactCardType[],
  category: CategoryFilter,
  seenIds: string[],
  categoryWeights: Record<CategoryId, number>,
  shuffle: boolean
): FactCardType[] {
  if (category === 'vocabulary') {
    // Vocabulary Reels are mixed/filtered inside TikTokFeed from VOCABULARY_FACTS.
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

  // Strict Zero-Repeat rule: while ANY unseen card exists, never deal already-seen cards.
  if (unseen.length > 0) {
    const orderedUnseen = blendPreferredUnseenFacts(unseen, isAllPool ? topCats : new Set(), shuffle);
    return isAllPool ? interleaveFactsByCategory(orderedUnseen) : orderedUnseen;
  }

  // Only once every card in the active pool is exhausted, recycle oldest-seen cohorts shuffled.
  const recycledSeen = buildRecycledSeenDeck(seen, timestampByToken, shuffle);
  if (recycledSeen.length === 0) return allFacts;
  return isAllPool ? interleaveFactsByCategory(recycledSeen) : recycledSeen;
}

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

function syncDocumentTheme(
  theme: Pick<UserMemoryState, 'darkMode' | 'themeCustomized' | 'appearance'>,
  lang: EnabledLanguageCode | Language,
) {
  if (typeof document === 'undefined') return;
  const prefersDark =
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;
  applyDocumentThemeSync(resolveDocumentDark(theme, prefersDark));
  document.documentElement.lang = lang;
  document.documentElement.dir = getUiDirection(lang);
}

function normalizeCategoryParam(raw: string | null): CategoryFilter | null {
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

function hasFactSlugMatch(pool: FactCardType[], targetSlug: string | null): boolean {
  if (!targetSlug) return false;
  return pool.some(
    (f) => f.slug === targetSlug || f.tr?.slug === targetSlug || f.en?.slug === targetSlug || f.id === targetSlug
  );
}

function promoteFactToFront(
  deck: FactCardType[],
  pool: FactCardType[],
  targetSlug: string | null,
  category: CategoryFilter = 'all'
): FactCardType[] {
  if (!targetSlug || category === 'vocabulary') return deck;
  const match = pool.find(
    (f) =>
      (category === 'all' || f.category === category) &&
      (f.slug === targetSlug || f.tr?.slug === targetSlug || f.en?.slug === targetSlug || f.id === targetSlug)
  );
  if (!match) return deck;
  return [match, ...deck.filter((f) => f.id !== match.id)];
}

export default function HomeClient({
  initialFacts,
  initialVocabulary,
  initialDailyTriple,
  initialLang = 'tr',
  initialUiLang,
  initialUiStrings,
  initialTab = 'explore',
}: HomeClientProps) {
  const resolvedInitialUiLang: EnabledLanguageCode =
    normalizeEnabledLanguage(initialUiLang) ?? initialLang;
  const allFactsRef = useRef<FactCardType[]>(initialFacts);
  const hydratedFullFactsRef = useRef<Map<string, FactCardType>>(new Map());
  const inFlightHydrationRef = useRef<Map<string, Promise<FactCardType[]>>>(new Map());
  const requestedVocabIdRef = useRef<string | null>(null);
  const [allFacts, setAllFacts] = useState<FactCardType[]>(initialFacts);
  const [dbVocabulary, setDbVocabulary] = useState<VocabularyCard[]>(() => initialVocabulary ?? []);
  const [uiLang, setUiLang] = useState<EnabledLanguageCode>(resolvedInitialUiLang);
  const uiLangRef = useRef<EnabledLanguageCode>(resolvedInitialUiLang);
  uiLangRef.current = uiLang;
  const [uiStrings, setUiStrings] = useState<UiStrings>(
    () => initialUiStrings ?? getSyncUiStrings(resolvedInitialUiLang)
  );
  const [nativeLang, setNativeLang] = useState<EnabledLanguageCode>(resolvedInitialUiLang);
  const [targetLang, setTargetLang] = useState<EnabledLanguageCode>(() =>
    getDefaultTargetLang(resolvedInitialUiLang)
  );
  const [cefrLevel, setCefrLevel] = useState<CefrLevelFilter>('ALL');
  const [factTranslations, setFactTranslations] = useState<
    Record<string, Partial<LocalizedContent>>
  >({});
  const [translatingFactKeys, setTranslatingFactKeys] = useState<Record<string, boolean>>({});
  const [translateRetryTick, setTranslateRetryTick] = useState(0);
  const inFlightTranslateRef = useRef<Set<string>>(new Set());
  const failedTranslateUntilRef = useRef<Map<string, number>>(new Map());
  const translateRetryCountRef = useRef<Map<string, number>>(new Map());
  const translateCooldownUntilRef = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);
  const userTouchedLangPrefsRef = useRef<boolean>(false);
  const lastFetchedVocabKeyRef = useRef<string>('');
  const vocabFetchSeqRef = useRef<number>(0);
  const vocabRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [vocabLoading, setVocabLoading] = useState(false);
  const [lockedFactIds, setLockedFactIds] = useState<Record<string, boolean>>({});
  const feedRef = useRef<TikTokFeedHandle>(null);
  const activeCategoryRef = useRef<CategoryFilter>('all');
  const requestedFactSlugRef = useRef<string | null>(null);
  const hasHydratedRef = useRef(false);
  const profileHydratedRef = useRef(false);
  const skipNextProfileSyncRef = useRef(false);

  const [memory, setMemory] = useState<UserMemoryState>(() => getDefaultUserState(initialLang));
  const memoryRef = useRef<UserMemoryState>(memory);
  memoryRef.current = memory;
  const activeSlideIndexRef = useRef(0);
  const [exploreSlideIndex, setExploreSlideIndex] = useState(0);
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>('all');
  const [activeSuperGroup, setActiveSuperGroup] = useState<CategorySuperGroupId>('all');
  const [vocabLevelFilter, setVocabLevelFilter] = useState<VocabLevelFilter>('all');
  const [langModalOpen, setLangModalOpen] = useState(false);
  const [desktopCategoryOpen, setDesktopCategoryOpen] = useState(false);
  const [deckFacts, setDeckFacts] = useState<FactCardType[]>(() => initialFacts);
  const deckFactsRef = useRef<FactCardType[]>(deckFacts);
  deckFactsRef.current = deckFacts;
  const restoredFeedSessionRef = useRef<StoredFeedSession | null>(null);
  const deferredPwaPromptRef = useRef<BeforeInstallPromptEvent | null>(null);
  const [seedFact, setSeedFact] = useState<FactCardType>(initialFacts[0]);
  const [activeFact, setActiveFact] = useState<FactCardType | null>(initialFacts[0] ?? null);
  const [activeSlide, setActiveSlide] = useState<FeedSlideItem | null>(null);
  const [usingLocalFallback, setUsingLocalFallback] = useState(false);
  const [likedRevision, setLikedRevision] = useState(0);
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [savedVocabWords, setSavedVocabWords] = useState<string[]>([]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const celebrationOpenRef = useRef(false);
  const pendingToastRef = useRef<string | null>(null);
  const toastFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [activeTab, setActiveTab] = useState<DockTabId>(initialTab);
  const [visitedTabs, setVisitedTabs] = useState<Partial<Record<DockTabId, true>>>({});
  const [notebookFocus, setNotebookFocus] = useState(0);
  const [chromeBlocked, setChromeBlocked] = useState(false);
  const [suppressInitialFactSync, setSuppressInitialFactSync] = useState(false);
  const [activeQuiz, setActiveQuiz] = useState<ActiveQuizSession | null>(null);
  const [quizLoading, setQuizLoading] = useState(false);
  const [incomingDuel, setIncomingDuel] = useState<DuelPayload | null>(null);
  const [incomingRoomCode, setIncomingRoomCode] = useState<string | null>(null);
  const [incomingLeagueCode, setIncomingLeagueCode] = useState<string | null>(null);
  const [storyShareFact, setStoryShareFact] = useState<FactCardType | null>(null);
  const [activeDetailCard, setActiveDetailCard] = useState<{
    fact: FactCardType;
    resolvedGifUrl?: string | null;
  } | null>(null);
  const [maxSwipedCards, setMaxSwipedCards] = useState(0);
  const [manualPwaOpen, setManualPwaOpen] = useState(false);
  const [showPwaGuideModal, setShowPwaGuideModal] = useState(false);
  const [clientResetEpoch, setClientResetEpoch] = useState(0);

  const [shareModalData, setShareModalData] = useState<{
    results: boolean[];
    badgeCategory: CategoryId;
    earnedXp: number;
    elapsedSec: number;
    questionIds: string[];
    questionSnapshots?: ChallengeQuestionSnapshot[];
    duelConfig?: DuelChallengeConfig | null;
    quizMode?: ActiveQuizMode;
    quizDate?: string;
  } | null>(null);
  const [showWelcome, setShowWelcome] = useState(false);
  const [, setValuePropDismissed] = useState(true);
  const [ambientAccent, setAmbientAccent] = useState('#818CF8');
  const [authUser, setAuthUser] = useState<AuthUserDto | null>(null);
  const authUserRef = useRef<AuthUserDto | null>(null);
  authUserRef.current = authUser;
  const [authPromptOpen, setAuthPromptOpen] = useState(false);
  const [pendingMerge, setPendingMerge] = useState<{
    existingAccountSummary: AccountProgressSummary;
    guestSummary: AccountProgressSummary;
  } | null>(null);
  const [authNudgeOpen, setAuthNudgeOpen] = useState(false);
  const [authTrigger, setAuthTrigger] = useState<AuthTriggerSource | string>('manual');
  const [miniOnboardingDismissed, setMiniOnboardingDismissed] = useState(true);
  const [hasCardInteraction, setHasCardInteraction] = useState(false);
  const [clientHydrated, setClientHydrated] = useState(false);
  const guestSaveNudgeShownRef = useRef(false);
  const nicknameInteractedInShareRef = useRef(false);

  const handleFirstCardInteraction = useCallback(() => {
    setHasCardInteraction(true);
    persistMiniOnboardingDismissed();
    setMiniOnboardingDismissed(true);
  }, []);

  const dismissCardOverlays = useCallback(() => {
    setActiveDetailCard(null);
    setStoryShareFact(null);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('scrolly-close-card-overlays'));
    }
  }, []);

  const hydrateFactsByIds = useCallback(
    async (
      rawIds: string[],
      targetLang: FactProjectionLang = 'all',
      fields: 'full' | 'summary' = 'full'
    ): Promise<FactCardType[]> => {
      const uniqueIds = Array.from(new Set(rawIds.map((id) => id.trim()).filter(Boolean)));
      if (uniqueIds.length === 0) return [];

      const byId = new Map<string, FactCardType>();
      for (const f of allFactsRef.current) {
        byId.set(f.id, f);
      }
      for (const [id, cached] of hydratedFullFactsRef.current.entries()) {
        const prev = byId.get(id);
        byId.set(id, prev ? mergeFactCard(prev, cached) : cached);
      }

      const needsFetch = (id: string): boolean => {
        const current = byId.get(id);
        if (!current) return true;
        if (fields === 'full') {
          return !hasFullFactDetail(current, targetLang);
        }
        if (targetLang === 'all') {
          return !hasFactLocaleSummary(current, 'tr') || !hasFactLocaleSummary(current, 'en');
        }
        return !hasFactLocaleSummary(current, targetLang);
      };

      const missingIds = uniqueIds.filter(needsFetch);
      if (missingIds.length > 0) {
        const CHUNK_SIZE = 60;
        const fetchedAll: FactCardType[] = [];

        for (let i = 0; i < missingIds.length; i += CHUNK_SIZE) {
          const chunk = missingIds.slice(i, i + CHUNK_SIZE);
          const inflightKey = `${fields}:${targetLang}:${chunk.join(',')}`;
          let req = inFlightHydrationRef.current.get(inflightKey);
          if (!req) {
            req = fetchFactsByIdsFromApi(chunk, { fields, lang: targetLang })
              .then((res) => res ?? [])
              .finally(() => {
                inFlightHydrationRef.current.delete(inflightKey);
              });
            inFlightHydrationRef.current.set(inflightKey, req);
          }
          const chunkResult = await req;
          if (chunkResult.length > 0) {
            fetchedAll.push(...chunkResult);
          }
        }

        if (fetchedAll.length > 0) {
          const incomingById = new Map<string, FactCardType>();
          for (const item of fetchedAll) {
            const prev = byId.get(item.id);
            const mergedItem = prev ? mergeFactCard(prev, item) : item;
            byId.set(item.id, mergedItem);
            incomingById.set(item.id, mergedItem);
            if (fields === 'full') {
              hydratedFullFactsRef.current.set(item.id, mergedItem);
            }
          }

          const nextAll = mergeFactsById(allFactsRef.current, fetchedAll);
          allFactsRef.current = nextAll;

          if (isMountedRef.current) {
            setAllFacts(nextAll);
            setDeckFacts((prevDeck) => {
              let changed = false;
              const nextDeck = prevDeck.map((item) => {
                const updated = incomingById.get(item.id);
                if (!updated) return item;
                changed = true;
                return mergeFactCard(item, updated);
              });
              return changed ? nextDeck : prevDeck;
            });
            setActiveFact((prev) => {
              if (!prev) return prev;
              const updated = incomingById.get(prev.id);
              return updated ? mergeFactCard(prev, updated) : prev;
            });
            setSeedFact((prev) => {
              if (!prev) return prev;
              const updated = incomingById.get(prev.id);
              return updated ? mergeFactCard(prev, updated) : prev;
            });
            setActiveDetailCard((prev) => {
              if (!prev) return prev;
              const updated = incomingById.get(prev.fact.id);
              return updated ? { ...prev, fact: mergeFactCard(prev.fact, updated) } : prev;
            });
          }
        }
      }

      return uniqueIds
        .map((id) => byId.get(id))
        .filter((item): item is FactCardType => Boolean(item));
    },
    []
  );

  const ensureLoadedFactsForLocale = useCallback(
    async (nextLang: 'tr' | 'en') => {
      const currentDeck = deckFactsRef.current;
      const activeIdx = Math.max(0, activeSlideIndexRef.current);
      const priorityFacts = currentDeck.slice(Math.max(0, activeIdx - 2), activeIdx + 20);
      const priorityIds = priorityFacts
        .filter((f) => !hasFactLocaleSummary(f, nextLang))
        .map((f) => f.id);

      if (priorityIds.length > 0) {
        await hydrateFactsByIds(priorityIds, nextLang, 'summary');
      }

      const prioritySet = new Set(priorityIds);
      const remainingIds = allFactsRef.current
        .filter((f) => !prioritySet.has(f.id) && !hasFactLocaleSummary(f, nextLang))
        .map((f) => f.id);

      if (remainingIds.length > 0) {
        void hydrateFactsByIds(remainingIds, nextLang, 'summary');
      }
    },
    [hydrateFactsByIds]
  );

  const activeCardKey =
    activeSlide?.type === 'fact'
      ? `fact:${activeSlide.fact.id}`
      : activeSlide?.type === 'vocabulary'
        ? `vocab:${activeSlide.card.id}`
        : activeSlide
          ? activeSlide.key
          : activeFact
            ? `fact:${activeFact.id}`
            : null;
  const prevActiveCardRef = useRef<{ cardKey: string | null; category: CategoryFilter }>({
    cardKey: activeCardKey,
    category: activeCategory,
  });

  useEffect(() => {
    const prev = prevActiveCardRef.current;
    if (prev.cardKey !== activeCardKey || prev.category !== activeCategory) {
      prevActiveCardRef.current = { cardKey: activeCardKey, category: activeCategory };
      dismissCardOverlays();
    }
  }, [activeCardKey, activeCategory, dismissCardOverlays]);

  useEffect(() => {
    const onChromeBlock = (event: Event) => {
      const detail = (event as CustomEvent<{ open?: boolean }>).detail;
      setChromeBlocked(Boolean(detail?.open));
    };
    window.addEventListener('scrolly-chrome-block', onChromeBlock as EventListener);
    return () => window.removeEventListener('scrolly-chrome-block', onChromeBlock as EventListener);
  }, []);

  useEffect(() => {
    if (!activeDetailCard) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.key !== ' ') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(target.tagName) ||
          target.closest('button, a, input, textarea, select, [role="button"]'))
      ) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      setActiveDetailCard(null);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [activeDetailCard]);

  // Resolve local state + ?tab= / ?category= / ?vocab= / ?fact= / ?room= synchronously before first paint
  useIsomorphicLayoutEffect(() => {
    const loaded = loadUserMemory();
    let urlQueryLang: string | null = null;
    if (typeof window !== 'undefined') {
      urlQueryLang = new URLSearchParams(window.location.search).get('lang');
      const normalizedUrlLang = normalizeEnabledLanguage(urlQueryLang);
      const cookieLang = readLanguageCookie();
      if (normalizedUrlLang === 'en' || normalizedUrlLang === 'tr') {
        loaded.lang = normalizedUrlLang;
        saveUserMemory(loaded);
      } else if (normalizedUrlLang) {
        loaded.lang = 'en';
        saveUserMemory(loaded);
      } else if (initialLang === 'en' && cookieLang !== 'tr') {
        loaded.lang = 'en';
        saveUserMemory(loaded);
      } else if (cookieLang) {
        loaded.lang = cookieLang;
        saveUserMemory(loaded);
      } else if (!window.localStorage.getItem('merak_user_state_v1')) {
        loaded.lang = initialLang;
      }
    }
    setMemory(loaded);
    const seededSaved = seedSavedFactsIfUnset(loaded.favoriteIds);
    setSavedIds(seededSaved.length > 0 ? seededSaved : loadSavedFactIds());
    setSavedVocabWords(loadSavedVocabNotebook().map((entry) => entry.word.toLowerCase()));
    setMiniOnboardingDismissed(readMiniOnboardingDismissed());
    setValuePropDismissed(readValuePropDismissed());
    hasHydratedRef.current = true;
    const storedPrefs = readStoredLanguagePreferences(resolvedInitialUiLang);
    const cookieUiLang = readUiLanguageCookie();
    const resolvedClientUiLang: EnabledLanguageCode =
      normalizeEnabledLanguage(urlQueryLang) ??
      cookieUiLang ??
      (initialLang === 'en' && storedPrefs.uiLang === 'tr'
        ? 'en'
        : storedPrefs.uiLang ?? (loaded.lang as EnabledLanguageCode));
    const alignedNativeLang = resolvedClientUiLang;
    const alignedTargetLang =
      storedPrefs.targetLang === resolvedClientUiLang
        ? getDefaultTargetLang(resolvedClientUiLang)
        : storedPrefs.targetLang;
    setUiLang(resolvedClientUiLang);
    setUiStrings(getSyncUiStrings(resolvedClientUiLang));
    setNativeLang(alignedNativeLang);
    setTargetLang(alignedTargetLang);
    setCefrLevel(storedPrefs.cefrLevel);
    syncDocumentTheme(loaded, resolvedClientUiLang);

    let requestedCategory: CategoryFilter | null = null;
    let requestedFactSlug: string | null = null;
    let requestedVocabId: string | null = null;
    let duelParam: string | null = null;
    let roomCodeCandidate: string | null = null;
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
        setIncomingLeagueCode(leagueParam);
      }

      if (roomParam && isShortRoomCode(roomParam)) {
        roomCodeCandidate = normalizeRoomCode(roomParam);
      } else if (duelParam && isShortRoomCode(duelParam)) {
        roomCodeCandidate = normalizeRoomCode(duelParam);
      }
      if (roomCodeCandidate) {
        setIncomingRoomCode(roomCodeCandidate);
        setIncomingDuel(null);
        setActiveQuiz(null);
      }

      requestedFactSlugRef.current =
        requestedCategory === 'vocabulary' || requestedVocabId ? null : requestedFactSlug;

      if (resolvedTab) {
        setActiveTab(resolvedTab);
        setShowWelcome(false);
      }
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
      requestedVocabIdRef.current = requestedVocabId;
      setActiveCategory('vocabulary');
      setDeckFacts([]);
      setActiveFact(null);
      const vocabBase =
        initialVocabulary && initialVocabulary.length > 0
          ? initialVocabulary
          : [];
      const targetIdx =
        requestedVocabId && vocabBase.length > 0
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
        .filter((fact): fact is FactCardType => Boolean(fact));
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
    setClientHydrated(true);
  }, [initialFacts, initialVocabulary, initialLang]);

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

    const applyFactBatch = (incoming: FactCardType[]) => {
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
          .filter((fact): fact is FactCardType => Boolean(fact));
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
        // User has already swiped down: preserve cards up to activeSlideIndexRef and rebuild unseen tail
        setDeckFacts((prevDeck) => {
          const category = activeCategoryRef.current;
          const pinnedPrefix = prevDeck.slice(0, activeSlideIndexRef.current + 1);
          const pinnedIds = new Set(pinnedPrefix.map((f) => f.id));
          const { tokenSet } = buildSeenLookup(currentMem.seenIds);
          const remainingPool = merged.filter(
            (f) =>
              !pinnedIds.has(f.id) &&
              (category === 'all' || f.category === category)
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
      // If a deep-linked ?fact= slug is missing from initial SSR slice, immediately resolve bundled local pool in parallel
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
      const activeApiLang: 'tr' | 'en' = uiLangRef.current === 'tr' ? 'tr' : 'en';
      let workingPool: FactCardType[] | undefined;
      let loadedAnyPage = false;
      let offset = initialFacts.length;

      if (activeApiLang !== initialLang && initialFacts.length > 0) {
        void hydrateFactsByIds(
          initialFacts.map((f) => f.id),
          activeApiLang,
          'summary'
        );
      }

      for (let page = 0; page < MAX_PAGES && !cancelled; page += 1) {
        const limit = page === 0 ? FIRST_PAGE_LIMIT : PAGE_SIZE;
        const pageRes = await fetchPaginatedFactsFromApi({
          offset,
          limit,
          fields: 'summary',
          lang: activeApiLang,
          includeVocabulary: false,
        });
        if (!pageRes || pageRes.facts.length === 0 || cancelled) {
          break;
        }
        if (!loadedAnyPage) {
          loadedAnyPage = true;
          setUsingLocalFallback(false);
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
          // Local bundled fallback pool on API outage or rate limit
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
        setIncomingRoomCode(directRoomCode);
        setIncomingDuel(null);
        setActiveQuiz(null);
        setActiveTab('duel');
        setShowWelcome(false);
      } else if (duelParam) {
        const [{ decodeDuelPayload }, { resolveFactsByIds }] = await Promise.all([
          import('@/utils/duelCodec'),
          import('@/utils/duelLobby'),
        ]);
        const decoded = decodeDuelPayload(duelParam);
        if (decoded && decoded.cardIds.length > 0) {
          // Legacy base64 duel URL fallback: opens lobby without auto-starting
          const resolved = resolveFactsByIds(activePool, decoded.cardIds);
          const cardIds =
            resolved.length > 0 ? resolved.map((f) => f.id) : decoded.cardIds;
          setIncomingDuel({
            ...decoded,
            cardIds,
          });
          setActiveQuiz(null);
          setActiveTab('duel');
          setShowWelcome(false);
        }
      } else if (openQuizParam === 'daily') {
        const { pickSeededFacts } = await import('@/utils/seededRandom');
        const quizDate = linkedQuizDate || getTodayDateString();
        const dailyFacts = pickSeededFacts(activePool, 5, `daily-${quizDate}`);
        const hydratedDaily = await hydrateFactsByIds(
          dailyFacts.map((f) => f.id),
          'all',
          'full'
        );
        const resolvedDaily = hydratedDaily.length > 0 ? hydratedDaily : dailyFacts;
        setActiveQuiz({
          key: `daily-url-${quizDate}-${Date.now()}`,
          mode: 'daily',
          questions: resolvedDaily.map((fact) => ({ fact })),
          quizDate,
        });
        setActiveTab('quiz');
      }
    };

    const hydrateRemoteProfile = async () => {
      try {
        const sessionRes = await fetchSession();
        if (cancelled) return;
        if (sessionRes.authenticated && sessionRes.user) {
          setPendingMerge(null);
          const user = sessionRes.user;
          setAuthUser(user);
          skipNextProfileSyncRef.current = true;
          setMemory((prev) => hydrateLocalMemoryFromAuthUser(prev, user, 'keep_existing'));
          setSavedIds(loadSavedFactIds());
          setSavedVocabWords(loadSavedVocabNotebook().map((entry) => entry.word.toLowerCase()));
          setLikedRevision((prev) => prev + 1);
          return;
        }
        if (
          sessionRes.pendingMergeChoice &&
          sessionRes.existingAccountSummary &&
          sessionRes.guestSummary
        ) {
          setPendingMerge({
            existingAccountSummary: sessionRes.existingAccountSummary,
            guestSummary: sessionRes.guestSummary,
          });
          setAuthPromptOpen(true);
          setAuthNudgeOpen(false);
        }

        const remote = await fetchProfileFromApi();
        if (cancelled) return;
        if (remote) {
          const remoteLang = remote as RemoteProfileWithLang;
          const mergedRemoteFavs = Array.from(
            new Set([
              ...(Array.isArray(remote.favoriteIds) ? remote.favoriteIds : []),
              ...memoryRef.current.favoriteIds,
            ])
          );
          const mergedFromRemote = mergeRemoteProfileIntoMemory(memoryRef.current, remote);
          setMemory((prev) =>
            userTouchedLangPrefsRef.current ? { ...mergedFromRemote, lang: prev.lang } : mergedFromRemote
          );
          if (mergedRemoteFavs.length > 0) {
            const seededRemote = seedSavedFactsIfUnset(mergedRemoteFavs);
            setSavedIds(seededRemote.length > 0 ? seededRemote : loadSavedFactIds());
          }
          if (!userTouchedLangPrefsRef.current) {
            const nextRemoteUi = normalizeEnabledLanguage(remoteLang.uiLang);
            const nextRemoteNative = normalizeEnabledLanguage(remoteLang.nativeLang);
            const nextRemoteTarget = normalizeEnabledLanguage(remoteLang.activeTargetLang);
            if (nextRemoteUi || nextRemoteNative || nextRemoteTarget) {
              const currentPrefs = readStoredLanguagePreferences(uiLangRef.current);
              const mergedPrefs: LanguagePairSelection = {
                uiLang: nextRemoteUi ?? currentPrefs.uiLang,
                nativeLang: nextRemoteNative ?? nextRemoteUi ?? currentPrefs.nativeLang,
                targetLang: nextRemoteTarget ?? currentPrefs.targetLang,
                cefrLevel: currentPrefs.cefrLevel,
              };
              writeStoredLanguagePreferences(mergedPrefs, { syncProfile: false });
              setUiLang(mergedPrefs.uiLang);
              setUiStrings(getSyncUiStrings(mergedPrefs.uiLang));
              setNativeLang(mergedPrefs.nativeLang);
              setTargetLang(mergedPrefs.targetLang);
              if (typeof document !== 'undefined') {
                document.documentElement.lang = mergedPrefs.uiLang;
                document.documentElement.dir = getUiDirection(mergedPrefs.uiLang);
              }
            }
          }
        } else {
          const cur = loadUserMemory();
          void syncProfileToApi({
            username: cur.nickname,
            xp: cur.xp,
            weeklyXp: cur.weeklyXp,
            dailyBestScore: cur.dailyBestScore,
            lastDailyQuizDate: cur.lastDailyQuizDate,
            streak: cur.streakDays,
            lastVisitDate: cur.lastVisitDate,
            seenIds: cur.seenIds,
            favoriteIds: cur.favoriteIds,
            likedIds: loadLikedFactIds(),
            vocabNotebook: loadSavedVocabNotebook(),
            categoryWeights: cur.categoryWeights,
            categoryAccuracy: cur.categoryAccuracy,
            badges: cur.badges,
          });
        }
      } finally {
        if (!cancelled) {
          profileHydratedRef.current = true;
        }
      }
    };

    void hydratePaginatedFeed();
    void hydrateRemoteProfile();

    return () => {
      cancelled = true;
    };
  }, [initialFacts]);

  const showToast = useCallback((text: string) => {
    const cleanText = text.trim();
    if (!cleanText) return;
    if (celebrationOpenRef.current) {
      pendingToastRef.current = cleanText;
      return;
    }
    setToastMessage(cleanText);
    if (toastTimeoutRef.current) {
      clearTimeout(toastTimeoutRef.current);
    }
    toastTimeoutRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimeoutRef.current) {
        clearTimeout(toastTimeoutRef.current);
      }
      if (toastFlushTimerRef.current) {
        clearTimeout(toastFlushTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const bumpLikes = () => setLikedRevision((prev) => prev + 1);
    const syncSaved = () => setSavedIds(loadSavedFactIds());
    const syncVocab = () =>
      setSavedVocabWords(loadSavedVocabNotebook().map((entry) => entry.word.toLowerCase()));
    const onScrollyToast = (event: Event) => {
      const text = (event as CustomEvent<{ text?: string }>).detail?.text;
      if (typeof text === 'string' && text.trim()) {
        showToast(text);
      }
    };
    const onCelebrationOpen = (event: Event) => {
      const open = Boolean((event as CustomEvent<{ open?: boolean }>).detail?.open);
      celebrationOpenRef.current = open;
      if (open) {
        if (toastTimeoutRef.current) {
          clearTimeout(toastTimeoutRef.current);
          toastTimeoutRef.current = null;
        }
        if (toastFlushTimerRef.current) {
          clearTimeout(toastFlushTimerRef.current);
          toastFlushTimerRef.current = null;
        }
        setToastMessage(null);
      } else if (pendingToastRef.current) {
        const nextToast = pendingToastRef.current;
        pendingToastRef.current = null;
        if (toastFlushTimerRef.current) {
          clearTimeout(toastFlushTimerRef.current);
        }
        toastFlushTimerRef.current = setTimeout(() => {
          toastFlushTimerRef.current = null;
          if (!celebrationOpenRef.current) {
            showToast(nextToast);
          } else {
            pendingToastRef.current = nextToast;
          }
        }, 280);
      }
    };

    const onOpenAuth = (event: Event) => {
      const trigger = (event as CustomEvent<{ trigger?: string }>).detail?.trigger || 'manual';
      setAuthTrigger(trigger);
      setAuthNudgeOpen(false);
      setAuthPromptOpen(true);
    };
    const onAuthChanged = (event: Event) => {
      const detail = (event as CustomEvent<AuthChangedEventDetail>).detail;
      const nextUser = detail?.user ?? null;
      setAuthUser(nextUser);
      if (!nextUser) {
        setAuthNudgeOpen(false);
        if (detail?.loggedOut) {
          skipNextProfileSyncRef.current = true;
          setMemory(detail.freshMemory ?? loadUserMemory());
          setSavedIds([]);
          setSavedVocabWords([]);
          setLockedFactIds({});
          setLikedRevision((prev) => prev + 1);
        }
      }
    };

    window.addEventListener('scrolly-liked-facts-updated', bumpLikes);
    window.addEventListener(SAVED_FACTS_UPDATED_EVENT, syncSaved);
    window.addEventListener('scrolly-vocab-updated', syncVocab);
    window.addEventListener('scrolly-toast', onScrollyToast as EventListener);
    window.addEventListener('scrolly-celebration-open', onCelebrationOpen as EventListener);
    window.addEventListener(OPEN_AUTH_EVENT, onOpenAuth as EventListener);
    window.addEventListener(AUTH_CHANGED_EVENT, onAuthChanged as EventListener);
    return () => {
      window.removeEventListener('scrolly-liked-facts-updated', bumpLikes);
      window.removeEventListener(SAVED_FACTS_UPDATED_EVENT, syncSaved);
      window.removeEventListener('scrolly-vocab-updated', syncVocab);
      window.removeEventListener('scrolly-toast', onScrollyToast as EventListener);
      window.removeEventListener('scrolly-celebration-open', onCelebrationOpen as EventListener);
      window.removeEventListener(OPEN_AUTH_EVENT, onOpenAuth as EventListener);
      window.removeEventListener(AUTH_CHANGED_EVENT, onAuthChanged as EventListener);
    };
  }, [showToast]);

  useEffect(() => {
    if (!hasHydratedRef.current || !profileHydratedRef.current) return;
    if (skipNextProfileSyncRef.current) {
      skipNextProfileSyncRef.current = false;
      return;
    }
    const hasActivity =
      memory.xp > 0 ||
      memory.seenIds.length > 0 ||
      memory.favoriteIds.length > 0 ||
      savedIds.length > 0 ||
      savedVocabWords.length > 0 ||
      likedRevision > 0 ||
      memory.streakDays > 0 ||
      Boolean(authUserRef.current);
    if (!hasActivity) return;

    const activeSlug = seedFact?.slug || seedFact?.en?.slug || seedFact?.tr?.slug || seedFact?.id || 'profile';
    const syncTimer = setTimeout(() => {
      void trackEvent(
        activeSlug,
        seedFact?.category || 'general',
        'profile_sync',
        { xp: memory.xp, streak: memory.streakDays },
        { xp: memory.xp, streak: memory.streakDays, username: memory.nickname }
      );
      void syncProfileToApi({
        username: memory.nickname,
        xp: memory.xp,
        weeklyXp: memory.weeklyXp,
        dailyBestScore: memory.dailyBestScore,
        lastDailyQuizDate: memory.lastDailyQuizDate,
        streak: memory.streakDays,
        lastVisitDate: memory.lastVisitDate,
        seenIds: memory.seenIds,
        favoriteIds: memory.favoriteIds,
        likedIds: loadLikedFactIds(),
        vocabNotebook: loadSavedVocabNotebook(),
        categoryWeights: memory.categoryWeights,
        categoryAccuracy: memory.categoryAccuracy,
        badges: memory.badges,
      });
      void syncLanguageProfileFields({
        uiLang,
        nativeLang,
        activeTargetLang: targetLang,
        learningLangs: [targetLang],
      });
    }, 450);

    return () => clearTimeout(syncTimer);
  }, [
    memory.xp,
    memory.weeklyXp,
    memory.dailyBestScore,
    memory.lastDailyQuizDate,
    memory.streakDays,
    memory.lastVisitDate,
    memory.nickname,
    memory.seenIds,
    memory.favoriteIds,
    memory.categoryWeights,
    memory.categoryAccuracy,
    memory.badges,
    savedIds,
    savedVocabWords,
    likedRevision,
    seedFact,
    uiLang,
    nativeLang,
    targetLang,
  ]);

  const loadUiStringsForLang = useCallback(async (nextUi: EnabledLanguageCode) => {
    setUiStrings(getSyncUiStrings(nextUi));
    try {
      const res = await fetch(`/api/i18n/${encodeURIComponent(nextUi)}`, {
        cache: 'force-cache',
      });
      if (res.ok) {
        const json = (await res.json()) as {
          ok?: boolean;
          strings?: Partial<Record<string, string>>;
        };
        if (json.ok && json.strings) {
          const merged = await loadUiStrings(nextUi, json.strings);
          if (uiLangRef.current === nextUi) {
            setUiStrings(merged);
          }
          return;
        }
      }
    } catch {
      // Fallback to local bundle dictionary
    }
    const localStrings = await loadUiStrings(nextUi).catch(() => getSyncUiStrings(nextUi));
    if (uiLangRef.current === nextUi) {
      setUiStrings(localStrings);
    }
  }, []);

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
                void fetchVocabForPair(pairNative, pairTarget, pairCefr, true, pollAttempt + 1);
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
    if (!hasHydratedRef.current) return;
    if (uiLang !== 'tr' && uiLang !== 'en') {
      void loadUiStringsForLang(uiLang);
    }
    if (
      targetLang !== 'en' ||
      nativeLang !== 'tr' ||
      cefrLevel !== 'ALL' ||
      activeCategory === 'vocabulary' ||
      Boolean(requestedVocabIdRef.current)
    ) {
      void fetchVocabForPair(nativeLang, targetLang, cefrLevel);
    }
  }, [uiLang, nativeLang, targetLang, cefrLevel, activeCategory, loadUiStringsForLang, fetchVocabForPair]);

  // Idle-prefetch full detail & quiz fields for the active card so flips and DesktopFeedSideRail are instant
  useEffect(() => {
    if (!activeFact?.id) return;
    const targetLang: 'tr' | 'en' = uiLang === 'tr' ? 'tr' : 'en';
    if (hasFullFactDetail(activeFact, targetLang)) return;

    let cancelled = false;
    const factId = activeFact.id;
    const run = () => {
      if (cancelled) return;
      void hydrateFactsByIds([factId], targetLang, 'full');
    };

    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      const idleId = window.requestIdleCallback(run, { timeout: 1200 });
      return () => {
        cancelled = true;
        window.cancelIdleCallback(idleId);
      };
    }

    const timer = setTimeout(run, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeFact, uiLang, hydrateFactsByIds]);

  useEffect(() => {
    const onExternalLangPrefs = (event: Event) => {
      const detail = (event as CustomEvent<LanguagePairSelection>).detail;
      if (!detail) return;
      userTouchedLangPrefsRef.current = true;
      const nextTarget =
        detail.targetLang === detail.uiLang
          ? getDefaultTargetLang(detail.uiLang)
          : detail.targetLang;
      uiLangRef.current = detail.uiLang;
      setUiLang(detail.uiLang);
      setUiStrings(getSyncUiStrings(detail.uiLang));
      setNativeLang(detail.uiLang);
      setTargetLang(nextTarget);
      setCefrLevel(detail.cefrLevel);
      const nextBaseLang: Language = detail.uiLang === 'tr' ? 'tr' : 'en';
      writeLanguageCookie(nextBaseLang);
      setMemory((prev) => {
        if (prev.lang === nextBaseLang) return prev;
        const updated = {
          ...prev,
          lang: nextBaseLang,
          nickname: localizeDisplayNickname(prev.nickname, nextBaseLang),
        };
        saveUserMemory(updated);
        return updated;
      });
      if (typeof document !== 'undefined') {
        document.documentElement.lang = detail.uiLang;
        document.documentElement.dir = getUiDirection(detail.uiLang);
      }
      if (typeof window !== 'undefined') {
        const path = window.location.pathname;
        if (path === '/' || path === '/en' || path === '/en/') {
          const nextUrl = new URL(window.location.href);
          nextUrl.searchParams.delete('fact');
          if (detail.uiLang === 'en') {
            nextUrl.pathname = '/en';
            nextUrl.searchParams.delete('lang');
          } else if (detail.uiLang === 'tr') {
            nextUrl.pathname = '/';
            nextUrl.searchParams.delete('lang');
          } else {
            nextUrl.pathname = '/';
            nextUrl.searchParams.set('lang', detail.uiLang);
          }
          const nextHref = `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`;
          const curHref = `${window.location.pathname}${window.location.search}${window.location.hash}`;
          if (nextHref !== curHref) {
            window.history.replaceState(window.history.state, '', nextHref);
          }
        }
      }
      void loadUiStringsForLang(detail.uiLang);
      void ensureLoadedFactsForLocale(nextBaseLang);
    };
    window.addEventListener(LANGUAGE_PREFS_CHANGED_EVENT, onExternalLangPrefs as EventListener);
    return () => {
      window.removeEventListener(LANGUAGE_PREFS_CHANGED_EVENT, onExternalLangPrefs as EventListener);
    };
  }, [loadUiStringsForLang, ensureLoadedFactsForLocale]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!hasHydratedRef.current) return;
    const expectedBaseLang: Language = uiLang === 'tr' ? 'tr' : 'en';
    setMemory((prev) => {
      if (prev.lang === expectedBaseLang) return prev;
      const updated = {
        ...prev,
        lang: expectedBaseLang,
        nickname: localizeDisplayNickname(prev.nickname, expectedBaseLang),
      };
      saveUserMemory(updated);
      return updated;
    });
  }, [uiLang]);

  useIsomorphicLayoutEffect(() => {
    const theme = {
      darkMode: memory.darkMode,
      themeCustomized: memory.themeCustomized,
      appearance: memory.appearance,
    };
    syncDocumentTheme(theme, uiLang);
    if (theme.appearance !== 'system' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      syncDocumentTheme({ ...theme, darkMode: media.matches }, uiLang);
      setMemory((prev) => {
        if (prev.appearance !== 'system' || prev.darkMode === media.matches) return prev;
        return { ...prev, darkMode: media.matches };
      });
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [memory.appearance, memory.darkMode, memory.themeCustomized, uiLang]);

  const lang: Language = memory.lang;
  const soundEnabled = memory.soundEnabled;
  const topCategory = getTopCategory(memory.categoryWeights);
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

  const isExploreTranslationActive =
    (activeTab === 'explore' || activeTab === 'language') &&
    !activeQuiz &&
    !shareModalData &&
    !showPwaGuideModal;

  const isQuizDailyTranslationActive =
    activeTab === 'quiz' && !activeQuiz && !shareModalData && !showPwaGuideModal;

  // Immediate + lookahead (active + next 2 cards, detail modal, or daily triple) /api/facts/translate
  useEffect(() => {
    if (uiLang === 'tr' || uiLang === 'en') return;
    if (!isExploreTranslationActive && !isQuizDailyTranslationActive && !activeDetailCard) {
      return;
    }

    const now = Date.now();
    if (now < translateCooldownUntilRef.current) return;

    const candidates: FactCardType[] = [];
    const pushCandidate = (fact?: FactCardType | null) => {
      if (!fact) return;
      if (!candidates.some((item) => item.id === fact.id)) {
        candidates.push(fact);
      }
    };

    if (activeDetailCard?.fact) {
      pushCandidate(activeDetailCard.fact);
    }

    if (isExploreTranslationActive) {
      pushCandidate(activeFact);
      const activeDeckIdx = activeFact
        ? deckFacts.findIndex((item) => item.id === activeFact.id)
        : -1;
      if (activeDeckIdx >= 0) {
        for (const lookaheadFact of deckFacts.slice(activeDeckIdx + 1, activeDeckIdx + 3)) {
          pushCandidate(lookaheadFact);
        }
      } else {
        const startIdx = Math.max(0, exploreSlideIndex);
        for (const lookaheadFact of deckFacts.slice(startIdx, startIdx + 3)) {
          pushCandidate(lookaheadFact);
        }
      }
    }

    if (isQuizDailyTranslationActive) {
      for (const dailyFact of dailyTripleData.facts) {
        pushCandidate(dailyFact);
      }
    }

    const requestLang = uiLang;
    const missing = candidates
      .filter((fact) => {
        const key = `${fact.id}::${requestLang}`;
        if (isValidFactTranslation(fact.translations?.[requestLang])) return false;
        if (isValidFactTranslation(factTranslations[key])) return false;
        if (inFlightTranslateRef.current.has(key)) return false;
        const retryAt = failedTranslateUntilRef.current.get(key) ?? 0;
        if (now < retryAt) return false;
        return true;
      })
      .slice(0, 3);

    if (missing.length === 0) return;

    const queuedKeys = missing.map((fact) => `${fact.id}::${requestLang}`);
    for (const key of queuedKeys) {
      inFlightTranslateRef.current.add(key);
    }
    setTranslatingFactKeys((prev) => {
      const next = { ...prev };
      for (const key of queuedKeys) {
        next[key] = true;
      }
      return next;
    });

    const translateSingle = async (targetFact: FactCardType, cacheKey: string) => {
      try {
        const slug = targetFact.slug || targetFact.en?.slug || targetFact.tr?.slug || targetFact.id;
        const res = await fetch('/api/facts/translate', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ slug, targetLang: requestLang }),
        });
        if (res.status === 429 || res.status === 503) {
          const retryAfterHeader = Number(res.headers.get('Retry-After') || '30');
          const backoffMs =
            Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
              ? Math.min(60_000, Math.max(10_000, retryAfterHeader * 1000))
              : 30_000;
          translateCooldownUntilRef.current = Date.now() + backoffMs;
          return;
        }
        if (!res.ok) {
          const attempts = translateRetryCountRef.current.get(cacheKey) ?? 0;
          if (attempts < 1) {
            translateRetryCountRef.current.set(cacheKey, attempts + 1);
            failedTranslateUntilRef.current.set(cacheKey, Date.now() + 950);
            setTimeout(() => {
              if (isMountedRef.current) setTranslateRetryTick((t) => t + 1);
            }, 1000);
          } else {
            failedTranslateUntilRef.current.set(cacheKey, Date.now() + 15_000);
          }
          return;
        }
        const json = (await res.json()) as {
          ok?: boolean;
          translation?: Partial<LocalizedContent>;
        };
        if (json.ok && isValidFactTranslation(json.translation)) {
          failedTranslateUntilRef.current.delete(cacheKey);
          translateRetryCountRef.current.delete(cacheKey);
          if (isMountedRef.current) {
            setFactTranslations((prev) => ({
              ...prev,
              [cacheKey]: json.translation!,
            }));
          }
        } else {
          const attempts = translateRetryCountRef.current.get(cacheKey) ?? 0;
          if (attempts < 1) {
            translateRetryCountRef.current.set(cacheKey, attempts + 1);
            failedTranslateUntilRef.current.set(cacheKey, Date.now() + 950);
            setTimeout(() => {
              if (isMountedRef.current) setTranslateRetryTick((t) => t + 1);
            }, 1000);
          } else {
            failedTranslateUntilRef.current.set(cacheKey, Date.now() + 15_000);
          }
        }
      } catch {
        const attempts = translateRetryCountRef.current.get(cacheKey) ?? 0;
        if (attempts < 1) {
          translateRetryCountRef.current.set(cacheKey, attempts + 1);
          failedTranslateUntilRef.current.set(cacheKey, Date.now() + 950);
          setTimeout(() => {
            if (isMountedRef.current) setTranslateRetryTick((t) => t + 1);
          }, 1000);
        } else {
          failedTranslateUntilRef.current.set(cacheKey, Date.now() + 15_000);
        }
      } finally {
        inFlightTranslateRef.current.delete(cacheKey);
        if (isMountedRef.current) {
          setTranslatingFactKeys((prev) => {
            if (!prev[cacheKey]) return prev;
            const next = { ...prev };
            delete next[cacheKey];
            return next;
          });
        }
      }
    };

    missing.forEach((targetFact, idx) => {
      const cacheKey = `${targetFact.id}::${requestLang}`;
      if (idx === 0) {
        void translateSingle(targetFact, cacheKey);
      } else {
        setTimeout(() => {
          if (!isMountedRef.current || uiLangRef.current !== requestLang) {
            inFlightTranslateRef.current.delete(cacheKey);
            if (isMountedRef.current) {
              setTranslatingFactKeys((prev) => {
                if (!prev[cacheKey]) return prev;
                const next = { ...prev };
                delete next[cacheKey];
                return next;
              });
            }
            return;
          }
          void translateSingle(targetFact, cacheKey);
        }, idx * 150);
      }
    });
  }, [
    uiLang,
    exploreSlideIndex,
    activeFact,
    deckFacts,
    activeDetailCard,
    dailyTripleData.facts,
    isExploreTranslationActive,
    isQuizDailyTranslationActive,
    factTranslations,
    translateRetryTick,
  ]);
  const dailyCompleted =
    Boolean(memory.lastDailyQuizDate) && memory.lastDailyQuizDate === getTodayDateString();
  const showQuizDot = memory.cardsSinceLastQuiz >= 5 || !dailyCompleted;

  const syncHomeLanguageUrl = (nextUi: EnabledLanguageCode) => {
    if (typeof window === 'undefined') return;
    const path = window.location.pathname;
    const onHomePath = path === '/' || path === '/en' || path === '/en/';
    if (!onHomePath) return;
    const url = new URL(window.location.href);
    url.searchParams.delete('fact');
    if (nextUi === 'en') {
      url.pathname = '/en';
      url.searchParams.delete('lang');
    } else if (nextUi === 'tr') {
      url.pathname = '/';
      url.searchParams.delete('lang');
    } else {
      url.pathname = '/';
      url.searchParams.set('lang', nextUi);
    }
    if (activeCategoryRef.current === 'vocabulary' && activeSlide?.type === 'vocabulary') {
      url.searchParams.set('category', 'vocabulary');
      url.searchParams.set('vocab', activeSlide.card.id);
    }
    const nextHref = `${url.pathname}${url.search}${url.hash}`;
    const currentHref = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextHref !== currentHref) {
      window.history.replaceState(window.history.state, '', nextHref);
    }
  };

  const handleChangeLang = (nextLang: Language) => {
    userTouchedLangPrefsRef.current = true;
    vibrateTap(12);
    playPop(soundEnabled);
    uiLangRef.current = nextLang;
    writeLanguageCookie(nextLang);
    writeUiLanguageCookie(nextLang);
    setUiLang(nextLang);
    setUiStrings(getSyncUiStrings(nextLang));
    void loadUiStringsForLang(nextLang);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = nextLang === 'en' ? 'en' : 'tr';
      document.documentElement.dir = 'ltr';
    }
    setNativeLang(nextLang);
    if (targetLang === nextLang) {
      setTargetLang(getDefaultTargetLang(nextLang));
    }
    setMemory((prev) => {
      const updated = {
        ...prev,
        lang: nextLang,
        nickname: localizeDisplayNickname(prev.nickname, nextLang),
      };
      saveUserMemory(updated);
      return updated;
    });
    syncHomeLanguageUrl(nextLang);
    void ensureLoadedFactsForLocale(nextLang);
    if (activeDetailCard?.fact) {
      void hydrateFactsByIds([activeDetailCard.fact.id], nextLang, 'full');
    }
  };

  const handleChangeUiLang = (nextUi: EnabledLanguageCode) => {
    userTouchedLangPrefsRef.current = true;
    vibrateTap(10);
    playPop(soundEnabled);
    uiLangRef.current = nextUi;
    writeUiLanguageCookie(nextUi);
    setUiLang(nextUi);
    setUiStrings(getSyncUiStrings(nextUi));
    if (typeof document !== 'undefined') {
      document.documentElement.lang = nextUi;
      document.documentElement.dir = getUiDirection(nextUi);
    }
    setNativeLang(nextUi);
    if (targetLang === nextUi) {
      setTargetLang(getDefaultTargetLang(nextUi));
    }
    void loadUiStringsForLang(nextUi);
    if (nextUi === 'tr' || nextUi === 'en') {
      handleChangeLang(nextUi);
      return;
    }
    const baseLang: Language = 'en';
    writeLanguageCookie(baseLang);
    setMemory((prev) => {
      if (prev.lang === baseLang) return prev;
      const updated = {
        ...prev,
        lang: baseLang,
        nickname: localizeDisplayNickname(prev.nickname, baseLang),
      };
      saveUserMemory(updated);
      return updated;
    });
    syncHomeLanguageUrl(nextUi);
  };

  const handleChangeLanguagePair = (next: LanguagePairSelection) => {
    userTouchedLangPrefsRef.current = true;
    const nextTarget =
      next.targetLang === next.uiLang ? getDefaultTargetLang(next.uiLang) : next.targetLang;
    setNativeLang(next.uiLang);
    setTargetLang(nextTarget);
    setCefrLevel(next.cefrLevel);
    if (
      next.cefrLevel === 'ALL' ||
      next.cefrLevel === 'A1' ||
      next.cefrLevel === 'A2' ||
      next.cefrLevel === 'B1' ||
      next.cefrLevel === 'B2' ||
      next.cefrLevel === 'C1' ||
      next.cefrLevel === 'C2'
    ) {
      setVocabLevelFilter(next.cefrLevel === 'ALL' ? 'all' : next.cefrLevel);
    }
    void fetchVocabForPair(next.uiLang, nextTarget, next.cefrLevel, true);
    if (next.uiLang !== uiLangRef.current) {
      handleChangeUiLang(next.uiLang);
    }
  };

  const handleToggleDarkMode = () => {
    vibrateTap(12);
    playPop(soundEnabled);
    const prefersDark =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches;
    const currentDark = resolveDocumentDark(memoryRef.current, prefersDark);
    const nextDark = !currentDark;
    applyDocumentThemeSync(nextDark);
    setMemory((prev) => {
      const updated = applyAppearance(prev, nextDark ? 'dark' : 'light', nextDark);
      saveUserMemory(updated);
      return updated;
    });
  };

  const handleToggleSound = () => {
    vibrateTap(12);
    setMemory((prev) => {
      const nextSound = !prev.soundEnabled;
      const updated = { ...prev, soundEnabled: nextSound };
      saveUserMemory(updated);
      if (nextSound) playPop(true);
      return updated;
    });
  };

  useEffect(() => {
    const onTheme = () => handleToggleDarkMode();
    const onAppearance = (event: Event) => {
      const mode = (event as CustomEvent<AppearanceMode>).detail;
      if (mode !== 'light' && mode !== 'dark' && mode !== 'system') return;
      const prefersDark =
        typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;
      const nextDark = resolveDocumentDark(
        { ...memoryRef.current, appearance: mode, themeCustomized: true },
        prefersDark,
      );
      applyDocumentThemeSync(nextDark);
      setMemory((prev) => {
        const updated = applyAppearance(prev, mode, prefersDark);
        saveUserMemory(updated);
        return updated;
      });
    };
    const onCookie = (event: Event) => {
      const choice = (event as CustomEvent<'granted' | 'denied'>).detail;
      if (choice !== 'granted' && choice !== 'denied') return;
      applyGoogleConsentChoice(choice);
      setMemory((prev) => {
        const updated = { ...prev, cookieAccepted: true };
        saveUserMemory(updated);
        return updated;
      });
    };
    const onSound = () => handleToggleSound();
    const onDuel = () => {
      setActiveQuiz(null);
      setActiveTab('duel');
    };
    window.addEventListener('scrolly-toggle-theme', onTheme);
    window.addEventListener('scrolly-set-appearance', onAppearance as EventListener);
    window.addEventListener('scrolly-set-cookie', onCookie as EventListener);
    window.addEventListener('scrolly-toggle-sound', onSound);
    window.addEventListener('scrolly-open-duel', onDuel);
    return () => {
      window.removeEventListener('scrolly-toggle-theme', onTheme);
      window.removeEventListener('scrolly-set-appearance', onAppearance as EventListener);
      window.removeEventListener('scrolly-set-cookie', onCookie as EventListener);
      window.removeEventListener('scrolly-toggle-sound', onSound);
      window.removeEventListener('scrolly-open-duel', onDuel);
    };
  }, [handleToggleDarkMode, handleToggleSound]);

  const triggerGuestAuthNudge = useCallback((source: AuthTriggerSource) => {
    if (authUserRef.current || getCachedAuthUserEmail()) return;
    if (isAuthNudgeCoolingDown()) return;
    setAuthTrigger(source);
    setAuthNudgeOpen(true);
  }, []);

  const handleSelectCategory = (cat: CategoryFilter) => {
    vibrateTap(12);
    playPop(soundEnabled);
    setActiveDetailCard(null);
    setShowPwaGuideModal(false);
    restoredFeedSessionRef.current = null;
    requestedFactSlugRef.current = null;
    setSuppressInitialFactSync(false);
    activeCategoryRef.current = cat;
    activeSlideIndexRef.current = 0;
    setExploreSlideIndex(0);
    setActiveCategory(cat);
    setActiveTab((prev) => (prev === 'language' ? 'explore' : prev));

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

    const prevMem = memoryRef.current;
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
        const activeApiLang: 'tr' | 'en' = uiLangRef.current === 'tr' ? 'tr' : 'en';
        void fetchPaginatedFactsFromApi({
          offset: 0,
          limit: 60,
          category: cat,
          fields: 'summary',
          lang: activeApiLang,
          includeVocabulary: false,
        }).then((res) => {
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
  };

  const handleDwellRead = useCallback((fact: FactCardType) => {
    setSeedFact(fact);
    setMemory((prev) => recordCardRead(prev, fact.id, fact.category));
  }, []);

  const handleOpenQuizHub = useCallback(() => {
    vibrateTap(12);
    playPop(soundEnabled);
    setActiveQuiz(null);
    setActiveTab('quiz');
  }, [soundEnabled]);

  const handleFlipCard = useCallback(
    (fact: FactCardType) => {
      setSeedFact(fact);
      vibrateFlip(12);
      playWhoosh(soundEnabled);
      setMemory((prev) => boostCategoryWeight(prev, fact.category, 1));
      const targetLang: 'tr' | 'en' = uiLangRef.current === 'tr' ? 'tr' : 'en';
      void hydrateFactsByIds([fact.id], targetLang, 'full');
    },
    [soundEnabled, hydrateFactsByIds]
  );

  const handleGuessLocked = useCallback((factId: string) => {
    handleFirstCardInteraction();
    setLockedFactIds((prev) => (prev[factId] ? prev : { ...prev, [factId]: true }));
  }, [handleFirstCardInteraction]);

  const handleGuessReward = useCallback(
    (xpAmount: number, accurate: boolean, category?: CategoryId, accuracyPct?: number) => {
      vibrateTap(12);
      if (accurate) {
        playDing(soundEnabled);
        if (xpAmount >= 20 && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent(GUESS_CORRECT_EVENT, { detail: { xp: xpAmount } }));
        }
      } else {
        playPop(soundEnabled);
      }
      setMemory((prev) =>
        category
          ? recordCategoryGuessAccuracy(
              prev,
              category,
              accuracyPct ?? (accurate ? 100 : 0),
              xpAmount
            )
          : addUserXp(prev, xpAmount)
      );
    },
    [soundEnabled]
  );

  const handleOpenStoryShare = useCallback(
    (fact: FactCardType) => {
      vibrateSheet(12);
      playPop(soundEnabled);
      setStoryShareFact(fact);
    },
    [soundEnabled]
  );

  const handleDoubleTapLike = useCallback(
    (fact: FactCardType) => {
      // Like feedback only: never auto-save / favorite. Liked IDs live in likedFacts localStorage.
      setSeedFact(fact);
      vibrateDoubleTap(12);
      playPopDing(soundEnabled);
    },
    [soundEnabled]
  );

  const handleToggleFavorite = useCallback(
    (fact: FactCardType) => {
      setSeedFact(fact);
      vibrateDoubleTap(12);
      playPopDing(soundEnabled);

      const wasSaved =
        isFactSaved(fact.id) || memoryRef.current.favoriteIds.includes(fact.id);
      let nextSaved: boolean;
      if (wasSaved && !isFactSaved(fact.id)) {
        removeSavedFact(fact.id);
        nextSaved = false;
      } else {
        nextSaved = toggleSavedFact(fact.id);
      }
      setSavedIds(loadSavedFactIds());

      const factSlug = fact.slug || fact.en?.slug || fact.tr?.slug || fact.id;
      void trackEvent(factSlug, fact.category, nextSaved ? 'save' : 'unsave', {
        item_type: 'fact',
      });

      setMemory((prev) => {
        const inMemoryFavs = prev.favoriteIds.includes(fact.id);
        if (inMemoryFavs === nextSaved) return prev;
        return toggleFavoriteFact(prev, fact.id, fact.category);
      });

      showToast(
        nextSaved
          ? lang === 'tr'
            ? 'Kaydedilenlere eklendi'
            : 'Added to Saved Facts'
          : lang === 'tr'
            ? 'Kaydedilenlerden çıkarıldı'
            : 'Removed from Saved Facts'
      );

      if (nextSaved && !guestSaveNudgeShownRef.current) {
        guestSaveNudgeShownRef.current = true;
        triggerGuestAuthNudge('save');
      }
    },
    [soundEnabled, lang, showToast, triggerGuestAuthNudge]
  );

  const handleOpenDuelFromCard = useCallback(
    (fact: FactCardType) => {
      setSeedFact(fact);
      vibrateSheet(12);
      playPop(soundEnabled);
      setIncomingDuel(null);
      setIncomingRoomCode(null);
      setActiveTab('duel');
    },
    [soundEnabled]
  );

  const handleOpenDailyTriple = useCallback(() => {
    vibrateTap(12);
    playPop(soundEnabled);
    dismissCardOverlays();
    setShowWelcome(false);
    setActiveQuiz(null);
    setIncomingDuel(null);
    setActiveTab('quiz');
    if (typeof window !== 'undefined') {
      try {
        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.delete('level');
        nextUrl.searchParams.delete('category');
        nextUrl.searchParams.delete('vocab');
        nextUrl.searchParams.delete('fact');
        nextUrl.searchParams.set('tab', 'quiz');
        nextUrl.searchParams.set('mode', 'daily');
        window.history.replaceState(
          window.history.state,
          '',
          `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`
        );
      } catch {
        // Ignore history API errors in restricted webviews
      }
      requestAnimationFrame(() => {
        document
          .getElementById('daily-triple-section')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }, [dismissCardOverlays, soundEnabled]);

  const handleStartQuizMode = (choice: QuizModeChoice) => {
    vibrateTap(12);
    setActiveTab('quiz');
    setQuizLoading(true);
    const pool = allFactsRef.current;
    const recentIds = memory.recentFiveIds;
    const seed = seedFact;
    const vocabAlreadyLoaded = mergedVocabulary;
    void (async () => {
      try {
        const seeded = await import('@/utils/seededRandom');
        if (choice === 'daily') {
          const quizDate = getTodayDateString();
          const dailyFacts = seeded.pickSeededFacts(pool, 5, `daily-${quizDate}`);
          const hydratedDaily = await hydrateFactsByIds(
            dailyFacts.map((f) => f.id),
            'all',
            'full'
          );
          const resolvedDaily = hydratedDaily.length > 0 ? hydratedDaily : dailyFacts;
          setActiveQuiz({
            key: `daily-${quizDate}-${Date.now()}`,
            mode: 'daily',
            questions: resolvedDaily.map((fact) => ({ fact })),
            quizDate,
          });
          return;
        }
        if (choice === 'weekly') {
          const weeklyFacts = seeded.pickSeededFacts(pool, 10, seeded.getWeeklySeedKey());
          const hydratedWeekly = await hydrateFactsByIds(
            weeklyFacts.map((f) => f.id),
            'all',
            'full'
          );
          const resolvedWeekly = hydratedWeekly.length > 0 ? hydratedWeekly : weeklyFacts;
          setActiveQuiz({
            key: `weekly-${Date.now()}`,
            mode: 'weekly',
            questions: resolvedWeekly.map((fact) => ({ fact })),
          });
          return;
        }
        if (choice === 'vocabulary') {
          let vocabPool = vocabAlreadyLoaded;
          if (vocabPool.length === 0) {
            try {
              const params = new URLSearchParams({
                nativeLang,
                targetLang,
                cefr: cefrLevel,
                limit: '60',
              });
              const res = await fetch(`/api/vocab?${params.toString()}`);
              if (res.ok) {
                const json = (await res.json()) as { ok?: boolean; cards?: VocabularyCard[] };
                if (json.ok && Array.isArray(json.cards) && json.cards.length > 0) {
                  vocabPool = json.cards;
                  setDbVocabulary((prev) => [...json.cards!, ...prev]);
                }
              }
            } catch {
              // Fall back to bundled vocabulary cards below
            }
          }
          if (vocabPool.length === 0) {
            vocabPool = getVocabularyFacts();
          }
          const pickedVocab = seeded.pickSeededFacts(
            vocabPool,
            5,
            `${seeded.getDailySeedKey()}-vocab-${Date.now()}`
          );
          setActiveQuiz({
            key: `vocabulary-${Date.now()}`,
            mode: 'vocabulary',
            questions: pickedVocab.map((card) => ({
              fact: vocabCardToFactCard(card, vocabPool),
            })),
          });
          return;
        }
        const candidateIds: string[] = [];
        const seenCandidate = new Set<string>();
        const pushCandidateId = (id?: string) => {
          if (!id || seenCandidate.has(id)) return;
          seenCandidate.add(id);
          candidateIds.push(id);
        };
        for (const id of recentIds) pushCandidateId(id);
        pushCandidateId(seed?.id);
        if (seed?.category) {
          for (const f of pool) {
            if (f.category === seed.category) {
              pushCandidateId(f.id);
              if (candidateIds.length >= 10) break;
            }
          }
        }
        for (const f of pool) {
          pushCandidateId(f.id);
          if (candidateIds.length >= 12) break;
        }
        const hydratedCandidates = await hydrateFactsByIds(candidateIds, 'all', 'full');
        const hydratedSeed = seed
          ? hydratedCandidates.find((f) => f.id === seed.id) ?? seed
          : undefined;
        const { generateMemoryQuizFromRecent } = await import('@/utils/recommendation');
        const memQuestions = generateMemoryQuizFromRecent(
          recentIds,
          hydratedCandidates.length > 0 ? hydratedCandidates : pool,
          hydratedSeed
        );
        setActiveQuiz({
          key: `memory-${Date.now()}`,
          mode: 'memory',
          questions: memQuestions,
        });
      } finally {
        setQuizLoading(false);
      }
    })();
  };
  const startQuizModeRef = useRef(handleStartQuizMode);
  startQuizModeRef.current = handleStartQuizMode;

  useEffect(() => {
    const onReplay = (event: Event) => {
      const mode = (event as CustomEvent<{ quizMode?: string }>).detail?.quizMode;
      setShareModalData(null);
      if (mode === 'duel') {
        setActiveQuiz(null);
        setActiveTab('duel');
        return;
      }
      const choice: QuizModeChoice =
        mode === 'daily' || mode === 'weekly' || mode === 'vocabulary' || mode === 'memory'
          ? mode
          : 'memory';
      startQuizModeRef.current(choice);
    };
    const onOpenTab = (event: Event) => {
      const detail = (event as CustomEvent<{ tab?: string; section?: string }>).detail;
      if (detail?.tab !== 'diploma') return;
      if (detail.section === 'vocab') setNotebookFocus((current) => current + 1);
      setActiveQuiz(null);
      setActiveDetailCard(null);
      setStoryShareFact(null);
      setShareModalData(null);
      setActiveTab('diploma');
    };
    window.addEventListener('scrolly-quiz-replay', onReplay);
    window.addEventListener('scrolly-open-tab', onOpenTab);
    return () => {
      window.removeEventListener('scrolly-quiz-replay', onReplay);
      window.removeEventListener('scrolly-open-tab', onOpenTab);
    };
  }, []);

  const handleStartDuel = (config: DuelChallengeConfig) => {
    vibrateTap(12);
    setIncomingDuel(null);
    setActiveTab('duel');
    setQuizLoading(true);
    const activePool = allFactsRef.current;
    const questionCount = Math.max(1, config.questionCount || config.factIds.length || 5);
    void (async () => {
      try {
        const { resolveFactsByIds } = await import('@/utils/duelLobby');
        let duelFacts = resolveFactsByIds(activePool, config.factIds);
        if (duelFacts.length < questionCount) {
          for (const candidate of activePool) {
            if (!duelFacts.some((f) => f.id === candidate.id)) duelFacts.push(candidate);
            if (duelFacts.length >= questionCount) break;
          }
        }
        duelFacts = duelFacts.slice(0, questionCount);
        const hydratedDuel = await hydrateFactsByIds(
          duelFacts.map((f) => f.id),
          'all',
          'full'
        );
        const resolvedDuel = hydratedDuel.length > 0 ? hydratedDuel : duelFacts;

        setActiveQuiz({
          key: `duel-${config.duelId || Date.now()}`,
          mode: 'duel',
          questions: resolvedDuel.map((fact) => ({ fact })),
          duelConfig: config,
        });
      } finally {
        setQuizLoading(false);
      }
    })();
  };

  const handleQuizComplete = (
    results: boolean[],
    sourceCategories: string[],
    earnedXp: number,
    elapsedSec: number,
    usedQuestionIds: string[],
    usedSnapshots?: ChallengeQuestionSnapshot[],
    alreadyAwardedStepXp = 0,
    selectedOptionIndices?: (number | null)[]
  ) => {
    vibrateSuccess();

    const finishedSession = activeQuiz;
    const quizMode = finishedSession?.mode ?? 'memory';
    const storageQuizMode: 'memory' | 'daily' | 'weekly' | 'duel' =
      quizMode === 'vocabulary' ? 'memory' : quizMode;
    const duelConfig = finishedSession?.duelConfig ?? null;
    const isRealServerDuel = Boolean(
      duelConfig?.duelId && isShortRoomCode(duelConfig.duelId) && !duelConfig.isBotPractice
    );
    const isDuelWin =
      duelConfig && !isRealServerDuel ? earnedXp > duelConfig.targetScore : false;

    const categoryCounts: Record<string, number> = {};
    sourceCategories.forEach((c) => {
      categoryCounts[c] = (categoryCounts[c] ?? 0) + 1;
    });
    const bestQuizCategory =
      (Object.keys(categoryCounts).sort(
        (a, b) => categoryCounts[b] - categoryCounts[a]
      )[0] as CategoryId | undefined) ??
      topCategory ??
      seedFact.category;

    const currentMem = memoryRef.current;
    const oldTier = getLeagueInfo(currentMem.xp, lang).id;
    const totalBonusXp = earnedXp + (isDuelWin ? 150 : 0);
    const remainingXpToAdd = Math.max(0, totalBonusXp - Math.max(0, alreadyAwardedStepXp));
    const updated = completeMemoryQuiz(
      currentMem,
      bestQuizCategory,
      remainingXpToAdd,
      storageQuizMode,
      results,
      sourceCategories,
      totalBonusXp
    );
    const newTier = getLeagueInfo(updated.xp, lang).id;

    if (isDuelWin || newTier !== oldTier) {
      playLeagueCelebration(soundEnabled);
    } else {
      playCelebration(soundEnabled);
    }

    setMemory(updated);

    const scorePayload = {
      playerId: updated.playerId,
      nickname: updated.nickname,
      quizMode: storageQuizMode,
      score: totalBonusXp,
      durationSec: elapsedSec,
      correctCount: results.filter(Boolean).length,
      questionCount: results.length,
      answers: results,
    };
    void import('@/utils/supabaseLeaderboard').then(({ submitQuizScoreToLeaderboard }) => {
      submitQuizScoreToLeaderboard(scorePayload);
    });

    const duelPlayerId = duelConfig?.myPlayerId || updated.playerId;
    const duelRoomId = duelConfig?.duelId;
    if (isRealServerDuel && duelRoomId) {
      void import('@/utils/duelLobby').then(({ completeScrollaRoom }) => {
        void completeScrollaRoom(duelRoomId, duelPlayerId, totalBonusXp, {
          elapsedSec,
          selectedOptionIndices,
          lang,
        });
      });
    }

    const fallbackSnapshots: ChallengeQuestionSnapshot[] =
      usedSnapshots && usedSnapshots.length > 0
        ? usedSnapshots
        : (finishedSession?.questions ?? []).map((item) => {
            const tr = item.fact.tr ?? item.fact.en;
            const en = item.fact.en ?? item.fact.tr;
            return {
              id: item.fact.id,
              category: item.fact.category,
              emoji: item.fact.emoji,
              ...(item.fact.sourceName ? { sourceName: item.fact.sourceName } : {}),
              tr: {
                title: tr?.title ?? '',
                ...(tr?.tag ? { tag: tr.tag } : {}),
                factText: tr?.factText ?? '',
                ...(tr?.deepDiveDetail ? { deepDiveDetail: tr.deepDiveDetail } : {}),
                ...(tr?.sourceHint ? { sourceHint: tr.sourceHint } : {}),
                ...(tr?.sourceName ? { sourceName: tr.sourceName } : {}),
                quiz: tr?.quiz ?? en?.quiz,
              },
              en: {
                title: en?.title ?? '',
                ...(en?.tag ? { tag: en.tag } : {}),
                factText: en?.factText ?? '',
                ...(en?.deepDiveDetail ? { deepDiveDetail: en.deepDiveDetail } : {}),
                ...(en?.sourceHint ? { sourceHint: en.sourceHint } : {}),
                ...(en?.sourceName ? { sourceName: en.sourceName } : {}),
                quiz: en?.quiz ?? tr?.quiz,
              },
            };
          });

    nicknameInteractedInShareRef.current = false;
    setActiveQuiz(null);
    setShareModalData({
      results,
      badgeCategory: bestQuizCategory,
      earnedXp: totalBonusXp,
      elapsedSec,
      questionIds: usedQuestionIds,
      questionSnapshots: fallbackSnapshots,
      duelConfig,
      quizMode: finishedSession?.mode,
      quizDate: finishedSession?.quizDate,
    });
  };

  const refreshExploreDeck = useCallback((shuffle = true) => {
    restoredFeedSessionRef.current = null;
    const refreshed = buildPersonalizedDeck(
      allFactsRef.current,
      activeCategoryRef.current,
      memoryRef.current.seenIds,
      memoryRef.current.categoryWeights,
      shuffle
    );
    setDeckFacts(refreshed);
    if (refreshed[0]) setSeedFact(refreshed[0]);
    activeSlideIndexRef.current = 0;
    setExploreSlideIndex(0);
    persistFeedSession(activeCategoryRef.current, refreshed, 0);
    requestAnimationFrame(() => feedRef.current?.scrollToTop());
  }, []);

  const handleDockSelectTab = (tab: DockTabId) => {
    vibrateTap(12);
    playPop(soundEnabled);
    const hadSubPage = Boolean(
      activeDetailCard || storyShareFact || shareModalData || showPwaGuideModal
    );
    dismissCardOverlays();
    setShowPwaGuideModal(false);
    setShareModalData(null);

    if (tab === 'explore' || tab === 'language') {
      const nextCategory = tab === 'language' ? 'vocabulary' : 'all';
      const alreadyExploring =
        activeTab === tab &&
        activeCategoryRef.current === nextCategory &&
        !activeQuiz &&
        !hadSubPage;
      setActiveQuiz(null);
      setIncomingDuel(null);
      if (typeof window !== 'undefined') {
        try {
          const currentUrl = new URL(window.location.href);
          currentUrl.searchParams.delete('tab');
          currentUrl.searchParams.delete('mode');
          const nextUrl = `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`;
          const prevUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
          if (nextUrl !== prevUrl) {
            window.history.replaceState(window.history.state, '', nextUrl);
          }
        } catch {
          // Ignore history API errors in restricted webviews
        }
      }
      setActiveTab(tab);
      if (activeCategoryRef.current !== nextCategory) {
        handleSelectCategory(nextCategory);
      } else if (alreadyExploring && tab === 'explore') {
        refreshExploreDeck(true);
      }
      return;
    }

    if (tab === 'diploma') setNotebookFocus(0);
    if (tab === 'duel') {
      setShowWelcome(false);
    }
    if (tab !== 'duel') setIncomingDuel(null);
    if (tab !== 'quiz' && tab !== 'duel') setActiveQuiz(null);
    if (tab === 'quiz') setActiveQuiz(null);
    if (typeof window !== 'undefined') {
      try {
        const currentUrl = new URL(window.location.href);
        currentUrl.searchParams.delete('level');
        currentUrl.searchParams.delete('category');
        currentUrl.searchParams.delete('vocab');
        currentUrl.searchParams.delete('fact');
        if (tab !== 'quiz') {
          currentUrl.searchParams.delete('mode');
        }
        const nextUrl = `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`;
        const prevUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
        if (nextUrl !== prevUrl) {
          window.history.replaceState(window.history.state, '', nextUrl);
        }
      } catch {
        // Ignore history API errors in restricted webviews
      }
    }
    setActiveTab(tab);

    // Floating auth card only on Profile / Leaderboard tops (never covers duel chrome)
    if ((tab === 'leaderboard' || tab === 'diploma') && memoryRef.current.xp > 0) {
      triggerGuestAuthNudge(tab === 'diploma' ? 'profile' : 'leaderboard');
    } else {
      setAuthNudgeOpen(false);
    }
  };

  const closeOverlayToExplore = () => {
    vibrateTap(12);
    playPop(soundEnabled);
    dismissCardOverlays();
    setShowPwaGuideModal(false);
    setShareModalData(null);
    setIncomingDuel(null);
    setIncomingRoomCode(null);
    setActiveQuiz(null);
    setActiveTab('explore');
  };

  const handleToggleNotifications = async () => {
    if (typeof window !== 'undefined' && 'Notification' in window && !memory.notificationsEnabled) {
      try {
        await Notification.requestPermission();
      } catch {
        // Ignore browser notification permission rejection
      }
    }
    setMemory((prev) => toggleUserNotifications(prev));
  };

  const handleResetMemory = () => {
    skipNextProfileSyncRef.current = true;

    // Wipe every client-side progress bucket Reset Memory is documented to clear.
    clearSeenSlugsStorage();
    clearFeedSession();
    clearSavedFacts();
    clearLikedFacts();
    clearVocabNotebook();
    clearPwaDismissed();
    clearWelcomeDismissed();
    clearNicknameAsked();
    clearValuePropDismissed();
    clearAuthNudgeDismissed();
    clearMiniOnboardingDismissed();
    clearCelebrationFlags();
    try {
      window.localStorage.removeItem(DIAGRAM_INTERACTED_STORAGE_KEY);
      window.sessionStorage.removeItem('scrolly_vocab_quiz_state_v1');
    } catch {
      // Ignore private-mode storage failures
    }
    const { previousDeviceId } = resetTelemetryClientState();

    const fresh = resetUserMemory();
    void import('@/utils/duelLobby').then(({ clearScrollaPlayerId, getOrCreateScrollaPlayerId }) => {
      clearScrollaPlayerId();
      getOrCreateScrollaPlayerId(fresh.playerId);
    });

    setMemory(fresh);
    setMiniOnboardingDismissed(false);
    setHasCardInteraction(false);
    setValuePropDismissed(false);
    setAuthNudgeOpen(false);
    setSavedIds([]);
    setSavedVocabWords([]);
    setLikedRevision((prev) => prev + 1);
    setClientResetEpoch((prev) => prev + 1);
    setLockedFactIds({});
    setMaxSwipedCards(0);
    setIncomingDuel(null);
    setIncomingRoomCode(null);
    setActiveQuiz(null);
    setShareModalData(null);
    setStoryShareFact(null);
    setActiveDetailCard(null);
    setManualPwaOpen(false);
    setShowPwaGuideModal(false);
    setShowWelcome(false);
    restoredFeedSessionRef.current = null;
    activeCategoryRef.current = 'all';
    activeSlideIndexRef.current = 0;
    setExploreSlideIndex(0);
    setActiveCategory('all');
    setActiveTab('explore');
    const cleanDeck = buildPersonalizedDeck(allFactsRef.current, 'all', [], fresh.categoryWeights, true);
    setDeckFacts(cleanDeck);
    persistFeedSession('all', cleanDeck, 0);
    if (cleanDeck[0]) {
      setSeedFact(cleanDeck[0]);
      setActiveFact(cleanDeck[0]);
    }
    feedRef.current?.scrollToTop();

    const zeroedProfile = {
      reset: true as const,
      username: fresh.nickname,
      xp: 0,
      weeklyXp: 0,
      dailyBestScore: 0,
      lastDailyQuizDate: '',
      streak: 0,
      lastVisitDate: fresh.lastVisitDate,
      seenIds: [] as string[],
      favoriteIds: [] as string[],
      likedIds: [] as string[],
      vocabNotebook: [],
      categoryWeights: fresh.categoryWeights,
      categoryAccuracy: fresh.categoryAccuracy,
      badges: [] as string[],
    };

    // Zero the previous device profile (if any), then persist the fresh anonymous id.
    if (previousDeviceId && previousDeviceId !== 'server') {
      void fetch('/api/profile', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId: previousDeviceId, ...zeroedProfile }),
        keepalive: true,
      }).catch(() => {
        // Best-effort remote wipe; local clear already succeeded.
      });
    }
    void syncProfileToApi(zeroedProfile);
  };

  const handleDeferredPromptChange = useCallback(
    (promptEvt: BeforeInstallPromptEvent | null) => {
      deferredPwaPromptRef.current = promptEvt;
    },
    []
  );

  const handleRequestPwaInstall = useCallback(() => {
    const activeLang = memoryRef.current.lang === 'en' ? 'en' : 'tr';
    if (checkIsStandalone()) {
      showToast(translations[activeLang].pwaAlreadyInstalledToast);
      return;
    }
    const promptEvt = deferredPwaPromptRef.current;
    if (promptEvt) {
      deferredPwaPromptRef.current = null;
      void promptEvt
        .prompt()
        .then(() => promptEvt.userChoice)
        .then((choice) => {
          if (choice.outcome !== 'accepted') {
            setShowPwaGuideModal(true);
          }
        })
        .catch(() => {
          setShowPwaGuideModal(true);
        });
      return;
    }
    setShowPwaGuideModal(true);
  }, [showToast]);

  const isExploreSubPageOpen = Boolean(shareModalData || showPwaGuideModal);
  const showExploreFeed = (activeTab === 'explore' || activeTab === 'language') && !activeQuiz && !isExploreSubPageOpen;
  const cookieBannerVisible =
    clientHydrated &&
    hasCardInteraction &&
    !memory.cookieAccepted &&
    activeTab === 'explore' &&
    !activeQuiz &&
    !showWelcome &&
    !isExploreSubPageOpen &&
    !chromeBlocked;

  // Keep URL query params cleanly synchronized with active tab & category state
  useEffect(() => {
    if (!hasHydratedRef.current || typeof window === 'undefined') return;
    try {
      const currentUrl = new URL(window.location.href);
      const before = `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`;

      if ((activeTab !== 'explore' && activeTab !== 'language') || activeQuiz) {
        const targetTabParam =
          activeTab === 'diploma'
            ? 'profile'
            : activeTab === 'explore' && activeQuiz
              ? 'quiz'
              : activeTab;
        currentUrl.searchParams.delete('fact');
        currentUrl.searchParams.delete('vocab');
        currentUrl.searchParams.delete('category');
        currentUrl.searchParams.set('tab', targetTabParam);
        if (targetTabParam === 'language') {
          currentUrl.searchParams.set('category', 'vocabulary');
          currentUrl.searchParams.delete('vocab');
        }
        if (targetTabParam !== 'duel') {
          currentUrl.searchParams.delete('room');
          currentUrl.searchParams.delete('duel');
        }
      } else {
        currentUrl.searchParams.delete('tab');
        currentUrl.searchParams.delete('room');
        currentUrl.searchParams.delete('duel');
        if (activeCategory === 'all') {
          currentUrl.searchParams.delete('category');
        } else {
          currentUrl.searchParams.set('category', activeCategory);
          if (activeCategory === 'vocabulary') {
            currentUrl.searchParams.delete('fact');
          }
        }
      }

      const after = `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`;
      if (after !== before) {
        window.history.replaceState(window.history.state, '', after);
      }
    } catch {
      // Ignore history API errors in restricted webviews
    }
  }, [activeTab, activeQuiz, activeCategory]);

  useEffect(() => {
    const onAmbient = (event: Event) => {
      const accent = (event as CustomEvent<{ accent?: string }>).detail?.accent;
      if (typeof accent === 'string' && accent.length > 0) setAmbientAccent(accent);
    };
    window.addEventListener('scrolly-ambient-accent', onAmbient as EventListener);
    return () => window.removeEventListener('scrolly-ambient-accent', onAmbient as EventListener);
  }, []);

  useEffect(() => {
    const onOpenPicker = () => {
      if (!chromeBlocked) setLangModalOpen((prev) => !prev);
    };
    window.addEventListener('scrolly-open-language-picker', onOpenPicker);
    return () => window.removeEventListener('scrolly-open-language-picker', onOpenPicker);
  }, [chromeBlocked]);

  useEffect(() => {
    if (chromeBlocked) setLangModalOpen(false);
  }, [chromeBlocked]);

  useEffect(() => {
    setVisitedTabs((prev) => (prev[activeTab] ? prev : { ...prev, [activeTab]: true }));
  }, [activeTab]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeTab, activeQuiz]);

  const prefersDarkMedia =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false;
  const isDark = hasHydratedRef.current
    ? resolveDocumentDark(
        {
          darkMode: memory.darkMode,
          themeCustomized: memory.themeCustomized,
          appearance: memory.appearance,
        },
        prefersDarkMedia
      )
    : false;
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

  useEffect(() => {
    const targetVocabId = requestedVocabIdRef.current;
    if (!targetVocabId || activeCategory !== 'vocabulary' || mergedVocabulary.length === 0) {
      return;
    }
    const targetIdx = mergedVocabulary.findIndex(
      (c) => c.id === targetVocabId || c.word.toLowerCase() === targetVocabId.toLowerCase()
    );
    requestedVocabIdRef.current = null;
    if (targetIdx >= 0) {
      activeSlideIndexRef.current = targetIdx;
      setExploreSlideIndex(targetIdx);
    }
  }, [activeCategory, mergedVocabulary]);

  const handleSelectRelatedFact = useCallback(
    (relatedFact: FactCardType) => {
      vibrateTap(10);
      playPop(soundEnabled);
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
    [soundEnabled]
  );

  const handleSeriesCompleted = useCallback(
    (_seriesKey: string, xpAwarded: number) => {
      setMemory((prev) => addUserXp(prev, xpAwarded, 'series'));
      playDing(soundEnabled);
      showToast(
        uiLangRef.current === 'tr'
          ? `Seri tamamlandı! +${xpAwarded} XP`
          : `Series complete! +${xpAwarded} XP`
      );
    },
    [showToast, soundEnabled]
  );
  const mergedSavedFactIds = useMemo(
    () => Array.from(new Set([...savedIds, ...memory.favoriteIds])),
    [savedIds, memory.favoriteIds]
  );
  const isCurrentSlideSaved = activeFact
    ? mergedSavedFactIds.includes(activeFact.id)
    : activeSlide?.type === 'vocabulary'
      ? savedVocabWords.includes(activeSlide.card.word.toLowerCase()) ||
        isVocabWordSaved(activeSlide.card.word)
      : false;
  const activeSlideId =
    activeFact?.id ?? (activeSlide?.type === 'vocabulary' ? activeSlide.card.id : null);
  const activeSlideLiked = activeSlideId
    ? likedRevision >= 0 && isFactLiked(activeSlideId)
    : false;
  const activeSlideLikesCount = activeFact
    ? typeof activeFact.likesCount === 'number'
      ? Math.max(0, activeFact.likesCount) + (activeSlideLiked ? 1 : 0)
      : (() => {
          let sum = 120;
          for (let i = 0; i < activeFact.id.length; i += 1) {
            sum += activeFact.id.charCodeAt(i) * 19;
          }
          return 400 + (sum % 890) + (activeSlideLiked ? 1 : 0);
        })()
    : activeSlide?.type === 'vocabulary'
      ? (() => {
          let sum = 140;
          for (let i = 0; i < activeSlide.card.id.length; i += 1) {
            sum += activeSlide.card.id.charCodeAt(i) * 17;
          }
          return 240 + (sum % 520) + (activeSlideLiked ? 1 : 0);
        })()
      : 0;

  return (
    <ErrorBoundary
      fallbackTitle={
        lang === 'tr' ? 'Keşif akışı geçici olarak yenilendi' : 'Discovery feed temporarily reset'
      }
      onReset={() => refreshExploreDeck(false)}
    >
      <div
        data-testid="reels-desktop-shell"
        data-theme={isDark ? 'dark' : 'light'}
        className={
          showExploreFeed
            ? 'relative flex h-[100dvh] w-full overflow-hidden select-none bg-cik-bg text-cik-text'
            : 'relative flex min-h-[100dvh] w-full bg-cik-bg text-cik-text'
        }
      >
        {showWelcome ? (
        <WelcomeExploreModal
          open
          lang={lang}
          initialNickname={memory.nickname}
          onStart={(chosenNickname) => {
            persistWelcomeDismissed();
            if (chosenNickname && chosenNickname.trim()) {
              const cleanNick = chosenNickname.trim().slice(0, 24);
              setMemory((prev) => updateUserNickname(prev, cleanNick));
              const cur = memoryRef.current;
              void syncProfileToApi({
                username: cleanNick,
                xp: cur.xp,
                weeklyXp: cur.weeklyXp,
                dailyBestScore: cur.dailyBestScore,
                lastDailyQuizDate: cur.lastDailyQuizDate,
                streak: cur.streakDays,
                lastVisitDate: cur.lastVisitDate,
                seenIds: cur.seenIds,
                favoriteIds: cur.favoriteIds,
                likedIds: loadLikedFactIds(),
                vocabNotebook: loadSavedVocabNotebook(),
                categoryWeights: cur.categoryWeights,
                categoryAccuracy: cur.categoryAccuracy,
                badges: cur.badges,
              });
            }
            setShowWelcome(false);
            vibrateTap(12);
            playPop(soundEnabled);
          }}
        />
        ) : null}

      <div
        data-testid="reels-desktop-grid"
        className="relative flex min-h-0 w-full min-w-0 flex-1"
      >
      <DesktopLeftNav
        activeTab={activeTab}
        activeRoute="home"
        lang={lang}
        uiLang={uiLang}
        uiStrings={uiStrings}
        darkMode={isDark}
        showQuizDot={showQuizDot}
        xp={memory.xp}
        streakDays={memory.streakDays}
        accountLabel={authUser?.nickname || memory.nickname || null}
        accountEmail={authUser?.email || null}
        onSelectTab={handleDockSelectTab}
        onToggleDarkMode={handleToggleDarkMode}
        onBindEmail={
          authUser
            ? undefined
            : () => {
                setAuthTrigger('manual');
                setAuthNudgeOpen(false);
                setAuthPromptOpen(true);
              }
        }
      />

      <a
        href="#feed-stage"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-toast focus:rounded-xl focus:bg-cik-cta focus:px-4 focus:py-2 focus:text-cik-on-cta"
      >
        {lang === 'tr' ? 'İçeriğe geç' : 'Skip to content'}
      </a>
      <main
        id="feed-stage"
        data-testid="reels-main-region"
        data-accent-ready={ambientAccent ? 'true' : 'false'}
        className={
          showExploreFeed
            ? 'relative z-10 flex h-full min-h-0 min-w-0 flex-1 flex-col bg-cik-bg'
            : 'relative z-10 flex min-h-[100dvh] min-w-0 flex-1 flex-col bg-cik-bg'
        }
      >
        <DeferredAdSense />
        <OfflineManager lang={lang} />

        {/* Mode A — Explore Reels Feed with External Top Header */}
        <div
          className={
            showExploreFeed ? 'flex h-full min-h-0 w-full flex-1 flex-col' : 'hidden'
          }
          aria-hidden={!showExploreFeed}
        >
          <ExploreTopHeader
            lang={lang}
            uiLang={uiLang}
            targetLang={targetLang}
            activeCategory={activeCategory}
            activeSuperGroup={activeSuperGroup}
            langModalOpen={langModalOpen}
            onCategoryDrawerOpenChange={setDesktopCategoryOpen}
            onSelectCategory={(cat) => {
              if (cat === 'all') {
                setActiveSuperGroup('all');
              } else {
                const owner = SUPER_GROUPS.find(
                  (g) => g.id !== 'all' && g.categories.includes(cat)
                );
                if (owner) setActiveSuperGroup(owner.id);
              }
              handleSelectCategory(cat);
              requestAnimationFrame(() => feedRef.current?.scrollToTop());
            }}
            onSelectSuperGroup={(group) => {
              setActiveSuperGroup(group);
              if (activeCategory !== 'all') {
                handleSelectCategory('all');
              }
              requestAnimationFrame(() => feedRef.current?.scrollToTop());
            }}
            onOpenLanguageModal={() => setLangModalOpen((prev) => !prev)}
            onOpenDailyTriple={handleOpenDailyTriple}
            onButtonPop={() => playPop(soundEnabled)}
          />

          <div className="flex min-h-0 flex-1 items-center justify-center md:px-4 md:pb-[5.25rem] md:pt-3 lg:px-6 lg:py-4">
            <div
              data-testid="reels-stage-row"
              className="relative z-10 flex h-full w-full items-stretch justify-center md:h-full md:max-h-[820px] lg:h-[calc(100vh-5.5rem)] lg:max-h-[780px] lg:flex-row lg:items-center lg:justify-center lg:gap-5 xl:gap-7"
            >
              <div
                data-testid="reels-phone-frame"
                className="stage-card relative z-10 flex h-[100dvh] w-full min-w-0 shrink-0 flex-col overflow-hidden bg-cik-bg text-cik-text md:h-full md:max-h-[820px] md:w-[540px] md:rounded-2xl md:border md:border-cik-line md:shadow-sm lg:h-[calc(100vh-5.5rem)] lg:max-h-[780px] lg:w-[400px] xl:w-[440px]"
              >
                <MiniOnboardingHint
                  visible={showExploreFeed && !showWelcome && !chromeBlocked && !miniOnboardingDismissed}
                  xp={memory.xp}
                  lang={lang}
                  darkMode={isDark}
                  cookieAccepted={memory.cookieAccepted}
                  onSelectCategory={handleSelectCategory}
                  onConsent={() => {
                    vibrateTap(12);
                    playPop(soundEnabled);
                    setMemory((prev) => {
                      const updated = { ...prev, cookieAccepted: true };
                      saveUserMemory(updated);
                      return updated;
                    });
                  }}
                  onDismiss={() => {
                    persistMiniOnboardingDismissed();
                    setMiniOnboardingDismissed(true);
                  }}
                />

                <PwaInstallPrompt
                  key={`pwa-${clientResetEpoch}`}
                  lang={lang}
                  swipedCount={maxSwipedCards}
                  forceOpen={manualPwaOpen}
                  autoPromptEnabled={showExploreFeed && !storyShareFact && !shareModalData && !showWelcome}
                  onCloseForceOpen={() => setManualPwaOpen(false)}
                  onOpenInstallGuide={() => setShowPwaGuideModal(true)}
                  onDeferredPromptChange={handleDeferredPromptChange}
                  onButtonPop={() => playPop(soundEnabled)}
                />

                <div className="perspective-1000 relative h-full min-h-0 w-full flex-1">
                  {(() => {
                    const isDetailFlipped = Boolean(activeDetailCard);
                    const rearDetailFact = activeDetailCard?.fact ?? activeFact;
                    const rearGifUrl =
                      activeDetailCard?.resolvedGifUrl ?? rearDetailFact?.gifUrl ?? null;
                    return (
                      <div
                        data-testid="card-3d-flipper"
                        data-flipped={isDetailFlipped ? 'true' : 'false'}
                        className="preserve-3d relative h-full w-full transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                        style={{
                          transform: isDetailFlipped ? 'rotateY(180deg)' : 'rotateY(0deg)',
                        }}
                      >
                        <div
                          className="backface-hidden absolute inset-0 h-full w-full overflow-hidden bg-cik-bg"
                          style={{ transform: 'rotateY(0deg) translateZ(1px)' }}
                          inert={isDetailFlipped ? true : undefined}
                          aria-hidden={isDetailFlipped || undefined}
                        >
                          <TikTokFeed
                            ref={feedRef}
                            deckFacts={deckFacts}
                            allFacts={allFacts}
                            seenIds={memory.seenIds}
                            lang={lang}
                            uiLang={uiLang}
                            nativeLang={nativeLang}
                            targetLang={targetLang}
                            cefrLevel={cefrLevel}
                            uiStrings={uiStrings}
                            factTranslations={factTranslations}
                            translatingFactKeys={translatingFactKeys}
                            darkMode={isDark}
                            soundEnabled={soundEnabled}
                            activeCategory={activeCategory}
                            activeSuperGroup={activeSuperGroup}
                            vocabLevelFilter={vocabLevelFilter}
                            favoriteIds={mergedSavedFactIds}
                            streakDays={memory.streakDays}
                            xp={memory.xp}
                            cardsSinceLastQuiz={memory.cardsSinceLastQuiz}
                            totalCardsViewed={Math.max(memory.totalSwipes, getTotalCardsViewed())}
                            cookieBannerVisible={cookieBannerVisible}
                            isExploreVisible={showExploreFeed && !showWelcome}
                            isOverlayOpen={
                              desktopCategoryOpen ||
                              langModalOpen ||
                              chromeBlocked ||
                              isDetailFlipped
                            }
                            suppressUrlSync={suppressInitialFactSync}
                            initialSlideIndex={exploreSlideIndex}
                            onSelectCategory={handleSelectCategory}
                            onChangeSuperGroup={setActiveSuperGroup}
                            onChangeVocabLevel={setVocabLevelFilter}
                            onOpenLanguageModal={() => setLangModalOpen((prev) => !prev)}
                            onChangeLang={handleChangeLang}
                            onChangeUiLang={handleChangeUiLang}
                            onChangeLanguagePair={handleChangeLanguagePair}
                            onToggleDarkMode={handleToggleDarkMode}
                            onToggleSound={handleToggleSound}
                            onCardExpand={handleFirstCardInteraction}
                            onFlipCard={handleFlipCard}
                            onBeforeSlideNavigate={dismissCardOverlays}
                            onOpenDetail={(fact, resolvedGifUrl) => {
                              setActiveDetailCard({ fact, resolvedGifUrl });
                              const targetLang: 'tr' | 'en' = uiLangRef.current === 'tr' ? 'tr' : 'en';
                              void hydrateFactsByIds([fact.id], targetLang, 'full');
                            }}
                            onDoubleTapLike={handleDoubleTapLike}
                            onDwellRead={handleDwellRead}
                            onMarkFactSeen={(fact) => {
                              setMemory((prev) => markFactIdSeen(prev, fact.id));
                            }}
                            onOpenDuelFromCard={handleOpenDuelFromCard}
                            onOpenStoryShare={handleOpenStoryShare}
                            onOpenShareVocab={(card) =>
                              handleOpenStoryShare(
                                vocabCardToFactCard(
                                  card,
                                  mergedVocabulary.length > 0 ? mergedVocabulary : getVocabularyFacts()
                                )
                              )
                            }
                            onGuessReward={handleGuessReward}
                            onGuessLocked={handleGuessLocked}
                            lockedFactIds={lockedFactIds}
                            vocabularyCards={mergedVocabulary}
                            clilVocabPool={clilVocabPool}
                            vocabLoading={vocabLoading}
                            onRetryVocab={() =>
                              void fetchVocabForPair(nativeLang, targetLang, cefrLevel, true, 0)
                            }
                            onToggleFavorite={handleToggleFavorite}
                            onOpenQuizHub={handleOpenQuizHub}
                            onOpenDailyTriple={handleOpenDailyTriple}
                            onButtonPop={() => playPop(soundEnabled)}
                            onSlideIndexChange={(idx) => {
                              activeSlideIndexRef.current = idx;
                              setExploreSlideIndex(idx);
                              setMaxSwipedCards((prev) => Math.max(prev, idx));
                              if (idx > 0) {
                                handleFirstCardInteraction();
                              }
                              persistFeedSession(activeCategoryRef.current, deckFactsRef.current, idx);
                            }}
                            onActiveFactChange={setActiveFact}
                            onActiveSlideChange={setActiveSlide}
                            onEarnXp={(xpAmount) => {
                              setMemory((prev) => addUserXp(prev, xpAmount, 'vocab'));
                            }}
                            onSuccessSound={() => playDing(soundEnabled)}
                            onWrongSound={() => playWrong(soundEnabled)}
                            onSelectRelatedFact={handleSelectRelatedFact}
                            onSeriesCompleted={handleSeriesCompleted}
                          />
                        </div>

                        <div
                          data-testid={isDetailFlipped ? 'detail-modal-backdrop' : 'detail-back-stage'}
                          className="backface-hidden absolute inset-0 flex h-full w-full flex-col overflow-hidden bg-cik-bg text-cik-text outline-none ring-0 focus:outline-none focus:ring-0 focus-visible:outline-none"
                          style={{ transform: 'rotateY(180deg) translateZ(1px)' }}
                          inert={!isDetailFlipped ? true : undefined}
                          aria-hidden={!isDetailFlipped || undefined}
                        >
                          {rearDetailFact ? (
                            <FactDetailPage
                              key={`fact-detail-${rearDetailFact.id}`}
                              fact={rearDetailFact}
                              isOpen={isDetailFlipped}
                              lang={lang}
                              uiLang={uiLang}
                              uiStrings={uiStrings}
                              translatedContent={
                                uiLang !== 'tr' && uiLang !== 'en'
                                  ? factTranslations[`${rearDetailFact.id}::${uiLang}`] ?? null
                                  : null
                              }
                              isTranslating={Boolean(
                                translatingFactKeys[`${rearDetailFact.id}::${uiLang}`]
                              )}
                              darkMode={isDark}
                              resolvedGifUrl={rearGifUrl}
                              onClose={() => setActiveDetailCard(null)}
                              onNextCard={() => {
                                setActiveDetailCard(null);
                                requestAnimationFrame(() => {
                                  feedRef.current?.scrollToNext();
                                });
                              }}
                              onOpenDuel={(fact) => {
                                setActiveDetailCard(null);
                                handleOpenDuelFromCard(fact);
                              }}
                              onButtonPop={() => playPop(soundEnabled)}
                              onEarnXp={(xpAmount) => {
                                setMemory((prev) => addUserXp(prev, xpAmount, 'detail'));
                              }}
                              onSuccessSound={() => playDing(soundEnabled)}
                              onWrongSound={() => playWrong(soundEnabled)}
                            />
                          ) : null}
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {showExploreFeed && usingLocalFallback && (
                  <div
                    data-testid="local-fallback-notice"
                    className="pointer-events-none absolute inset-x-0 top-[calc(env(safe-area-inset-top,0px)+96px)] z-20 flex justify-center px-4 lg:top-4"
                  >
                    <span className="rounded-xl border border-white/15 bg-black/65 px-3 py-1 text-[10px] font-bold text-white/90 backdrop-blur-md">
                      {lang === 'tr'
                        ? 'Çevrimdışı kart havuzu devrede'
                        : 'Offline card pool active'}
                    </span>
                  </div>
                )}
              </div>

              {showExploreFeed && (
                <>
                  <DesktopFeedSideRail
                    mode="actions"
                    lang={lang}
                    uiLang={uiLang}
                    translatedContent={
                      activeFact && uiLang !== 'tr' && uiLang !== 'en'
                        ? factTranslations[`${activeFact.id}::${uiLang}`] ?? null
                        : null
                    }
                    isTranslating={Boolean(
                      activeFact && translatingFactKeys[`${activeFact.id}::${uiLang}`]
                    )}
                    darkMode={isDark}
                    activeFact={activeFact}
                    activeSlide={activeSlide}
                    isGuessLocked={activeFact ? Boolean(lockedFactIds[activeFact.id]) : false}
                    isDetailOpen={Boolean(activeDetailCard)}
                    isLiked={activeSlideLiked}
                    isSaved={isCurrentSlideSaved}
                    likesCount={activeSlideLikesCount}
                    onLike={() => {
                      if (activeFact) {
                        window.dispatchEvent(
                          new CustomEvent('scrolly-card-action', {
                            detail: { factId: activeFact.id, action: 'like' },
                          })
                        );
                        return;
                      }
                      if (activeSlide?.type === 'vocabulary') {
                        window.dispatchEvent(
                          new CustomEvent('scrolly-card-action', {
                            detail: { vocabId: activeSlide.card.id, action: 'like' },
                          })
                        );
                      }
                    }}
                    onSave={() => {
                      if (activeFact) {
                        window.dispatchEvent(
                          new CustomEvent('scrolly-card-action', {
                            detail: { factId: activeFact.id, action: 'save' },
                          })
                        );
                        return;
                      }
                      if (activeSlide?.type === 'vocabulary') {
                        vibrateDoubleTap(12);
                        playPopDing(soundEnabled);
                        const { saved } = toggleSaveVocabularyCard(activeSlide.card);
                        void trackEvent(
                          activeSlide.card.id,
                          'vocabulary',
                          saved ? 'save' : 'unsave',
                          {
                            item_type: 'vocabulary',
                            word: activeSlide.card.word,
                          }
                        );
                        setSavedVocabWords(
                          loadSavedVocabNotebook().map((entry) => entry.word.toLowerCase())
                        );
                        showToast(
                          saved
                            ? lang === 'tr'
                              ? 'Kelime defterine eklendi'
                              : 'Saved to Word Notebook'
                            : lang === 'tr'
                              ? 'Kelime defterinden çıkarıldı'
                              : 'Removed from Word Notebook'
                        );
                        if (saved && !guestSaveNudgeShownRef.current) {
                          guestSaveNudgeShownRef.current = true;
                          triggerGuestAuthNudge('save');
                        }
                      }
                    }}
                    onDetail={() => {
                      if (activeDetailCard) {
                        vibrateFlip(12);
                        playWhoosh(soundEnabled);
                        setActiveDetailCard(null);
                        return;
                      }
                      if (activeFact) {
                        vibrateFlip(12);
                        playWhoosh(soundEnabled);
                        setActiveDetailCard({ fact: activeFact, resolvedGifUrl: activeFact.gifUrl ?? null });
                        const targetLang: 'tr' | 'en' = uiLangRef.current === 'tr' ? 'tr' : 'en';
                        void hydrateFactsByIds([activeFact.id], targetLang, 'full');
                        return;
                      }
                      if (activeSlide?.type === 'vocabulary') {
                        window.dispatchEvent(
                          new CustomEvent('scrolly-card-action', {
                            detail: { vocabId: activeSlide.card.id, action: 'detail' },
                          })
                        );
                      }
                    }}
                    onShare={() => {
                      if (activeFact) {
                        setStoryShareFact(activeFact);
                        return;
                      }
                      if (activeSlide?.type === 'vocabulary') {
                        window.dispatchEvent(
                          new CustomEvent('scrolly-card-action', {
                            detail: { vocabId: activeSlide.card.id, action: 'share' },
                          })
                        );
                      }
                    }}
                    onPrev={() => {
                      vibrateTap(10);
                      dismissCardOverlays();
                      feedRef.current?.scrollToPrev();
                    }}
                    onNext={() => {
                      vibrateTap(10);
                      dismissCardOverlays();
                      feedRef.current?.scrollToNext();
                    }}
                  />
                  <div
                    data-testid="desktop-insight-column"
                    className="hidden h-[calc(100vh-5.5rem)] max-h-[780px] min-h-0 w-[272px] shrink-0 items-stretch lg:flex xl:w-[340px]"
                  >
                    <DesktopFeedSideRail
                      mode="insight"
                      lang={lang}
                      uiLang={uiLang}
                      translatedContent={
                        activeFact && uiLang !== 'tr' && uiLang !== 'en'
                          ? factTranslations[`${activeFact.id}::${uiLang}`] ?? null
                          : null
                      }
                      isTranslating={Boolean(
                        activeFact && translatingFactKeys[`${activeFact.id}::${uiLang}`]
                      )}
                      darkMode={isDark}
                      activeFact={activeFact}
                      activeSlide={activeSlide}
                      isGuessLocked={activeFact ? Boolean(lockedFactIds[activeFact.id]) : false}
                      isLiked={activeSlideLiked}
                      isSaved={isCurrentSlideSaved}
                      likesCount={activeSlideLikesCount}
                      onPrev={() => {
                        vibrateTap(10);
                        dismissCardOverlays();
                        feedRef.current?.scrollToPrev();
                      }}
                      onNext={() => {
                        vibrateTap(10);
                        dismissCardOverlays();
                        feedRef.current?.scrollToNext();
                      }}
                    />
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Mode B — Full-Width Responsive Desktop Views (Zero Phone-Box) */}
        {(activeQuiz || quizLoading) && (
          <div
            data-testid="active-quiz-page"
            className="mx-auto w-full max-w-4xl flex-1 px-4 pt-[calc(env(safe-area-inset-top,16px)+12px)] pb-24 text-cik-text sm:px-6 lg:px-10 lg:py-8 lg:pb-12"
          >
            {activeQuiz ? (
              <MemoryQuizCard
                key={activeQuiz.key}
                questions={activeQuiz.questions}
                lang={lang}
                quizMode={activeQuiz.mode}
                duelConfig={activeQuiz.duelConfig}
                vocabularyPool={mergedVocabulary}
                onAnswerSound={(isCorrect) =>
                  isCorrect ? playDing(soundEnabled) : playWrong(soundEnabled)
                }
                onTickSound={(urgent) => playTick(soundEnabled, urgent)}
                onButtonPop={() => playPop(soundEnabled)}
                onStepXp={(xpDelta, sourceCat) => {
                  setMemory((prev) =>
                    addUserXp(prev, xpDelta, sourceCat ? `quiz_step:${sourceCat}` : 'quiz_step')
                  );
                }}
                onComplete={handleQuizComplete}
                onSkip={() => {
                  vibrateTap(12);
                  playPop(soundEnabled);
                  setActiveQuiz(null);
                  setActiveTab(activeQuiz.mode === 'duel' ? 'duel' : 'quiz');
                  setMemory((prev) => {
                    const updated = { ...prev, cardsSinceLastQuiz: 0 };
                    saveUserMemory(updated);
                    return updated;
                  });
                }}
              />
            ) : (
              <StageLoadingSkeleton />
            )}
          </div>
        )}

        {(visitedTabs.leaderboard || activeTab === 'leaderboard') && (
          <div
            className={
              activeTab === 'leaderboard' && !activeQuiz && !quizLoading
                ? 'flex w-full flex-1 flex-col'
                : 'hidden'
            }
            aria-hidden={!(activeTab === 'leaderboard' && !activeQuiz && !quizLoading)}
          >
            <LeaderboardModal
              open
              isVisible={activeTab === 'leaderboard' && !activeQuiz && !quizLoading}
              presentation="page"
              lang={lang}
              nickname={memory.nickname}
              userXp={memory.xp}
              weeklyXp={memory.weeklyXp}
              dailyBestScore={memory.dailyBestScore}
              streakDays={memory.streakDays}
              initialLeagueCode={incomingLeagueCode}
              onClearInitialLeagueCode={() => setIncomingLeagueCode(null)}
              onInviteDuel={() => {
                vibrateTap(12);
                playPop(soundEnabled);
                setIncomingDuel(null);
                setActiveTab('duel');
              }}
              onClose={closeOverlayToExplore}
            />
          </div>
        )}

        {(visitedTabs.quiz || activeTab === 'quiz') && (
          <div
            className={
              activeTab === 'quiz' && !activeQuiz && !quizLoading
                ? 'flex w-full flex-1 flex-col'
                : 'hidden'
            }
            aria-hidden={!(activeTab === 'quiz' && !activeQuiz && !quizLoading)}
          >
            <QuizHubModal
              open
              presentation="page"
              lang={lang}
              uiLang={uiLang}
              factTranslations={factTranslations}
              translatingFactKeys={translatingFactKeys}
              dailyCompleted={dailyCompleted}
              dailyBestScore={memory.dailyBestScore}
              recentCount={memory.recentFiveIds.length}
              streakDays={memory.streakDays}
              xp={memory.xp}
              categoryAccuracy={memory.categoryAccuracy}
              dailyTriple={dailyTripleData}
              onDailyGuessReward={handleGuessReward}
              onDailyTripleCompleteBonus={(xpDelta) =>
                setMemory((prev) => addUserXp(prev, xpDelta, 'daily_triple_complete'))
              }
              onSelectMode={handleStartQuizMode}
              onClose={closeOverlayToExplore}
              onButtonPop={() => playPop(soundEnabled)}
            />
          </div>
        )}

        {activeTab === 'duel' && !activeQuiz && !quizLoading && (
          <DuelModal
            open
            presentation="page"
            lang={lang}
            defaultNickname={memory.nickname}
            playerId={memory.playerId}
            userXp={memory.xp}
            weeklyXp={memory.weeklyXp}
            streakDays={memory.streakDays}
            seedFact={seedFact}
            allFacts={allFacts}
            incomingDuel={incomingDuel}
            initialRoomCode={incomingRoomCode}
            onClearRoomCode={() => setIncomingRoomCode(null)}
            onEnsureFactsHydrated={(ids) => hydrateFactsByIds(ids, 'all', 'full')}
            onStartDuel={handleStartDuel}
            onClose={closeOverlayToExplore}
            onButtonPop={() => playPop(soundEnabled)}
          />
        )}

        {(visitedTabs.diploma || activeTab === 'diploma') && (
          <div
            className={
              activeTab === 'diploma' && !activeQuiz && !quizLoading
                ? 'flex w-full flex-1 flex-col'
                : 'hidden'
            }
            aria-hidden={!(activeTab === 'diploma' && !activeQuiz && !quizLoading)}
          >
            <DiplomaProfileModal
              open
              presentation="page"
              notebookFocus={notebookFocus}
              lang={lang}
              memory={memory}
              allFacts={allFacts}
              onUpdateNickname={(nick) => setMemory((prev) => updateUserNickname(prev, nick))}
              onToggleNotifications={handleToggleNotifications}
              onSelectCategoryFromConstellation={(cat) => {
                handleSelectCategory(cat);
                setActiveTab('explore');
              }}
              onRemoveFavorite={(factId) => {
                const fact = allFacts.find((f) => f.id === factId);
                if (!fact) {
                  setMemory((prev) => {
                    if (!prev.favoriteIds.includes(factId)) return prev;
                    const next = {
                      ...prev,
                      favoriteIds: prev.favoriteIds.filter((id) => id !== factId),
                    };
                    saveUserMemory(next);
                    return next;
                  });
                  return;
                }
                setMemory((prev) => {
                  if (!prev.favoriteIds.includes(fact.id)) return prev;
                  return toggleFavoriteFact(prev, fact.id, fact.category);
                });
              }}
              onResetMemory={handleResetMemory}
              onRequestPwaInstall={handleRequestPwaInstall}
              onClose={closeOverlayToExplore}
              onButtonPop={() => playPop(soundEnabled)}
              onCelebrateLeague={() => playLeagueCelebration(soundEnabled)}
            />
          </div>
        )}

        {shareModalData && (
          <ShareResultModal
            lang={lang}
            results={shareModalData.results}
            badgeCategory={shareModalData.badgeCategory}
            earnedXp={shareModalData.earnedXp}
            elapsedSec={shareModalData.elapsedSec}
            challengerNickname={memory.nickname}
            playerId={shareModalData.duelConfig?.myPlayerId || memory.playerId}
            questionIds={shareModalData.questionIds}
            questionSnapshots={shareModalData.questionSnapshots}
            duelConfig={shareModalData.duelConfig}
            quizMode={shareModalData.quizMode}
            quizDate={shareModalData.quizDate}
            onNicknameInteract={() => {
              nicknameInteractedInShareRef.current = true;
            }}
            onUpdateNickname={(chosenNickname) => {
              nicknameInteractedInShareRef.current = true;
              persistWelcomeDismissed();
              writeStorageFlag(NICKNAME_ASKED_KEY);
              const cleanNick = chosenNickname.trim().slice(0, 24);
              if (!cleanNick) return;
              setMemory((prev) => updateUserNickname(prev, cleanNick));
              const cur = memoryRef.current;
              void syncProfileToApi({
                username: cleanNick,
                xp: cur.xp,
                weeklyXp: cur.weeklyXp,
                dailyBestScore: cur.dailyBestScore,
                lastDailyQuizDate: cur.lastDailyQuizDate,
                streak: cur.streakDays,
                lastVisitDate: cur.lastVisitDate,
                seenIds: cur.seenIds,
                favoriteIds: cur.favoriteIds,
                likedIds: loadLikedFactIds(),
                vocabNotebook: loadSavedVocabNotebook(),
                categoryWeights: cur.categoryWeights,
                categoryAccuracy: cur.categoryAccuracy,
                badges: cur.badges,
              });
            }}
            onButtonPop={() => playPop(soundEnabled)}
            onClose={() => {
              const interactedWithNickname = nicknameInteractedInShareRef.current;
              nicknameInteractedInShareRef.current = false;
              setShareModalData(null);
              setActiveTab('explore');
              if (!interactedWithNickname) {
                triggerGuestAuthNudge('quiz');
              }
            }}
          />
        )}

        {/* Bottom dock: mobile only (< lg). Desktop uses left sidebar. */}
        {!isExploreSubPageOpen && !showWelcome && (
          <div className="lg:hidden">
            <IosFloatingIslandDock
              activeTab={activeTab}
              lang={lang}
              uiLang={uiLang}
              uiStrings={uiStrings}
              darkMode={isDark}
              showQuizDot={showQuizDot}
              onSelectTab={handleDockSelectTab}
              chromeBlocked={chromeBlocked}
            />
          </div>
        )}
      </main>
      </div>

      {showPwaGuideModal ? (
        <PwaInstallGuideModal
          open
          lang={lang}
          darkMode={isDark}
          onClose={() => setShowPwaGuideModal(false)}
          onButtonPop={() => playPop(soundEnabled)}
        />
      ) : null}

      <StoryShareModal
        open={Boolean(storyShareFact)}
        fact={storyShareFact}
        lang={lang}
        uiLang={uiLang}
        uiStrings={uiStrings}
        translatedContent={
          storyShareFact && uiLang !== 'tr' && uiLang !== 'en'
            ? factTranslations[`${storyShareFact.id}::${uiLang}`] ??
              storyShareFact.translations?.[uiLang] ??
              null
            : null
        }
        onClose={() => setStoryShareFact(null)}
        onButtonPop={() => playPop(soundEnabled)}
      />

      <LanguagePickerModal
        open={langModalOpen}
        lang={lang}
        uiLang={uiLang}
        nativeLang={nativeLang}
        targetLang={targetLang}
        cefrLevel={cefrLevel}
        onClose={() => setLangModalOpen(false)}
        onChangeLang={handleChangeLang}
        onChangeUiLang={handleChangeUiLang}
        onChangeLanguagePair={handleChangeLanguagePair}
      />

      {/* Rendered directly under desktop shell so lg:right-6 lg:bottom-6 docks outside the centered stage */}
      <CookieBanner
        lang={lang}
        visible={cookieBannerVisible}
        onAccept={() => {
          vibrateTap(12);
          playPop(soundEnabled);
          applyGoogleConsentChoice('granted');
          setMemory((prev) => {
            const updated = { ...prev, cookieAccepted: true };
            saveUserMemory(updated);
            return updated;
          });
        }}
        onDecline={() => {
          vibrateTap(12);
          playPop(soundEnabled);
          applyGoogleConsentChoice('denied');
          setMemory((prev) => {
            const updated = { ...prev, cookieAccepted: true };
            saveUserMemory(updated);
            return updated;
          });
        }}
        onDismiss={() => {
          vibrateTap(10);
          playPop(soundEnabled);
          setMemory((prev) => {
            const updated = { ...prev, cookieAccepted: true };
            saveUserMemory(updated);
            return updated;
          });
        }}
      />
      {(authPromptOpen || authNudgeOpen) ? (
      <LazyAuthPrompt
        open={authPromptOpen}
        nudgeOpen={
          authNudgeOpen &&
          !authUser &&
          !showWelcome &&
          !activeQuiz &&
          (activeTab === 'leaderboard' || activeTab === 'diploma')
        }
        nudgePlacement={activeTab === 'diploma' || activeTab === 'leaderboard' ? 'page-top' : 'hidden'}
        trigger={authTrigger}
        lang={lang}
        darkMode={isDark}
        currentXp={memory.xp}
        pendingMerge={pendingMerge}
        onPendingMergeCleared={() => setPendingMerge(null)}
        onCloseModal={() => setAuthPromptOpen(false)}
        onDismissNudge={() => {
          persistAuthNudgeDismissed();
          setAuthNudgeOpen(false);
        }}
        onOpenModalFromNudge={() => {
          setAuthNudgeOpen(false);
          setAuthPromptOpen(true);
        }}
        onAuthenticated={(user, mode, options) => {
          setPendingMerge(null);
          let freshDeviceId: string | undefined;
          if (options?.resetDeviceId) {
            const reset = resetTelemetryClientState();
            freshDeviceId = reset.deviceId;
            void import('@/utils/duelLobby').then(({ clearScrollaPlayerId, getOrCreateScrollaPlayerId }) => {
              clearScrollaPlayerId();
              getOrCreateScrollaPlayerId(reset.deviceId);
            });
          }
          skipNextProfileSyncRef.current = true;
          setAuthUser(user);
          setMemory((prev) =>
            hydrateLocalMemoryFromAuthUser(prev, user, mode ?? 'keep_existing', {
              ...(freshDeviceId ? { freshDeviceId } : {}),
            })
          );
          setSavedIds(loadSavedFactIds());
          setSavedVocabWords(loadSavedVocabNotebook().map((entry) => entry.word.toLowerCase()));
          setLockedFactIds({});
          setLikedRevision((prev) => prev + 1);
          setAuthPromptOpen(false);
          setAuthNudgeOpen(false);
          showToast(
            lang === 'tr'
              ? `Hesap bağlandı · ${user.xp.toLocaleString()} XP senkronize edildi`
              : `Account linked · ${user.xp.toLocaleString()} XP synced`
          );
        }}
      />
      ) : null}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            key={toastMessage}
            initial={{ opacity: 0, y: 10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            role="status"
            aria-live="polite"
            data-testid="feed-action-toast"
            className="pointer-events-none fixed bottom-[calc(env(safe-area-inset-bottom,16px)+92px)] lg:bottom-8 lg:top-auto left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-full border border-cik-line bg-cik-bg-elevated/95 px-4 py-2 text-xs font-extrabold text-cik-text shadow-e3 backdrop-blur-md"
          >
            {toastMessage}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
    </ErrorBoundary>
  );
}
