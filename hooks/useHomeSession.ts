'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DuelChallengeConfig } from '@/components/DuelModal';
import type {
  ActiveDetailCard,
  ActiveQuizSession,
  ShareModalData,
} from '@/components/HomeTabStage';
import type { DockTabId } from '@/components/IosFloatingIslandDock';
import type { QuizModeChoice } from '@/components/QuizHubModal';
import { useLocaleState } from '@/contexts/LocaleProvider';
import { useOverlayActions } from '@/contexts/OverlayCoordinatorProvider';
import {
  useUserProgressActions,
  useUserProgressState,
} from '@/contexts/UserProgressProvider';
import { getVocabularyFacts } from '@/data/vocabularyFacts';
import type { CategoryFilter, CategoryId } from '@/i18n/translations';
import { isShortRoomCode } from '@/lib/duelStore';
import type { ChallengeQuestionSnapshot } from '@/types/challenge';
import type { FactCard } from '@/types/fact';
import type { VocabularyCard } from '@/types/vocabulary';
import type { DuelPayload } from '@/utils/duelCodec';
import { vocabCardToFactCard } from '@/utils/duelLobby';
import { vibrateSheet, vibrateSuccess, vibrateTap } from '@/utils/haptics';
import {
  completeMemoryQuiz,
  getLeagueInfo,
  getTodayDateString,
  getTopCategory,
  saveUserMemory,
  type UserMemoryState,
} from '@/utils/userMemory';

export interface UseHomeSessionOptions {
  allFactsRef: React.MutableRefObject<FactCard[]>;
  activeCategory: CategoryFilter;
  activeCategoryRef: React.MutableRefObject<CategoryFilter>;
  mergedVocabulary: VocabularyCard[];
  seedFact: FactCard;
  setSeedFact: (fact: FactCard) => void;
  handleSelectCategory: (cat: CategoryFilter) => void;
  refreshExploreDeck: (shuffle?: boolean) => void;
  resetDeckForCleanMemory: (fresh: UserMemoryState) => void;
  activeDetailCard: ActiveDetailCard | null;
  setActiveDetailCard: React.Dispatch<React.SetStateAction<ActiveDetailCard | null>>;
  storyShareFact: FactCard | null;
  setStoryShareFact: React.Dispatch<React.SetStateAction<FactCard | null>>;
  showPwaGuideModal: boolean;
  setShowPwaGuideModal: React.Dispatch<React.SetStateAction<boolean>>;
  setManualPwaOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

export function useHomeSession({
  allFactsRef,
  activeCategory,
  activeCategoryRef,
  mergedVocabulary,
  seedFact,
  setSeedFact,
  handleSelectCategory,
  refreshExploreDeck,
  resetDeckForCleanMemory,
  activeDetailCard,
  setActiveDetailCard,
  storyShareFact,
  setStoryShareFact,
  showPwaGuideModal,
  setShowPwaGuideModal,
  setManualPwaOpen,
}: UseHomeSessionOptions) {
  const { lang } = useLocaleState();
  const { memory, clientHydrated } = useUserProgressState();
  const {
    setMemory,
    getMemorySnapshot,
    updateNicknameFromShare,
    resetMemory,
    triggerGuestAuthNudge,
    setAuthNudgeOpen,
    setShowWelcome,
    playButtonPop,
    playLeagueCelebrationSound,
    playCelebrationSound,
  } = useUserProgressActions();
  const { dismissAllCardOverlays } = useOverlayActions();

  const [activeTab, setActiveTab] = useState<DockTabId>('explore');
  const [visitedTabs, setVisitedTabs] = useState<Record<DockTabId, boolean>>({
    explore: true,
    language: false,
    quiz: false,
    duel: false,
    leaderboard: false,
    diploma: false,
  });
  const [activeQuiz, setActiveQuiz] = useState<ActiveQuizSession | null>(null);
  const [quizLoading, setQuizLoading] = useState(false);
  const [shareModalData, setShareModalData] = useState<ShareModalData | null>(null);
  const [incomingDuel, setIncomingDuel] = useState<DuelPayload | null>(null);
  const [incomingRoomCode, setIncomingRoomCode] = useState<string | null>(null);
  const [incomingLeagueCode, setIncomingLeagueCode] = useState<string | null>(null);
  const [notebookFocus, setNotebookFocus] = useState(0);
  const [clientResetEpoch, setClientResetEpoch] = useState(0);
  const nicknameInteractedInShareRef = useRef(false);

  const topCategory = useMemo(() => getTopCategory(memory.categoryWeights), [memory.categoryWeights]);

  useEffect(() => {
    setVisitedTabs((prev) => (prev[activeTab] ? prev : { ...prev, [activeTab]: true }));
  }, [activeTab]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;
    const warmChunks = () => {
      if (cancelled) return;
      void Promise.allSettled([
        import('@/components/QuizHubModal'),
        import('@/components/LeaderboardModal'),
        import('@/components/DuelModal'),
        import('@/components/DiplomaProfileModal'),
      ]);
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const idleId = w.requestIdleCallback(warmChunks, { timeout: 1400 });
      return () => {
        cancelled = true;
        w.cancelIdleCallback?.(idleId);
      };
    }
    const tid = window.setTimeout(warmChunks, 700);
    return () => {
      cancelled = true;
      window.clearTimeout(tid);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeTab, activeQuiz]);

  // Keep URL query params cleanly synchronized with active tab & category state
  useEffect(() => {
    if (!clientHydrated || typeof window === 'undefined') return;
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
  }, [clientHydrated, activeTab, activeQuiz, activeCategory]);

  const handleOpenQuizHub = useCallback(() => {
    vibrateTap(12);
    playButtonPop();
    setActiveQuiz(null);
    setActiveTab('quiz');
  }, [playButtonPop]);

  const handleOpenStoryShare = useCallback(
    (fact: FactCard) => {
      vibrateSheet(12);
      playButtonPop();
      setStoryShareFact(fact);
    },
    [playButtonPop, setStoryShareFact]
  );

  const handleOpenDuelFromCard = useCallback(
    (fact: FactCard) => {
      setSeedFact(fact);
      vibrateSheet(12);
      playButtonPop();
      setIncomingDuel(null);
      setIncomingRoomCode(null);
      setActiveTab('duel');
    },
    [playButtonPop, setSeedFact]
  );

  const handleOpenDailyTriple = useCallback(() => {
    vibrateTap(12);
    playButtonPop();
    dismissAllCardOverlays();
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
        // Ignore history API errors
      }
      requestAnimationFrame(() => {
        document
          .getElementById('daily-triple-section')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }, [dismissAllCardOverlays, playButtonPop, setShowWelcome]);

  const handleStartQuizMode = useCallback(
    (choice: QuizModeChoice) => {
      vibrateTap(12);
      setActiveTab('quiz');
      setQuizLoading(true);
      const pool = allFactsRef.current;
      const recentIds = getMemorySnapshot().recentFiveIds;
      const seed = seedFact;
      const vocabAlreadyLoaded = mergedVocabulary;
      void (async () => {
        try {
          const seeded = await import('@/utils/seededRandom');
          if (choice === 'daily') {
            const quizDate = getTodayDateString();
            const dailyFacts = seeded.pickSeededFacts(pool, 5, `daily-${quizDate}`);
            setActiveQuiz({
              key: `daily-${quizDate}-${Date.now()}`,
              mode: 'daily',
              questions: dailyFacts.map((fact) => ({ fact })),
              quizDate,
            });
            return;
          }
          if (choice === 'weekly') {
            const weeklyFacts = seeded.pickSeededFacts(pool, 10, seeded.getWeeklySeedKey());
            setActiveQuiz({
              key: `weekly-${Date.now()}`,
              mode: 'weekly',
              questions: weeklyFacts.map((fact) => ({ fact })),
            });
            return;
          }
          if (choice === 'vocabulary') {
            const vocabPool =
              vocabAlreadyLoaded.length > 0 ? vocabAlreadyLoaded : getVocabularyFacts();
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
          const { generateMemoryQuizFromRecent } = await import('@/utils/recommendation');
          const memQuestions = generateMemoryQuizFromRecent(recentIds, pool, seed);
          setActiveQuiz({
            key: `memory-${Date.now()}`,
            mode: 'memory',
            questions: memQuestions,
          });
        } finally {
          setQuizLoading(false);
        }
      })();
    },
    [allFactsRef, getMemorySnapshot, mergedVocabulary, seedFact]
  );

  const startQuizModeRef = useRef(handleStartQuizMode);
  startQuizModeRef.current = handleStartQuizMode;

  useEffect(() => {
    const onDuel = () => {
      setActiveQuiz(null);
      setActiveTab('duel');
    };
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
    window.addEventListener('scrolly-open-duel', onDuel);
    window.addEventListener('scrolly-quiz-replay', onReplay);
    window.addEventListener('scrolly-open-tab', onOpenTab);
    return () => {
      window.removeEventListener('scrolly-open-duel', onDuel);
      window.removeEventListener('scrolly-quiz-replay', onReplay);
      window.removeEventListener('scrolly-open-tab', onOpenTab);
    };
  }, [setActiveDetailCard, setStoryShareFact]);

  const handleStartDuel = useCallback(
    (config: DuelChallengeConfig) => {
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
          setActiveQuiz({
            key: `duel-${config.duelId || Date.now()}`,
            mode: 'duel',
            questions: duelFacts.map((fact) => ({ fact })),
            duelConfig: config,
          });
        } finally {
          setQuizLoading(false);
        }
      })();
    },
    [allFactsRef]
  );

  const handleQuizComplete = useCallback(
    (
      results: boolean[],
      sourceCategories: string[],
      earnedXp: number,
      elapsedSec: number,
      usedQuestionIds: string[],
      usedSnapshots?: ChallengeQuestionSnapshot[],
      alreadyAwardedStepXp = 0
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

      const currentMem = getMemorySnapshot();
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
        playLeagueCelebrationSound();
      } else {
        playCelebrationSound();
      }

      setMemory(updated);

      void import('@/utils/supabaseLeaderboard').then(({ submitQuizScoreToLeaderboard }) => {
        submitQuizScoreToLeaderboard({
          playerId: updated.playerId,
          nickname: updated.nickname,
          quizMode: storageQuizMode,
          score: totalBonusXp,
          durationSec: elapsedSec,
          correctCount: results.filter(Boolean).length,
          questionCount: results.length,
          answers: results,
        });
      });

      const duelPlayerId = duelConfig?.myPlayerId || updated.playerId;
      const duelRoomId = duelConfig?.duelId;
      if (isRealServerDuel && duelRoomId) {
        void import('@/utils/duelLobby').then(({ completeScrollaRoom }) => {
          void completeScrollaRoom(duelRoomId, duelPlayerId, totalBonusXp, {
            elapsedSec,
            answers: results,
          });
        });
      }

      const fallbackSnapshots: ChallengeQuestionSnapshot[] =
        usedSnapshots && usedSnapshots.length > 0
          ? usedSnapshots
          : (finishedSession?.questions ?? []).map((item) => ({
              id: item.fact.id,
              category: item.fact.category,
              emoji: item.fact.emoji,
              ...(item.fact.sourceName ? { sourceName: item.fact.sourceName } : {}),
              tr: {
                title: item.fact.tr.title,
                ...(item.fact.tr.tag ? { tag: item.fact.tr.tag } : {}),
                factText: item.fact.tr.factText,
                ...(item.fact.tr.deepDiveDetail
                  ? { deepDiveDetail: item.fact.tr.deepDiveDetail }
                  : {}),
                ...(item.fact.tr.sourceHint ? { sourceHint: item.fact.tr.sourceHint } : {}),
                ...(item.fact.tr.sourceName ? { sourceName: item.fact.tr.sourceName } : {}),
                quiz: item.fact.tr.quiz,
              },
              en: {
                title: item.fact.en.title,
                ...(item.fact.en.tag ? { tag: item.fact.en.tag } : {}),
                factText: item.fact.en.factText,
                ...(item.fact.en.deepDiveDetail
                  ? { deepDiveDetail: item.fact.en.deepDiveDetail }
                  : {}),
                ...(item.fact.en.sourceHint ? { sourceHint: item.fact.en.sourceHint } : {}),
                ...(item.fact.en.sourceName ? { sourceName: item.fact.en.sourceName } : {}),
                quiz: item.fact.en.quiz,
              },
            }));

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
    },
    [
      activeQuiz,
      getMemorySnapshot,
      lang,
      playCelebrationSound,
      playLeagueCelebrationSound,
      seedFact.category,
      setMemory,
      topCategory,
    ]
  );

  const handleShareNicknameInteract = useCallback(() => {
    nicknameInteractedInShareRef.current = true;
  }, []);

  const handleUpdateNicknameFromShare = useCallback(
    (chosenNickname: string) => {
      nicknameInteractedInShareRef.current = true;
      updateNicknameFromShare(chosenNickname);
    },
    [updateNicknameFromShare]
  );

  const handleCloseShareModal = useCallback(() => {
    const interactedWithNickname = nicknameInteractedInShareRef.current;
    nicknameInteractedInShareRef.current = false;
    setShareModalData(null);
    setActiveTab('explore');
    if (!interactedWithNickname) {
      triggerGuestAuthNudge('quiz');
    }
  }, [triggerGuestAuthNudge]);

  const handleSkipQuiz = useCallback(() => {
    vibrateTap(12);
    playButtonPop();
    setActiveQuiz(null);
    setActiveTab(activeQuiz?.mode === 'duel' ? 'duel' : 'quiz');
    setMemory((prev) => {
      const updated = { ...prev, cardsSinceLastQuiz: 0 };
      saveUserMemory(updated);
      return updated;
    });
  }, [activeQuiz?.mode, playButtonPop, setMemory]);

  const handleDockSelectTab = useCallback(
    (tab: DockTabId) => {
      vibrateTap(12);
      playButtonPop();
      const hadSubPage = Boolean(
        activeDetailCard || storyShareFact || shareModalData || showPwaGuideModal
      );
      dismissAllCardOverlays();
      setActiveDetailCard(null);
      setStoryShareFact(null);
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
            // Ignore history API errors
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
      if (tab === 'duel') setShowWelcome(false);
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
          if (tab !== 'quiz') currentUrl.searchParams.delete('mode');
          const nextUrl = `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`;
          const prevUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
          if (nextUrl !== prevUrl) {
            window.history.replaceState(window.history.state, '', nextUrl);
          }
        } catch {
          // Ignore history API errors
        }
      }
      setActiveTab(tab);

      if ((tab === 'leaderboard' || tab === 'diploma') && getMemorySnapshot().xp > 0) {
        triggerGuestAuthNudge(tab === 'diploma' ? 'profile' : 'leaderboard');
      } else {
        setAuthNudgeOpen(false);
      }
    },
    [
      activeCategoryRef,
      activeDetailCard,
      activeQuiz,
      activeTab,
      dismissAllCardOverlays,
      getMemorySnapshot,
      handleSelectCategory,
      playButtonPop,
      refreshExploreDeck,
      setActiveDetailCard,
      setAuthNudgeOpen,
      setShowPwaGuideModal,
      setShowWelcome,
      setStoryShareFact,
      shareModalData,
      showPwaGuideModal,
      storyShareFact,
      triggerGuestAuthNudge,
    ]
  );

  const closeOverlayToExplore = useCallback(() => {
    vibrateTap(12);
    playButtonPop();
    dismissAllCardOverlays();
    setActiveDetailCard(null);
    setStoryShareFact(null);
    setShowPwaGuideModal(false);
    setShareModalData(null);
    setIncomingDuel(null);
    setIncomingRoomCode(null);
    setActiveQuiz(null);
    setActiveTab('explore');
  }, [dismissAllCardOverlays, playButtonPop, setActiveDetailCard, setShowPwaGuideModal, setStoryShareFact]);

  const handleResetMemory = useCallback(() => {
    const fresh = resetMemory();
    setClientResetEpoch((prev) => prev + 1);
    setIncomingDuel(null);
    setIncomingRoomCode(null);
    setActiveQuiz(null);
    setShareModalData(null);
    setStoryShareFact(null);
    setActiveDetailCard(null);
    setManualPwaOpen(false);
    setShowPwaGuideModal(false);
    setActiveTab('explore');
    resetDeckForCleanMemory(fresh);
  }, [
    resetDeckForCleanMemory,
    resetMemory,
    setActiveDetailCard,
    setManualPwaOpen,
    setShowPwaGuideModal,
    setStoryShareFact,
  ]);

  const handleInitialRouteParams = useCallback(
    ({
      resolvedTab,
      incomingLeagueCode: leagueCode,
      incomingRoomCode: roomCode,
    }: {
      resolvedTab: DockTabId | null;
      incomingLeagueCode: string | null;
      incomingRoomCode: string | null;
    }) => {
      if (leagueCode) setIncomingLeagueCode(leagueCode);
      if (roomCode) setIncomingRoomCode(roomCode);
      if (resolvedTab) setActiveTab(resolvedTab);
    },
    []
  );

  const handleHydratedDeepLink = useCallback(
    (payload: {
      roomCode?: string;
      legacyDuel?: DuelPayload;
      dailyQuiz?: { facts: FactCard[]; quizDate: string };
    }) => {
      if (payload.roomCode) {
        setIncomingRoomCode(payload.roomCode);
        setShowWelcome(false);
        setActiveTab('duel');
        return;
      }
      if (payload.legacyDuel) {
        setIncomingDuel(payload.legacyDuel);
        setShowWelcome(false);
        setActiveTab('duel');
        return;
      }
      if (payload.dailyQuiz) {
        setActiveTab('quiz');
        setActiveQuiz({
          key: `daily-${payload.dailyQuiz.quizDate}-${Date.now()}`,
          mode: 'daily',
          questions: payload.dailyQuiz.facts.map((fact) => ({ fact })),
          quizDate: payload.dailyQuiz.quizDate,
        });
      }
    },
    [setShowWelcome]
  );

  return {
    activeTab,
    setActiveTab,
    visitedTabs,
    activeQuiz,
    quizLoading,
    shareModalData,
    setShareModalData,
    incomingDuel,
    setIncomingDuel,
    incomingRoomCode,
    setIncomingRoomCode,
    incomingLeagueCode,
    setIncomingLeagueCode,
    notebookFocus,
    clientResetEpoch,
    handleInitialRouteParams,
    handleHydratedDeepLink,
    handleOpenQuizHub,
    handleOpenStoryShare,
    handleOpenDuelFromCard,
    handleOpenDailyTriple,
    handleStartQuizMode,
    handleStartDuel,
    handleQuizComplete,
    handleShareNicknameInteract,
    handleUpdateNicknameFromShare,
    handleCloseShareModal,
    handleSkipQuiz,
    handleDockSelectTab,
    closeOverlayToExplore,
    handleResetMemory,
  };
}
