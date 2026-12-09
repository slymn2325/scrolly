'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DesktopLeftNav from '@/components/DesktopLeftNav';
import ErrorBoundary from '@/components/ErrorBoundary';
import HomeModalHost from '@/components/HomeModalHost';
import HomeTabStage, { type ActiveDetailCard } from '@/components/HomeTabStage';
import { isFirstVisitProfile } from '@/components/onboarding/firstVisit';
import { checkIsStandalone, type BeforeInstallPromptEvent } from '@/components/PwaInstallPrompt';
import type { TikTokFeedHandle } from '@/components/TikTokFeed';
import {
  HomeNavigationProvider,
  type HomeNavigationActionsValue,
} from '@/contexts/HomeNavigationContext';
import { LocaleProvider, useLocaleActions, useLocaleState } from '@/contexts/LocaleProvider';
import {
  OverlayCoordinatorProvider,
  useOverlayState,
} from '@/contexts/OverlayCoordinatorProvider';
import {
  UserProgressProvider,
  useUserProgressActions,
  useUserProgressState,
} from '@/contexts/UserProgressProvider';
import { getVocabularyFacts } from '@/data/vocabularyFacts';
import { useFeedDeck } from '@/hooks/useFeedDeck';
import { useHomeSession } from '@/hooks/useHomeSession';
import type { UiStrings } from '@/i18n/lazyLoader';
import { translations, type CategoryFilter } from '@/i18n/translations';
import type { DailyTripleBundle } from '@/lib/dailyTriple';
import type { EnabledLanguageCode } from '@/lib/languages';
import type { FactCard as FactCardType } from '@/types/fact';
import type { VocabularyCard } from '@/types/vocabulary';
import { vocabCardToFactCard } from '@/utils/duelLobby';
import { vibrateTap } from '@/utils/haptics';

export interface HomeClientProps {
  initialFacts: FactCardType[];
  initialVocabulary?: VocabularyCard[];
  initialDailyTriple?: DailyTripleBundle;
  initialLang?: 'tr' | 'en';
  initialUiLang?: EnabledLanguageCode;
  initialUiStrings?: UiStrings;
}

function HomeShell({
  initialFacts,
  initialVocabulary,
  initialDailyTriple,
}: Pick<HomeClientProps, 'initialFacts' | 'initialVocabulary' | 'initialDailyTriple'>) {
  const { lang, uiLang, nativeLang, targetLang, cefrLevel, uiStrings, translateRetryTick } =
    useLocaleState();
  const { ensureFactsTranslated } = useLocaleActions();
  const {
    memory,
    authUser,
    isDark,
    clientHydrated,
    miniOnboardingDismissed,
    showWelcome,
    showQuizDot,
  } = useUserProgressState();
  const {
    getMemorySnapshot,
    showToast,
    toggleDarkMode,
    openAuthPrompt,
    playButtonPop,
  } = useUserProgressActions();
  const { chromeBlocked } = useOverlayState();

  const feedRef = useRef<TikTokFeedHandle | null>(null);
  const deferredPwaPromptRef = useRef<BeforeInstallPromptEvent | null>(null);

  const [storyShareFact, setStoryShareFact] = useState<FactCardType | null>(null);
  const [activeDetailCard, setActiveDetailCard] = useState<ActiveDetailCard | null>(null);
  const [manualPwaOpen, setManualPwaOpen] = useState(false);
  const [showPwaGuideModal, setShowPwaGuideModal] = useState(false);
  const [ambientAccent, setAmbientAccent] = useState<string | null>(null);
  const [desktopCategoryOpen, setDesktopCategoryOpen] = useState(false);
  const [langModalOpen, setLangModalOpen] = useState(false);

  const initialRouteHandlerRef = useRef<
    ((params: {
      resolvedTab: Parameters<typeof session.handleInitialRouteParams>[0]['resolvedTab'];
      incomingLeagueCode: string | null;
      incomingRoomCode: string | null;
    }) => void) | null
  >(null);
  const deepLinkHandlerRef = useRef<
    ((payload: Parameters<typeof session.handleHydratedDeepLink>[0]) => void) | null
  >(null);

  const handleInitialRouteParams = useCallback(
    (params: Parameters<typeof session.handleInitialRouteParams>[0]) => {
      initialRouteHandlerRef.current?.(params);
    },
    []
  );

  const handleHydratedDeepLink = useCallback(
    (payload: Parameters<typeof session.handleHydratedDeepLink>[0]) => {
      deepLinkHandlerRef.current?.(payload);
    },
    []
  );

  const handleCategorySelected = useCallback(() => {
    setActiveDetailCard(null);
  }, []);

  const deck = useFeedDeck({
    initialFacts,
    initialVocabulary,
    initialDailyTriple,
    feedRef,
    onInitialRouteParams: handleInitialRouteParams,
    onHydratedDeepLink: handleHydratedDeepLink,
    onCategorySelected: handleCategorySelected,
  });

  const session = useHomeSession({
    allFactsRef: deck.allFactsRef,
    activeCategory: deck.activeCategory,
    activeCategoryRef: deck.activeCategoryRef,
    mergedVocabulary: deck.mergedVocabulary,
    seedFact: deck.seedFact,
    setSeedFact: deck.setSeedFact,
    handleSelectCategory: deck.handleSelectCategory,
    refreshExploreDeck: deck.refreshExploreDeck,
    resetDeckForCleanMemory: deck.resetDeckForCleanMemory,
    activeDetailCard,
    setActiveDetailCard,
    storyShareFact,
    setStoryShareFact,
    showPwaGuideModal,
    setShowPwaGuideModal,
    setManualPwaOpen,
  });

  initialRouteHandlerRef.current = session.handleInitialRouteParams;
  deepLinkHandlerRef.current = session.handleHydratedDeepLink;

  const isExploreSubPageOpen = Boolean(session.shareModalData || showPwaGuideModal);
  const showExploreFeed =
    (session.activeTab === 'explore' || session.activeTab === 'language') &&
    !session.activeQuiz &&
    !isExploreSubPageOpen;
  const isOnboardingSheetOpen =
    showExploreFeed &&
    !showWelcome &&
    !chromeBlocked &&
    !miniOnboardingDismissed &&
    isFirstVisitProfile(memory.xp);
  const cookieBannerVisible =
    clientHydrated &&
    !memory.cookieAccepted &&
    session.activeTab === 'explore' &&
    !session.activeQuiz &&
    !showWelcome &&
    !isOnboardingSheetOpen &&
    !isExploreSubPageOpen &&
    !chromeBlocked;

  // Translate active + lookahead + detail + dailyTriple facts for non-TR/EN UI languages
  useEffect(() => {
    if (uiLang === 'tr' || uiLang === 'en') return;
    const isExploreTranslationActive =
      (session.activeTab === 'explore' || session.activeTab === 'language') &&
      !session.activeQuiz &&
      !session.shareModalData;
    const isQuizDailyTranslationActive =
      session.activeTab === 'quiz' && !session.activeQuiz && !session.shareModalData;
    if (!isExploreTranslationActive && !isQuizDailyTranslationActive && !activeDetailCard) {
      return;
    }

    const candidates: Array<FactCardType | null | undefined> = [];
    if (isExploreTranslationActive) {
      candidates.push(deck.activeFact);
      const activeIdx = deck.activeFact
        ? deck.deckFacts.findIndex((f) => f.id === deck.activeFact?.id)
        : -1;
      const anchor = activeIdx >= 0 ? activeIdx : 0;
      candidates.push(deck.deckFacts[anchor], deck.deckFacts[anchor + 1], deck.deckFacts[anchor + 2]);
    }
    if (activeDetailCard?.fact) candidates.push(activeDetailCard.fact);
    if (isQuizDailyTranslationActive) {
      for (const item of deck.dailyTripleData.facts) candidates.push(item);
    }
    ensureFactsTranslated(candidates);
  }, [
    uiLang,
    session.activeTab,
    session.activeQuiz,
    session.shareModalData,
    deck.activeFact,
    deck.deckFacts,
    deck.dailyTripleData.facts,
    activeDetailCard,
    translateRetryTick,
    ensureFactsTranslated,
  ]);

  // Space closes flipped FactDetailPage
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

  // Ambient accent & language picker shortcut listeners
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

  const handleDeferredPromptChange = useCallback((promptEvt: BeforeInstallPromptEvent | null) => {
    deferredPwaPromptRef.current = promptEvt;
  }, []);

  const handleRequestPwaInstall = useCallback(() => {
    const activeLang = getMemorySnapshot().lang === 'en' ? 'en' : 'tr';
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
          if (choice.outcome !== 'accepted') setShowPwaGuideModal(true);
        })
        .catch(() => setShowPwaGuideModal(true));
      return;
    }
    setShowPwaGuideModal(true);
  }, [getMemorySnapshot, showToast]);

  const navigationActions = useMemo<HomeNavigationActionsValue>(
    () => ({
      selectCategory: deck.handleSelectCategory,
      changeSuperGroup: deck.setActiveSuperGroup,
      changeVocabLevel: deck.setVocabLevelFilter,
      openLanguageModal: () => setLangModalOpen((prev) => !prev),
      openDetail: (fact, resolvedGifUrl) =>
        setActiveDetailCard({ fact, resolvedGifUrl: resolvedGifUrl ?? null }),
      openDuelFromCard: session.handleOpenDuelFromCard,
      openStoryShare: session.handleOpenStoryShare,
      openShareVocab: (card) =>
        session.handleOpenStoryShare(
          vocabCardToFactCard(
            card,
            deck.mergedVocabulary.length > 0 ? deck.mergedVocabulary : getVocabularyFacts()
          )
        ),
      openQuizHub: session.handleOpenQuizHub,
      openDailyTriple: session.handleOpenDailyTriple,
      retryVocab: () => void deck.fetchVocabForPair(nativeLang, targetLang, cefrLevel, true, 0),
      selectRelatedFact: deck.handleSelectRelatedFact,
    }),
    [cefrLevel, deck, nativeLang, session, targetLang]
  );

  return (
    <HomeNavigationProvider value={navigationActions}>
      <ErrorBoundary
        fallbackTitle={
          lang === 'tr' ? 'Keşif akışı geçici olarak yenilendi' : 'Discovery feed temporarily reset'
        }
        onReset={() => deck.refreshExploreDeck(false)}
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
          <div
            data-testid="reels-desktop-grid"
            className="relative flex min-h-0 w-full min-w-0 flex-1"
          >
            <DesktopLeftNav
              activeTab={session.activeTab}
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
              onSelectTab={session.handleDockSelectTab}
              onToggleDarkMode={toggleDarkMode}
              onBindEmail={authUser ? undefined : () => openAuthPrompt('manual')}
            />

            <HomeTabStage
              feedRef={feedRef}
              activeTab={session.activeTab}
              visitedTabs={session.visitedTabs}
              ambientAccent={ambientAccent}
              showExploreFeed={showExploreFeed}
              isExploreSubPageOpen={isExploreSubPageOpen}
              isOnboardingSheetOpen={isOnboardingSheetOpen}
              cookieBannerVisible={cookieBannerVisible}
              desktopCategoryOpen={desktopCategoryOpen}
              langModalOpen={langModalOpen}
              clientResetEpoch={session.clientResetEpoch}
              maxSwipedCards={deck.maxSwipedCards}
              manualPwaOpen={manualPwaOpen}
              hasStoryShareOpen={Boolean(storyShareFact)}
              activeDetailCard={activeDetailCard}
              activeFact={deck.activeFact}
              activeSlide={deck.activeSlide}
              seedFact={deck.seedFact}
              allFacts={deck.allFacts}
              deckFacts={deck.deckFacts}
              mergedVocabulary={deck.mergedVocabulary}
              clilVocabPool={deck.clilVocabPool}
              vocabLoading={deck.vocabLoading}
              usingLocalFallback={deck.usingLocalFallback}
              activeCategory={deck.activeCategory}
              activeSuperGroup={deck.activeSuperGroup}
              vocabLevelFilter={deck.vocabLevelFilter}
              suppressInitialFactSync={deck.suppressInitialFactSync}
              exploreSlideIndex={deck.exploreSlideIndex}
              dailyTripleData={deck.dailyTripleData}
              activeQuiz={session.activeQuiz}
              quizLoading={session.quizLoading}
              shareModalData={session.shareModalData}
              incomingLeagueCode={session.incomingLeagueCode}
              incomingDuel={session.incomingDuel}
              incomingRoomCode={session.incomingRoomCode}
              notebookFocus={session.notebookFocus}
              onDesktopCategoryOpenChange={setDesktopCategoryOpen}
              onCloseManualPwaOpen={() => setManualPwaOpen(false)}
              onOpenPwaGuideModal={() => setShowPwaGuideModal(true)}
              onDeferredPromptChange={handleDeferredPromptChange}
              onSetActiveDetailCard={setActiveDetailCard}
              onSlideIndexChange={deck.handleSlideIndexChange}
              onActiveSlideChange={deck.handleActiveSlideChange}
              onQuizComplete={session.handleQuizComplete}
              onSkipQuiz={session.handleSkipQuiz}
              onClearIncomingLeagueCode={() => session.setIncomingLeagueCode(null)}
              onInviteDuelFromLeaderboard={() => {
                vibrateTap(12);
                playButtonPop();
                session.setIncomingDuel(null);
                session.setActiveTab('duel');
              }}
              onStartQuizMode={session.handleStartQuizMode}
              onClearIncomingRoomCode={() => session.setIncomingRoomCode(null)}
              onStartDuel={session.handleStartDuel}
              onSelectCategoryFromConstellation={(cat: CategoryFilter) => {
                deck.handleSelectCategory(cat);
                session.setActiveTab('explore');
              }}
              onResetMemory={session.handleResetMemory}
              onRequestPwaInstall={handleRequestPwaInstall}
              onCloseShareModal={() => {
                session.setShareModalData(null);
                session.setActiveTab('explore');
              }}
              onCloseOverlayToExplore={session.closeOverlayToExplore}
              onDockSelectTab={session.handleDockSelectTab}
            />
          </div>

          <HomeModalHost
            activeTab={session.activeTab}
            activeQuizOpen={Boolean(session.activeQuiz)}
            cookieBannerVisible={cookieBannerVisible}
            showPwaGuideModal={showPwaGuideModal}
            onClosePwaGuideModal={() => setShowPwaGuideModal(false)}
            storyShareFact={storyShareFact}
            onCloseStoryShare={() => setStoryShareFact(null)}
            langModalOpen={langModalOpen}
            onCloseLangModal={() => setLangModalOpen(false)}
            activeVocabCardId={deck.activeSlide?.type === 'vocabulary' ? deck.activeSlide.card.id : null}
          />
        </div>
      </ErrorBoundary>
    </HomeNavigationProvider>
  );
}

export default function HomeClient({
  initialFacts,
  initialVocabulary,
  initialDailyTriple,
  initialLang = 'tr',
  initialUiLang,
  initialUiStrings,
}: HomeClientProps) {
  return (
    <OverlayCoordinatorProvider>
      <LocaleProvider
        initialLang={initialLang}
        initialUiLang={initialUiLang}
        initialUiStrings={initialUiStrings}
      >
        <UserProgressProvider>
          <HomeShell
            initialFacts={initialFacts}
            initialVocabulary={initialVocabulary}
            initialDailyTriple={initialDailyTriple}
          />
        </UserProgressProvider>
      </LocaleProvider>
    </OverlayCoordinatorProvider>
  );
}
