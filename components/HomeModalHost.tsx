'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import { AnimatePresence, motion } from 'framer-motion';
import CookieBanner from '@/components/CookieBanner';
import type { DockTabId } from '@/components/IosFloatingIslandDock';
import LanguagePickerModal from '@/components/LanguagePickerModal';
import StoryShareModal from '@/components/StoryShareModal';
import { useLocaleActions, useLocaleState } from '@/contexts/LocaleProvider';
import { useUserProgressActions, useUserProgressState } from '@/contexts/UserProgressProvider';
import type { FactCard } from '@/types/fact';

const WelcomeExploreModal = dynamic(() => import('@/components/WelcomeExploreModal'), {
  ssr: false,
});
const PwaInstallGuideModal = dynamic(() => import('@/components/PwaInstallGuideModal'), {
  ssr: false,
});
const LazyAuthPrompt = dynamic(() => import('@/components/LazyAuthPrompt'), { ssr: false });

export interface HomeModalHostProps {
  activeTab: DockTabId;
  activeQuizOpen: boolean;
  cookieBannerVisible: boolean;
  showPwaGuideModal: boolean;
  onClosePwaGuideModal: () => void;
  storyShareFact: FactCard | null;
  onCloseStoryShare: () => void;
  langModalOpen: boolean;
  onCloseLangModal: () => void;
  activeVocabCardId?: string | null;
}

export default function HomeModalHost({
  activeTab,
  activeQuizOpen,
  cookieBannerVisible,
  showPwaGuideModal,
  onClosePwaGuideModal,
  storyShareFact,
  onCloseStoryShare,
  langModalOpen,
  onCloseLangModal,
  activeVocabCardId,
}: HomeModalHostProps) {
  const { lang, uiLang, nativeLang, targetLang, cefrLevel, uiStrings, factTranslations } =
    useLocaleState();
  const { changeLang, changeUiLang, changeLanguagePair } = useLocaleActions();
  const {
    memory,
    authUser,
    isDark,
    toastMessage,
    authPromptOpen,
    pendingMerge,
    authNudgeOpen,
    authTrigger,
    showWelcome,
  } = useUserProgressState();
  const {
    closeAuthPrompt,
    clearPendingMerge,
    dismissAuthNudge,
    openAuthFromNudge,
    handleAuthenticated,
    acceptCookies,
    declineCookies,
    dismissCookies,
    completeWelcome,
    playButtonPop,
  } = useUserProgressActions();

  return (
    <>
      {showWelcome ? (
        <WelcomeExploreModal
          open
          lang={lang}
          initialNickname={memory.nickname}
          onStart={completeWelcome}
        />
      ) : null}

      {showPwaGuideModal ? (
        <PwaInstallGuideModal
          open
          lang={lang}
          darkMode={isDark}
          onClose={onClosePwaGuideModal}
          onButtonPop={playButtonPop}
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
        onClose={onCloseStoryShare}
        onButtonPop={playButtonPop}
      />

      <LanguagePickerModal
        open={langModalOpen}
        lang={lang}
        uiLang={uiLang}
        nativeLang={nativeLang}
        targetLang={targetLang}
        cefrLevel={cefrLevel}
        onClose={onCloseLangModal}
        onChangeLang={(nextLang) => changeLang(nextLang, { activeVocabCardId })}
        onChangeUiLang={(nextUi) => changeUiLang(nextUi, { activeVocabCardId })}
        onChangeLanguagePair={(nextPair) => changeLanguagePair(nextPair, { activeVocabCardId })}
      />

      {/* Rendered directly under desktop shell so lg:right-6 lg:bottom-6 docks outside the centered stage */}
      <CookieBanner
        lang={lang}
        visible={cookieBannerVisible}
        onAccept={acceptCookies}
        onDecline={declineCookies}
        onDismiss={dismissCookies}
      />

      {authPromptOpen || authNudgeOpen ? (
        <LazyAuthPrompt
          open={authPromptOpen}
          nudgeOpen={
            authNudgeOpen &&
            !authUser &&
            !showWelcome &&
            !activeQuizOpen &&
            (activeTab === 'leaderboard' || activeTab === 'diploma')
          }
          nudgePlacement={
            activeTab === 'diploma' || activeTab === 'leaderboard' ? 'page-top' : 'hidden'
          }
          trigger={authTrigger}
          lang={lang}
          darkMode={isDark}
          currentXp={memory.xp}
          pendingMerge={pendingMerge}
          onPendingMergeCleared={clearPendingMerge}
          onCloseModal={closeAuthPrompt}
          onDismissNudge={dismissAuthNudge}
          onOpenModalFromNudge={openAuthFromNudge}
          onAuthenticated={handleAuthenticated}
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
    </>
  );
}
