'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import { Loader2 } from 'lucide-react';
import Skeleton from '@/components/cikartma/Skeleton';
import DeferredAdSense from '@/components/DeferredAdSense';
import type { DuelChallengeConfig } from '@/components/DuelModal';
import ExploreTopHeader from '@/components/ExploreTopHeader';
import FactDetailPage from '@/components/FactDetailPage';
import IosFloatingIslandDock, { type DockTabId } from '@/components/IosFloatingIslandDock';
import type { ActiveQuizMode } from '@/components/MemoryQuizCard';
import OfflineManager from '@/components/OfflineManager';
import PwaInstallPrompt, { type BeforeInstallPromptEvent } from '@/components/PwaInstallPrompt';
import type { QuizModeChoice } from '@/components/QuizHubModal';
import TikTokFeed, {
  type FeedSlideItem,
  type TikTokFeedHandle,
  type VocabLevelFilter,
} from '@/components/TikTokFeed';
import { useHomeNavigationActions } from '@/contexts/HomeNavigationContext';
import { useLocaleState } from '@/contexts/LocaleProvider';
import { useOverlayActions, useOverlayState } from '@/contexts/OverlayCoordinatorProvider';
import { useUserProgressActions, useUserProgressState } from '@/contexts/UserProgressProvider';
import {
  SUPER_GROUPS,
  type CategoryFilter,
  type CategoryId,
  type CategorySuperGroupId,
} from '@/i18n/translations';
import type { DailyTripleBundle } from '@/lib/dailyTriple';
import type { ChallengeQuestionSnapshot } from '@/types/challenge';
import type { FactCard } from '@/types/fact';
import type { VocabularyCard } from '@/types/vocabulary';
import type { DuelPayload } from '@/utils/duelCodec';
import { vibrateFlip, vibrateTap } from '@/utils/haptics';
import { isFactLiked } from '@/utils/likedFacts';
import type { QuizQuestionItem } from '@/utils/recommendation';
import { playWhoosh } from '@/utils/soundEngine';
import { saveUserMemory } from '@/utils/userMemory';
import { isVocabWordSaved } from '@/utils/vocabNotebook';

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
const LeaderboardModal = dynamic(() => import('@/components/LeaderboardModal'), {
  ssr: false,
  loading: () => <StageLoadingSkeleton />,
});
const QuizHubModal = dynamic(() => import('@/components/QuizHubModal'), {
  ssr: false,
  loading: () => <StageLoadingSkeleton />,
});
const DuelModal = dynamic(() => import('@/components/DuelModal'), {
  ssr: false,
  loading: () => <StageLoadingSkeleton />,
});
const DiplomaProfileModal = dynamic(() => import('@/components/DiplomaProfileModal'), {
  ssr: false,
  loading: () => <StageLoadingSkeleton />,
});
const ShareResultModal = dynamic(() => import('@/components/ShareResultModal'), { ssr: false });
const MiniOnboardingHint = dynamic(() => import('@/components/MiniOnboardingHint'), { ssr: false });
const DesktopFeedSideRail = dynamic(() => import('@/components/DesktopFeedSideRail'), {
  ssr: false,
});

export interface ActiveQuizSession {
  key: string;
  mode: ActiveQuizMode;
  questions: QuizQuestionItem[];
  duelConfig?: DuelChallengeConfig | null;
  quizDate?: string;
}

export interface ShareModalData {
  results: boolean[];
  badgeCategory: CategoryId;
  earnedXp: number;
  elapsedSec: number;
  questionIds: string[];
  questionSnapshots?: ChallengeQuestionSnapshot[];
  duelConfig?: DuelChallengeConfig | null;
  quizMode?: ActiveQuizMode;
  quizDate?: string;
}

export interface ActiveDetailCard {
  fact: FactCard;
  resolvedGifUrl: string | null;
}

export interface HomeTabStageProps {
  feedRef: React.RefObject<TikTokFeedHandle | null>;
  activeTab: DockTabId;
  visitedTabs: Record<DockTabId, boolean>;
  ambientAccent: string | null;
  showExploreFeed: boolean;
  isExploreSubPageOpen: boolean;
  cookieBannerVisible: boolean;
  desktopCategoryOpen: boolean;
  langModalOpen: boolean;
  clientResetEpoch: number;
  maxSwipedCards: number;
  manualPwaOpen: boolean;
  hasStoryShareOpen: boolean;
  activeDetailCard: ActiveDetailCard | null;
  activeFact: FactCard | null;
  activeSlide: FeedSlideItem | null;
  seedFact: FactCard;
  allFacts: FactCard[];
  deckFacts: FactCard[];
  mergedVocabulary: VocabularyCard[];
  clilVocabPool: VocabularyCard[];
  vocabLoading: boolean;
  usingLocalFallback: boolean;
  activeCategory: CategoryFilter;
  activeSuperGroup: CategorySuperGroupId;
  vocabLevelFilter: VocabLevelFilter;
  suppressInitialFactSync: boolean;
  exploreSlideIndex: number;
  dailyTripleData: DailyTripleBundle;
  activeQuiz: ActiveQuizSession | null;
  quizLoading: boolean;
  shareModalData: ShareModalData | null;
  incomingLeagueCode: string | null;
  incomingDuel: DuelPayload | null;
  incomingRoomCode: string | null;
  notebookFocus: number;
  onDesktopCategoryOpenChange: (open: boolean) => void;
  onCloseManualPwaOpen: () => void;
  onOpenPwaGuideModal: () => void;
  onDeferredPromptChange: (promptEvt: BeforeInstallPromptEvent | null) => void;
  onSetActiveDetailCard: (detail: ActiveDetailCard | null) => void;
  onSlideIndexChange: (slideIndex: number) => void;
  onActiveSlideChange: (slide: FeedSlideItem | null) => void;
  onQuizComplete: (
    results: boolean[],
    sourceCategories: string[],
    earnedXp: number,
    elapsedSec: number,
    usedQuestionIds: string[],
    usedSnapshots?: ChallengeQuestionSnapshot[],
    alreadyAwardedStepXp?: number
  ) => void;
  onSkipQuiz: () => void;
  onClearIncomingLeagueCode: () => void;
  onInviteDuelFromLeaderboard: () => void;
  onStartQuizMode: (choice: QuizModeChoice) => void;
  onClearIncomingRoomCode: () => void;
  onStartDuel: (config: DuelChallengeConfig) => void;
  onSelectCategoryFromConstellation: (cat: CategoryFilter) => void;
  onResetMemory: () => void;
  onRequestPwaInstall: () => void;
  onShareNicknameInteract: () => void;
  onUpdateNicknameFromShare: (nickname: string) => void;
  onCloseShareModal: () => void;
  onCloseOverlayToExplore: () => void;
  onDockSelectTab: (tab: DockTabId) => void;
}

export default function HomeTabStage({
  feedRef,
  activeTab,
  visitedTabs,
  ambientAccent,
  showExploreFeed,
  isExploreSubPageOpen,
  cookieBannerVisible,
  desktopCategoryOpen,
  langModalOpen,
  clientResetEpoch,
  maxSwipedCards,
  manualPwaOpen,
  hasStoryShareOpen,
  activeDetailCard,
  activeFact,
  activeSlide,
  seedFact,
  allFacts,
  deckFacts,
  mergedVocabulary,
  clilVocabPool,
  vocabLoading,
  usingLocalFallback,
  activeCategory,
  activeSuperGroup,
  vocabLevelFilter,
  suppressInitialFactSync,
  exploreSlideIndex,
  dailyTripleData,
  activeQuiz,
  quizLoading,
  shareModalData,
  incomingLeagueCode,
  incomingDuel,
  incomingRoomCode,
  notebookFocus,
  onDesktopCategoryOpenChange,
  onCloseManualPwaOpen,
  onOpenPwaGuideModal,
  onDeferredPromptChange,
  onSetActiveDetailCard,
  onSlideIndexChange,
  onActiveSlideChange,
  onQuizComplete,
  onSkipQuiz,
  onClearIncomingLeagueCode,
  onInviteDuelFromLeaderboard,
  onStartQuizMode,
  onClearIncomingRoomCode,
  onStartDuel,
  onSelectCategoryFromConstellation,
  onResetMemory,
  onRequestPwaInstall,
  onShareNicknameInteract,
  onUpdateNicknameFromShare,
  onCloseShareModal,
  onCloseOverlayToExplore,
  onDockSelectTab,
}: HomeTabStageProps) {
  const { lang, uiLang, targetLang, uiStrings, factTranslations, translatingFactKeys } =
    useLocaleState();
  const {
    memory,
    isDark,
    soundEnabled,
    mergedSavedFactIds,
    savedVocabWords,
    lockedFactIds,
    likedRevision,
    miniOnboardingDismissed,
    showWelcome,
    dailyCompleted,
    showQuizDot,
  } = useUserProgressState();
  const {
    setMemory,
    toggleSaveVocab,
    guessReward,
    earnXp,
    toggleNotifications,
    updateNickname,
    removeFavorite,
    dismissMiniOnboarding,
    playButtonPop,
    playSuccessSound,
    playWrongSound,
    playTickSound,
    playLeagueCelebrationSound,
  } = useUserProgressActions();
  const { chromeBlocked } = useOverlayState();
  const { dismissAllCardOverlays } = useOverlayActions();
  const {
    selectCategory,
    changeSuperGroup,
    openLanguageModal,
    openDuelFromCard,
    openStoryShare,
    openDailyTriple,
  } = useHomeNavigationActions();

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

  const isDetailFlipped = Boolean(activeDetailCard);
  const rearDetailFact = activeDetailCard?.fact ?? activeFact;
  const rearGifUrl = activeDetailCard?.resolvedGifUrl ?? rearDetailFact?.gifUrl ?? null;

  const feedStageId = 'feed-stage';
  const feedStageHref = '#' + feedStageId;

  return (
    <>
      <a
        href={feedStageHref}
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-toast focus:rounded-xl focus:bg-cik-cta focus:px-4 focus:py-2 focus:text-cik-on-cta"
      >
        {lang === 'tr' ? 'İçeriğe geç' : 'Skip to content'}
      </a>
      <main
        id={feedStageId}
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
          className={showExploreFeed ? 'flex h-full min-h-0 w-full flex-1 flex-col' : 'hidden'}
          aria-hidden={!showExploreFeed}
        >
          <ExploreTopHeader
            lang={lang}
            uiLang={uiLang}
            targetLang={targetLang}
            activeCategory={activeCategory}
            activeSuperGroup={activeSuperGroup}
            langModalOpen={langModalOpen}
            onCategoryDrawerOpenChange={onDesktopCategoryOpenChange}
            onSelectCategory={(cat) => {
              if (cat === 'all') {
                changeSuperGroup('all');
              } else {
                const owner = SUPER_GROUPS.find(
                  (g) => g.id !== 'all' && g.categories.includes(cat)
                );
                if (owner) changeSuperGroup(owner.id);
              }
              selectCategory(cat);
              requestAnimationFrame(() => feedRef.current?.scrollToTop());
            }}
            onSelectSuperGroup={(group) => {
              changeSuperGroup(group);
              if (activeCategory !== 'all') {
                selectCategory('all');
              }
              requestAnimationFrame(() => feedRef.current?.scrollToTop());
            }}
            onOpenLanguageModal={openLanguageModal}
            onOpenDailyTriple={openDailyTriple}
            onButtonPop={playButtonPop}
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
                  visible={
                    showExploreFeed && !showWelcome && !chromeBlocked && !miniOnboardingDismissed
                  }
                  xp={memory.xp}
                  lang={lang}
                  darkMode={isDark}
                  cookieAccepted={memory.cookieAccepted}
                  onSelectCategory={selectCategory}
                  onConsent={() => {
                    vibrateTap(12);
                    playButtonPop();
                    setMemory((prev) => {
                      const updated = { ...prev, cookieAccepted: true };
                      saveUserMemory(updated);
                      return updated;
                    });
                  }}
                  onDismiss={dismissMiniOnboarding}
                />

                <PwaInstallPrompt
                  key={`pwa-${clientResetEpoch}`}
                  lang={lang}
                  swipedCount={maxSwipedCards}
                  forceOpen={manualPwaOpen}
                  autoPromptEnabled={
                    showExploreFeed && !hasStoryShareOpen && !shareModalData && !showWelcome
                  }
                  onCloseForceOpen={onCloseManualPwaOpen}
                  onOpenInstallGuide={onOpenPwaGuideModal}
                  onDeferredPromptChange={onDeferredPromptChange}
                  onButtonPop={playButtonPop}
                />

                <div className="perspective-1000 relative h-full min-h-0 w-full flex-1">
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
                        vocabularyCards={mergedVocabulary}
                        clilVocabPool={clilVocabPool}
                        vocabLoading={vocabLoading}
                        activeCategory={activeCategory}
                        activeSuperGroup={activeSuperGroup}
                        vocabLevelFilter={vocabLevelFilter}
                        isExploreVisible={showExploreFeed && !showWelcome}
                        isOverlayOpen={
                          desktopCategoryOpen ||
                          langModalOpen ||
                          chromeBlocked ||
                          isDetailFlipped
                        }
                        suppressUrlSync={suppressInitialFactSync}
                        initialSlideIndex={exploreSlideIndex}
                        cookieBannerVisible={cookieBannerVisible}
                        onSlideIndexChange={onSlideIndexChange}
                        onActiveSlideChange={onActiveSlideChange}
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
                          onClose={() => onSetActiveDetailCard(null)}
                          onNextCard={() => {
                            onSetActiveDetailCard(null);
                            requestAnimationFrame(() => {
                              feedRef.current?.scrollToNext();
                            });
                          }}
                          onOpenDuel={(fact) => {
                            onSetActiveDetailCard(null);
                            openDuelFromCard(fact);
                          }}
                          onButtonPop={playButtonPop}
                          onEarnXp={(xpAmount) => earnXp(xpAmount, 'detail')}
                          onSuccessSound={playSuccessSound}
                          onWrongSound={playWrongSound}
                        />
                      ) : null}
                    </div>
                  </div>
                </div>

                {showExploreFeed && usingLocalFallback && (
                  <div
                    data-testid="local-fallback-notice"
                    className="pointer-events-none absolute inset-x-0 top-[calc(env(safe-area-inset-top,0px)+96px)] z-20 flex justify-center px-4 lg:top-4"
                  >
                    <span className="rounded-xl border border-cik-line bg-cik-bg-elevated/90 px-3 py-1 text-[10px] font-bold text-cik-text backdrop-blur-md">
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
                        toggleSaveVocab(activeSlide.card);
                      }
                    }}
                    onDetail={() => {
                      if (activeDetailCard) {
                        vibrateFlip(12);
                        playWhoosh(soundEnabled);
                        onSetActiveDetailCard(null);
                        return;
                      }
                      if (activeFact) {
                        vibrateFlip(12);
                        playWhoosh(soundEnabled);
                        onSetActiveDetailCard({
                          fact: activeFact,
                          resolvedGifUrl: activeFact.gifUrl ?? null,
                        });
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
                        openStoryShare(activeFact);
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
                      dismissAllCardOverlays();
                      feedRef.current?.scrollToPrev();
                    }}
                    onNext={() => {
                      vibrateTap(10);
                      dismissAllCardOverlays();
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
                        dismissAllCardOverlays();
                        feedRef.current?.scrollToPrev();
                      }}
                      onNext={() => {
                        vibrateTap(10);
                        dismissAllCardOverlays();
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
                  isCorrect ? playSuccessSound() : playWrongSound()
                }
                onTickSound={playTickSound}
                onButtonPop={playButtonPop}
                onStepXp={(xpDelta, sourceCat) =>
                  earnXp(xpDelta, sourceCat ? `quiz_step:${sourceCat}` : 'quiz_step')
                }
                onComplete={onQuizComplete}
                onSkip={onSkipQuiz}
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
              onClearInitialLeagueCode={onClearIncomingLeagueCode}
              onInviteDuel={onInviteDuelFromLeaderboard}
              onClose={onCloseOverlayToExplore}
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
              onDailyGuessReward={guessReward}
              onDailyTripleCompleteBonus={(xpDelta) =>
                earnXp(xpDelta, 'daily_triple_complete')
              }
              onSelectMode={onStartQuizMode}
              onClose={onCloseOverlayToExplore}
              onButtonPop={playButtonPop}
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
            onClearRoomCode={onClearIncomingRoomCode}
            onStartDuel={onStartDuel}
            onClose={onCloseOverlayToExplore}
            onButtonPop={playButtonPop}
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
              onUpdateNickname={updateNickname}
              onToggleNotifications={toggleNotifications}
              onSelectCategoryFromConstellation={onSelectCategoryFromConstellation}
              onRemoveFavorite={(factId) => removeFavorite(factId, allFacts)}
              onResetMemory={onResetMemory}
              onRequestPwaInstall={onRequestPwaInstall}
              onClose={onCloseOverlayToExplore}
              onButtonPop={playButtonPop}
              onCelebrateLeague={playLeagueCelebrationSound}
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
            onNicknameInteract={onShareNicknameInteract}
            onUpdateNickname={onUpdateNicknameFromShare}
            onButtonPop={playButtonPop}
            onClose={onCloseShareModal}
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
              onSelectTab={onDockSelectTab}
              chromeBlocked={chromeBlocked}
            />
          </div>
        )}
      </main>
    </>
  );
}
