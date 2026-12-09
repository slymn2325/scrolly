'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { GUESS_CORRECT_EVENT } from '@/components/celebrations/events';
import { clearCelebrationFlags } from '@/components/celebrations/storage';
import type { AuthTriggerSource } from '@/components/LazyAuthPrompt';
import { clearPwaDismissed } from '@/components/PwaInstallPrompt';
import { useLocaleActions, useLocaleState } from '@/contexts/LocaleProvider';
import { getUiDirection } from '@/i18n/lazyLoader';
import type { CategoryId, Language } from '@/i18n/translations';
import {
  AUTH_CHANGED_EVENT,
  OPEN_AUTH_EVENT,
  fetchSession,
  getCachedAuthUserEmail,
  hydrateLocalMemoryFromAuthUser,
  type AuthChangedEventDetail,
} from '@/lib/authClient';
import { normalizeEnabledLanguage, type EnabledLanguageCode } from '@/lib/languages';
import { readLanguageCookie } from '@/lib/locale';
import {
  fetchProfileFromApi,
  getOrCreateDeviceId,
  resetTelemetryClientState,
  syncProfileToApi,
  trackEvent,
} from '@/lib/telemetry';
import {
  applyAppearance,
  applyDocumentThemeSync,
  resolveDocumentDark,
  type AppearanceMode,
} from '@/lib/theme';
import type { AccountProgressSummary, AuthUserDto } from '@/types/auth';
import type { FactCard } from '@/types/fact';
import type { VocabularyCard } from '@/types/vocabulary';
import { applyGoogleConsentChoice } from '@/utils/consent';
import { vibrateDoubleTap, vibrateFlip, vibrateTap } from '@/utils/haptics';
import { clearLikedFacts, loadLikedFactIds } from '@/utils/likedFacts';
import {
  clearSavedFacts,
  isFactSaved,
  loadSavedFactIds,
  removeSavedFact,
  SAVED_FACTS_UPDATED_EVENT,
  seedSavedFactsIfUnset,
  toggleSavedFact,
} from '@/utils/savedFacts';
import { clearSeenSlugsStorage } from '@/utils/seenFacts';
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
import {
  addUserXp,
  boostCategoryWeight,
  getDefaultUserState,
  getTodayDateString,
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
import {
  clearVocabNotebook,
  loadSavedVocabNotebook,
  toggleSaveVocabularyCard,
} from '@/utils/vocabNotebook';

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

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
    window.localStorage.setItem(
      AUTH_NUDGE_DISMISS_KEY,
      String(Date.now() + AUTH_NUDGE_COOLDOWN_MS)
    );
  } catch {
    // Ignore private-mode storage failures
  }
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

function syncDocumentTheme(
  theme: Pick<UserMemoryState, 'darkMode' | 'themeCustomized' | 'appearance'>,
  lang: EnabledLanguageCode | Language
) {
  if (typeof document === 'undefined') return;
  const prefersDark =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  applyDocumentThemeSync(resolveDocumentDark(theme, prefersDark));
  document.documentElement.lang = lang;
  document.documentElement.dir = getUiDirection(lang);
}

export interface UserProgressStateValue {
  memory: UserMemoryState;
  authUser: AuthUserDto | null;
  isDark: boolean;
  soundEnabled: boolean;
  savedIds: string[];
  mergedSavedFactIds: string[];
  savedVocabWords: string[];
  lockedFactIds: Record<string, boolean>;
  likedRevision: number;
  toastMessage: string | null;
  clientHydrated: boolean;
  authPromptOpen: boolean;
  pendingMerge: {
    existingAccountSummary: AccountProgressSummary;
    guestSummary: AccountProgressSummary;
  } | null;
  authNudgeOpen: boolean;
  authTrigger: AuthTriggerSource | string;
  miniOnboardingDismissed: boolean;
  hasCardInteraction: boolean;
  showWelcome: boolean;
  dailyCompleted: boolean;
  showQuizDot: boolean;
}

export interface UserProgressActionsValue {
  setMemory: React.Dispatch<React.SetStateAction<UserMemoryState>>;
  getMemorySnapshot: () => UserMemoryState;
  setSeedFactForTelemetry: (fact: FactCard | null) => void;
  showToast: (text: string) => void;
  toggleDarkMode: () => void;
  toggleSound: () => void;
  toggleFavorite: (fact: FactCard) => void;
  toggleSaveVocab: (card: VocabularyCard) => void;
  doubleTapLike: (fact: FactCard) => void;
  dwellRead: (fact: FactCard) => void;
  markFactSeen: (fact: FactCard) => void;
  flipCard: (fact: FactCard) => void;
  guessReward: (
    xpAmount: number,
    accurate: boolean,
    category?: CategoryId,
    accuracyPct?: number
  ) => void;
  guessLocked: (factId: string) => void;
  earnXp: (xpAmount: number, source?: string) => void;
  seriesCompleted: (seriesKey: string, xpAwarded: number) => void;
  toggleNotifications: () => Promise<void>;
  updateNickname: (nick: string) => void;
  updateNicknameFromShare: (chosenNickname: string) => void;
  removeFavorite: (factId: string, allFacts: FactCard[]) => void;
  resetMemory: () => UserMemoryState;
  triggerGuestAuthNudge: (source: AuthTriggerSource) => void;
  openAuthPrompt: (trigger?: AuthTriggerSource | string) => void;
  closeAuthPrompt: () => void;
  clearPendingMerge: () => void;
  dismissAuthNudge: () => void;
  setAuthNudgeOpen: React.Dispatch<React.SetStateAction<boolean>>;
  openAuthFromNudge: () => void;
  handleAuthenticated: (
    user: AuthUserDto,
    mode?: 'merge' | 'keep_existing',
    options?: { resetDeviceId?: boolean }
  ) => void;
  acceptCookies: () => void;
  declineCookies: () => void;
  dismissCookies: () => void;
  dismissMiniOnboarding: () => void;
  markFirstCardInteraction: () => void;
  completeWelcome: (chosenNickname?: string) => void;
  setShowWelcome: React.Dispatch<React.SetStateAction<boolean>>;
  playButtonPop: () => void;
  playSuccessSound: () => void;
  playWrongSound: () => void;
  playTickSound: (urgent?: boolean) => void;
  playLeagueCelebrationSound: () => void;
  playCelebrationSound: () => void;
}

const DEFAULT_USER_STATE: UserProgressStateValue = {
  memory: getDefaultUserState('tr'),
  authUser: null,
  isDark: false,
  soundEnabled: true,
  savedIds: [],
  mergedSavedFactIds: [],
  savedVocabWords: [],
  lockedFactIds: {},
  likedRevision: 0,
  toastMessage: null,
  clientHydrated: false,
  authPromptOpen: false,
  pendingMerge: null,
  authNudgeOpen: false,
  authTrigger: 'manual',
  miniOnboardingDismissed: true,
  hasCardInteraction: false,
  showWelcome: false,
  dailyCompleted: false,
  showQuizDot: true,
};

const DEFAULT_USER_ACTIONS: UserProgressActionsValue = {
  setMemory: () => {},
  getMemorySnapshot: () => getDefaultUserState('tr'),
  setSeedFactForTelemetry: () => {},
  showToast: () => {},
  toggleDarkMode: () => {},
  toggleSound: () => {},
  toggleFavorite: () => {},
  toggleSaveVocab: () => {},
  doubleTapLike: () => {},
  dwellRead: () => {},
  markFactSeen: () => {},
  flipCard: () => {},
  guessReward: () => {},
  guessLocked: () => {},
  earnXp: () => {},
  seriesCompleted: () => {},
  toggleNotifications: async () => {},
  updateNickname: () => {},
  updateNicknameFromShare: () => {},
  removeFavorite: () => {},
  resetMemory: () => getDefaultUserState('tr'),
  triggerGuestAuthNudge: () => {},
  openAuthPrompt: () => {},
  closeAuthPrompt: () => {},
  clearPendingMerge: () => {},
  dismissAuthNudge: () => {},
  setAuthNudgeOpen: () => {},
  openAuthFromNudge: () => {},
  handleAuthenticated: () => {},
  acceptCookies: () => {},
  declineCookies: () => {},
  dismissCookies: () => {},
  dismissMiniOnboarding: () => {},
  markFirstCardInteraction: () => {},
  completeWelcome: () => {},
  setShowWelcome: () => {},
  playButtonPop: () => {},
  playSuccessSound: () => {},
  playWrongSound: () => {},
  playTickSound: () => {},
  playLeagueCelebrationSound: () => {},
  playCelebrationSound: () => {},
};

const UserProgressStateContext = createContext<UserProgressStateValue>(DEFAULT_USER_STATE);
const UserProgressActionsContext = createContext<UserProgressActionsValue>(DEFAULT_USER_ACTIONS);

export interface UserProgressProviderProps {
  initialLang?: 'tr' | 'en';
  children: React.ReactNode;
}

export function UserProgressProvider({
  initialLang = 'tr',
  children,
}: UserProgressProviderProps) {
  const { lang, uiLang, nativeLang, targetLang } = useLocaleState();
  const { hydrateRemoteLanguagePrefs, hasUserTouchedLangPrefs } = useLocaleActions();

  const langRef = useRef<Language>(lang);
  langRef.current = lang;
  const uiLangRef = useRef<EnabledLanguageCode>(uiLang);
  uiLangRef.current = uiLang;

  const [memory, setMemory] = useState<UserMemoryState>(() => getDefaultUserState(initialLang));
  const memoryRef = useRef<UserMemoryState>(memory);
  memoryRef.current = memory;

  const [authUser, setAuthUser] = useState<AuthUserDto | null>(null);
  const authUserRef = useRef<AuthUserDto | null>(null);
  authUserRef.current = authUser;

  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [savedVocabWords, setSavedVocabWords] = useState<string[]>([]);
  const [lockedFactIds, setLockedFactIds] = useState<Record<string, boolean>>({});
  const [likedRevision, setLikedRevision] = useState(0);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [clientHydrated, setClientHydrated] = useState(false);
  const [authPromptOpen, setAuthPromptOpen] = useState(false);
  const [pendingMerge, setPendingMerge] = useState<{
    existingAccountSummary: AccountProgressSummary;
    guestSummary: AccountProgressSummary;
  } | null>(null);
  const [authNudgeOpen, setAuthNudgeOpen] = useState(false);
  const [authTrigger, setAuthTrigger] = useState<AuthTriggerSource | string>('manual');
  const [miniOnboardingDismissed, setMiniOnboardingDismissed] = useState(true);
  const [hasCardInteraction, setHasCardInteraction] = useState(false);
  const [showWelcome, setShowWelcome] = useState(false);

  const hasHydratedRef = useRef(false);
  const profileHydratedRef = useRef(false);
  const skipNextProfileSyncRef = useRef(false);
  const guestSaveNudgeShownRef = useRef(false);
  const seedFactRef = useRef<FactCard | null>(null);
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const celebrationOpenRef = useRef(false);
  const pendingToastRef = useRef<string | null>(null);
  const toastFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
      if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
      if (toastFlushTimerRef.current) clearTimeout(toastFlushTimerRef.current);
    };
  }, []);

  // Synchronous client hydration before first paint
  useIsomorphicLayoutEffect(() => {
    const loaded = loadUserMemory();
    if (typeof window !== 'undefined') {
      const urlQueryLang = new URLSearchParams(window.location.search).get('lang');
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
    setMiniOnboardingDismissed(readStorageFlag(MINI_ONBOARDING_DISMISSED_KEY));
    hasHydratedRef.current = true;
    setClientHydrated(true);
  }, [initialLang]);

  // Keep memory.lang aligned whenever uiLang changes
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

  // Keep document theme & system dark-mode listener synchronized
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

  // Remote session & profile hydration
  useEffect(() => {
    let cancelled = false;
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
            hasUserTouchedLangPrefs()
              ? { ...mergedFromRemote, lang: prev.lang }
              : mergedFromRemote
          );
          if (mergedRemoteFavs.length > 0) {
            const seededRemote = seedSavedFactsIfUnset(mergedRemoteFavs);
            setSavedIds(seededRemote.length > 0 ? seededRemote : loadSavedFactIds());
          }
          hydrateRemoteLanguagePrefs({
            uiLang: remoteLang.uiLang,
            nativeLang: remoteLang.nativeLang,
            activeTargetLang: remoteLang.activeTargetLang,
          });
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

    void hydrateRemoteProfile();
    return () => {
      cancelled = true;
    };
  }, [hasUserTouchedLangPrefs, hydrateRemoteLanguagePrefs]);

  // Listen to storage, toast, celebration, and auth custom events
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

  // Debounced profile & language persistence sync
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

    const currentSeed = seedFactRef.current;
    const activeSlug =
      currentSeed?.slug ||
      currentSeed?.en.slug ||
      currentSeed?.tr.slug ||
      currentSeed?.id ||
      'profile';
    const syncTimer = setTimeout(() => {
      void trackEvent(
        activeSlug,
        currentSeed?.category || 'general',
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
    uiLang,
    nativeLang,
    targetLang,
  ]);

  const toggleDarkMode = useCallback(() => {
    vibrateTap(12);
    playPop(memoryRef.current.soundEnabled);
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
  }, []);

  const toggleSound = useCallback(() => {
    vibrateTap(12);
    setMemory((prev) => {
      const nextSound = !prev.soundEnabled;
      const updated = { ...prev, soundEnabled: nextSound };
      saveUserMemory(updated);
      if (nextSound) playPop(true);
      return updated;
    });
  }, []);

  // Theme / appearance / cookie / sound window event bridges
  useEffect(() => {
    const onTheme = () => toggleDarkMode();
    const onAppearance = (event: Event) => {
      const mode = (event as CustomEvent<AppearanceMode>).detail;
      if (mode !== 'light' && mode !== 'dark' && mode !== 'system') return;
      const prefersDark =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches;
      const nextDark = resolveDocumentDark(
        { ...memoryRef.current, appearance: mode, themeCustomized: true },
        prefersDark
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
    const onSound = () => toggleSound();
    window.addEventListener('scrolly-toggle-theme', onTheme);
    window.addEventListener('scrolly-set-appearance', onAppearance as EventListener);
    window.addEventListener('scrolly-set-cookie', onCookie as EventListener);
    window.addEventListener('scrolly-toggle-sound', onSound);
    return () => {
      window.removeEventListener('scrolly-toggle-theme', onTheme);
      window.removeEventListener('scrolly-set-appearance', onAppearance as EventListener);
      window.removeEventListener('scrolly-set-cookie', onCookie as EventListener);
      window.removeEventListener('scrolly-toggle-sound', onSound);
    };
  }, [toggleDarkMode, toggleSound]);

  const triggerGuestAuthNudge = useCallback((source: AuthTriggerSource) => {
    if (authUserRef.current || getCachedAuthUserEmail()) return;
    if (isAuthNudgeCoolingDown()) return;
    setAuthTrigger(source);
    setAuthNudgeOpen(true);
  }, []);

  const getMemorySnapshot = useCallback(() => memoryRef.current, []);

  const setSeedFactForTelemetry = useCallback((fact: FactCard | null) => {
    seedFactRef.current = fact;
  }, []);

  const dwellRead = useCallback((fact: FactCard) => {
    seedFactRef.current = fact;
    setMemory((prev) => recordCardRead(prev, fact.id, fact.category));
  }, []);

  const markFactSeen = useCallback((fact: FactCard) => {
    setMemory((prev) => markFactIdSeen(prev, fact.id));
  }, []);

  const flipCard = useCallback((fact: FactCard) => {
    seedFactRef.current = fact;
    vibrateFlip(12);
    playWhoosh(memoryRef.current.soundEnabled);
    setMemory((prev) => boostCategoryWeight(prev, fact.category, 1));
  }, []);

  const markFirstCardInteraction = useCallback(() => {
    setHasCardInteraction(true);
    writeStorageFlag(MINI_ONBOARDING_DISMISSED_KEY);
    setMiniOnboardingDismissed(true);
  }, []);

  const guessLocked = useCallback(
    (factId: string) => {
      markFirstCardInteraction();
      setLockedFactIds((prev) => (prev[factId] ? prev : { ...prev, [factId]: true }));
    },
    [markFirstCardInteraction]
  );

  const guessReward = useCallback(
    (xpAmount: number, accurate: boolean, category?: CategoryId, accuracyPct?: number) => {
      vibrateTap(12);
      if (accurate) {
        playDing(memoryRef.current.soundEnabled);
        if (xpAmount >= 20 && typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent(GUESS_CORRECT_EVENT, { detail: { xp: xpAmount } })
          );
        }
      } else {
        playPop(memoryRef.current.soundEnabled);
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
    []
  );

  const doubleTapLike = useCallback((fact: FactCard) => {
    seedFactRef.current = fact;
    vibrateDoubleTap(12);
    playPopDing(memoryRef.current.soundEnabled);
  }, []);

  const toggleFavorite = useCallback(
    (fact: FactCard) => {
      seedFactRef.current = fact;
      vibrateDoubleTap(12);
      playPopDing(memoryRef.current.soundEnabled);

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

      const factSlug = fact.slug || fact.en.slug || fact.tr.slug || fact.id;
      void trackEvent(factSlug, fact.category, nextSaved ? 'save' : 'unsave', {
        item_type: 'fact',
      });

      setMemory((prev) => {
        const inMemoryFavs = prev.favoriteIds.includes(fact.id);
        if (inMemoryFavs === nextSaved) return prev;
        return toggleFavoriteFact(prev, fact.id, fact.category);
      });

      const activeLang = langRef.current;
      showToast(
        nextSaved
          ? activeLang === 'tr'
            ? 'Kaydedilenlere eklendi'
            : 'Added to Saved Facts'
          : activeLang === 'tr'
            ? 'Kaydedilenlerden çıkarıldı'
            : 'Removed from Saved Facts'
      );

      if (nextSaved && !guestSaveNudgeShownRef.current) {
        guestSaveNudgeShownRef.current = true;
        triggerGuestAuthNudge('save');
      }
    },
    [showToast, triggerGuestAuthNudge]
  );

  const toggleSaveVocab = useCallback(
    (card: VocabularyCard) => {
      vibrateDoubleTap(12);
      playPopDing(memoryRef.current.soundEnabled);
      const { saved } = toggleSaveVocabularyCard(card);
      void trackEvent(card.id, 'vocabulary', saved ? 'save' : 'unsave', {
        item_type: 'vocabulary',
        word: card.word,
      });
      setSavedVocabWords(loadSavedVocabNotebook().map((entry) => entry.word.toLowerCase()));
      const activeLang = langRef.current;
      showToast(
        saved
          ? activeLang === 'tr'
            ? 'Kelime defterine eklendi'
            : 'Saved to Word Notebook'
          : activeLang === 'tr'
            ? 'Kelime defterinden çıkarıldı'
            : 'Removed from Word Notebook'
      );
      if (saved && !guestSaveNudgeShownRef.current) {
        guestSaveNudgeShownRef.current = true;
        triggerGuestAuthNudge('save');
      }
    },
    [showToast, triggerGuestAuthNudge]
  );

  const earnXp = useCallback((xpAmount: number, source = 'vocab') => {
    setMemory((prev) => addUserXp(prev, xpAmount, source));
  }, []);

  const seriesCompleted = useCallback(
    (_seriesKey: string, xpAwarded: number) => {
      setMemory((prev) => addUserXp(prev, xpAwarded, 'series'));
      playDing(memoryRef.current.soundEnabled);
      showToast(
        uiLangRef.current === 'tr'
          ? `Seri tamamlandı! +${xpAwarded} XP`
          : `Series complete! +${xpAwarded} XP`
      );
    },
    [showToast]
  );

  const toggleNotifications = useCallback(async () => {
    if (
      typeof window !== 'undefined' &&
      'Notification' in window &&
      !memoryRef.current.notificationsEnabled
    ) {
      try {
        await Notification.requestPermission();
      } catch {
        // Ignore browser notification permission rejection
      }
    }
    setMemory((prev) => toggleUserNotifications(prev));
  }, []);

  const updateNickname = useCallback((nick: string) => {
    setMemory((prev) => updateUserNickname(prev, nick));
  }, []);

  const updateNicknameFromShare = useCallback((chosenNickname: string) => {
    writeStorageFlag(WELCOME_DISMISS_KEY);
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
  }, []);

  const removeFavorite = useCallback((factId: string, allFacts: FactCard[]) => {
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
  }, []);

  const resetMemory = useCallback((): UserMemoryState => {
    skipNextProfileSyncRef.current = true;

    clearSeenSlugsStorage();
    clearSavedFacts();
    clearLikedFacts();
    clearVocabNotebook();
    clearPwaDismissed();
    removeStorageFlag(WELCOME_DISMISS_KEY);
    removeStorageFlag(NICKNAME_ASKED_KEY);
    removeStorageFlag(VALUE_PROP_DISMISSED_KEY);
    removeStorageFlag(AUTH_NUDGE_DISMISS_KEY);
    removeStorageFlag(MINI_ONBOARDING_DISMISSED_KEY);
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
    setAuthNudgeOpen(false);
    setSavedIds([]);
    setSavedVocabWords([]);
    setLikedRevision((prev) => prev + 1);
    setLockedFactIds({});
    setShowWelcome(false);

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

    if (previousDeviceId && previousDeviceId !== 'server') {
      void fetch('/api/profile', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId: previousDeviceId, ...zeroedProfile }),
        keepalive: true,
      }).catch(() => {
        // Best-effort remote wipe
      });
    }
    void syncProfileToApi(zeroedProfile);
    return fresh;
  }, []);

  const openAuthPrompt = useCallback((trigger: AuthTriggerSource | string = 'manual') => {
    setAuthTrigger(trigger);
    setAuthNudgeOpen(false);
    setAuthPromptOpen(true);
  }, []);

  const closeAuthPrompt = useCallback(() => {
    setAuthPromptOpen(false);
  }, []);

  const clearPendingMerge = useCallback(() => {
    setPendingMerge(null);
  }, []);

  const dismissAuthNudge = useCallback(() => {
    persistAuthNudgeDismissed();
    setAuthNudgeOpen(false);
  }, []);

  const openAuthFromNudge = useCallback(() => {
    setAuthNudgeOpen(false);
    setAuthPromptOpen(true);
  }, []);

  const handleAuthenticated = useCallback(
    (
      user: AuthUserDto,
      mode?: 'merge' | 'keep_existing',
      options?: { resetDeviceId?: boolean }
    ) => {
      setPendingMerge(null);
      let freshDeviceId: string | undefined;
      if (options?.resetDeviceId) {
        const reset = resetTelemetryClientState();
        freshDeviceId = reset.deviceId;
        void import('@/utils/duelLobby').then(
          ({ clearScrollaPlayerId, getOrCreateScrollaPlayerId }) => {
            clearScrollaPlayerId();
            getOrCreateScrollaPlayerId(reset.deviceId);
          }
        );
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
        langRef.current === 'tr'
          ? `Hesap bağlandı · ${user.xp.toLocaleString()} XP senkronize edildi`
          : `Account linked · ${user.xp.toLocaleString()} XP synced`
      );
    },
    [showToast]
  );

  const acceptCookies = useCallback(() => {
    vibrateTap(12);
    playPop(memoryRef.current.soundEnabled);
    applyGoogleConsentChoice('granted');
    setMemory((prev) => {
      const updated = { ...prev, cookieAccepted: true };
      saveUserMemory(updated);
      return updated;
    });
  }, []);

  const declineCookies = useCallback(() => {
    vibrateTap(12);
    playPop(memoryRef.current.soundEnabled);
    applyGoogleConsentChoice('denied');
    setMemory((prev) => {
      const updated = { ...prev, cookieAccepted: true };
      saveUserMemory(updated);
      return updated;
    });
  }, []);

  const dismissCookies = useCallback(() => {
    vibrateTap(10);
    playPop(memoryRef.current.soundEnabled);
    setMemory((prev) => {
      const updated = { ...prev, cookieAccepted: true };
      saveUserMemory(updated);
      return updated;
    });
  }, []);

  const dismissMiniOnboarding = useCallback(() => {
    writeStorageFlag(MINI_ONBOARDING_DISMISSED_KEY);
    setMiniOnboardingDismissed(true);
  }, []);

  const completeWelcome = useCallback((chosenNickname?: string) => {
    writeStorageFlag(WELCOME_DISMISS_KEY);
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
    playPop(memoryRef.current.soundEnabled);
  }, []);

  const playButtonPop = useCallback(() => {
    playPop(memoryRef.current.soundEnabled);
  }, []);

  const playSuccessSound = useCallback(() => {
    playDing(memoryRef.current.soundEnabled);
  }, []);

  const playWrongSound = useCallback(() => {
    playWrong(memoryRef.current.soundEnabled);
  }, []);

  const playTickSound = useCallback((urgent?: boolean) => {
    playTick(memoryRef.current.soundEnabled, urgent);
  }, []);

  const playLeagueCelebrationSound = useCallback(() => {
    playLeagueCelebration(memoryRef.current.soundEnabled);
  }, []);

  const playCelebrationSound = useCallback(() => {
    playCelebration(memoryRef.current.soundEnabled);
  }, []);

  const prefersDarkMedia =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false;
  const isDark = clientHydrated
    ? resolveDocumentDark(
        {
          darkMode: memory.darkMode,
          themeCustomized: memory.themeCustomized,
          appearance: memory.appearance,
        },
        prefersDarkMedia
      )
    : false;

  const mergedSavedFactIds = useMemo(
    () => Array.from(new Set([...savedIds, ...memory.favoriteIds])),
    [savedIds, memory.favoriteIds]
  );

  const dailyCompleted =
    Boolean(memory.lastDailyQuizDate) && memory.lastDailyQuizDate === getTodayDateString();
  const showQuizDot = memory.cardsSinceLastQuiz >= 5 || !dailyCompleted;

  const stateValue = useMemo<UserProgressStateValue>(
    () => ({
      memory,
      authUser,
      isDark,
      soundEnabled: memory.soundEnabled,
      savedIds,
      mergedSavedFactIds,
      savedVocabWords,
      lockedFactIds,
      likedRevision,
      toastMessage,
      clientHydrated,
      authPromptOpen,
      pendingMerge,
      authNudgeOpen,
      authTrigger,
      miniOnboardingDismissed,
      hasCardInteraction,
      showWelcome,
      dailyCompleted,
      showQuizDot,
    }),
    [
      memory,
      authUser,
      isDark,
      savedIds,
      mergedSavedFactIds,
      savedVocabWords,
      lockedFactIds,
      likedRevision,
      toastMessage,
      clientHydrated,
      authPromptOpen,
      pendingMerge,
      authNudgeOpen,
      authTrigger,
      miniOnboardingDismissed,
      hasCardInteraction,
      showWelcome,
      dailyCompleted,
      showQuizDot,
    ]
  );

  const actionsValue = useMemo<UserProgressActionsValue>(
    () => ({
      setMemory,
      getMemorySnapshot,
      setSeedFactForTelemetry,
      showToast,
      toggleDarkMode,
      toggleSound,
      toggleFavorite,
      toggleSaveVocab,
      doubleTapLike,
      dwellRead,
      markFactSeen,
      flipCard,
      guessReward,
      guessLocked,
      earnXp,
      seriesCompleted,
      toggleNotifications,
      updateNickname,
      updateNicknameFromShare,
      removeFavorite,
      resetMemory,
      triggerGuestAuthNudge,
      openAuthPrompt,
      closeAuthPrompt,
      clearPendingMerge,
      dismissAuthNudge,
      setAuthNudgeOpen,
      openAuthFromNudge,
      handleAuthenticated,
      acceptCookies,
      declineCookies,
      dismissCookies,
      dismissMiniOnboarding,
      markFirstCardInteraction,
      completeWelcome,
      setShowWelcome,
      playButtonPop,
      playSuccessSound,
      playWrongSound,
      playTickSound,
      playLeagueCelebrationSound,
      playCelebrationSound,
    }),
    [
      getMemorySnapshot,
      setSeedFactForTelemetry,
      showToast,
      toggleDarkMode,
      toggleSound,
      toggleFavorite,
      toggleSaveVocab,
      doubleTapLike,
      dwellRead,
      markFactSeen,
      flipCard,
      guessReward,
      guessLocked,
      earnXp,
      seriesCompleted,
      toggleNotifications,
      updateNickname,
      updateNicknameFromShare,
      removeFavorite,
      resetMemory,
      triggerGuestAuthNudge,
      openAuthPrompt,
      closeAuthPrompt,
      clearPendingMerge,
      dismissAuthNudge,
      openAuthFromNudge,
      handleAuthenticated,
      acceptCookies,
      declineCookies,
      dismissCookies,
      dismissMiniOnboarding,
      markFirstCardInteraction,
      completeWelcome,
      playButtonPop,
      playSuccessSound,
      playWrongSound,
      playTickSound,
      playLeagueCelebrationSound,
      playCelebrationSound,
    ]
  );

  return (
    <UserProgressActionsContext.Provider value={actionsValue}>
      <UserProgressStateContext.Provider value={stateValue}>
        {children}
      </UserProgressStateContext.Provider>
    </UserProgressActionsContext.Provider>
  );
}

export function useUserProgressState(): UserProgressStateValue {
  return useContext(UserProgressStateContext);
}

export function useUserProgressActions(): UserProgressActionsValue {
  return useContext(UserProgressActionsContext);
}
