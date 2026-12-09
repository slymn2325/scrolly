'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import DesktopLeftNav from '@/components/DesktopLeftNav';
import LazyAuthPrompt, {
  isStudioAuthTrigger,
  type AuthTriggerSource,
} from '@/components/LazyAuthPrompt';
import StoryStudioClient from '@/components/stories/StoryStudioClient';
import StudioLandingView from '@/components/stories/StudioLandingView';
import { AUTH_CHANGED_EVENT, fetchSession } from '@/lib/authClient';
import { readLanguageCookie, writeLanguageCookie } from '@/lib/locale';
import {
  isStudioGuestModeActive,
  loadStudioGuestDraft,
  setStudioGuestModeActive,
} from '@/lib/studioGuestDraft';
import type { AccountProgressSummary, AuthUserDto } from '@/types/auth';
import type { StoryLanguage } from '@/types/story';
import { loadUserMemory, saveUserMemory } from '@/utils/userMemory';

export default function StudioGateClient({
  initialCountry = null,
}: {
  initialCountry?: string | null;
}) {
  const [language, setLanguage] = useState<StoryLanguage>('tr');
  const [checkingSession, setCheckingSession] = useState<boolean>(true);
  const [sessionUser, setSessionUser] = useState<AuthUserDto | null>(null);
  const [guestMode, setGuestMode] = useState<boolean>(false);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [authTrigger, setAuthTrigger] = useState<AuthTriggerSource>('studio_account');
  const [pendingMerge, setPendingMerge] = useState<{
    existingAccountSummary: AccountProgressSummary;
    guestSummary: AccountProgressSummary;
  } | null>(null);
  const [sidebarMem, setSidebarMem] = useState<{
    xp: number;
    streakDays: number;
    nickname: string | null;
    darkMode: boolean;
  }>({ xp: 0, streakDays: 0, nickname: null, darkMode: false });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const queryLang = new URLSearchParams(window.location.search).get('lang');
    const cookieLang = readLanguageCookie();
    const mem = loadUserMemory();
    const memLang = mem.lang;
    const docLang = document.documentElement.lang === 'en' ? 'en' : 'tr';
    const resolved: StoryLanguage =
      queryLang === 'en' || queryLang === 'tr'
        ? queryLang
        : cookieLang || memLang || docLang || 'tr';
    setLanguage(resolved);
    document.documentElement.lang = resolved;
    if (isStudioGuestModeActive() || Boolean(loadStudioGuestDraft())) {
      setGuestMode(true);
    }
    setSidebarMem({
      xp: mem.xp,
      streakDays: mem.streakDays,
      nickname: mem.nickname || null,
      darkMode: document.documentElement.classList.contains('dark'),
    });
  }, []);

  const handleLanguageChange = useCallback((nextLang: StoryLanguage) => {
    setLanguage(nextLang);
    writeLanguageCookie(nextLang);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = nextLang;
    }
    const currentMem = loadUserMemory();
    if (currentMem.lang !== nextLang) {
      saveUserMemory({ ...currentMem, lang: nextLang });
    }
  }, []);

  const openAuthModal = useCallback((trigger: AuthTriggerSource) => {
    setAuthTrigger(trigger);
    setAuthModalOpen(true);
  }, []);

  const handleEnterGuestStudio = useCallback(() => {
    setStudioGuestModeActive(true);
    setGuestMode(true);
  }, []);

  const refreshSession = useCallback(async () => {
    const res = await fetchSession();
    if (res.authenticated && res.user) {
      setPendingMerge(null);
      setSessionUser(res.user);
    } else {
      setSessionUser(null);
      if (res.pendingMergeChoice && res.existingAccountSummary && res.guestSummary) {
        setPendingMerge({
          existingAccountSummary: res.existingAccountSummary,
          guestSummary: res.guestSummary,
        });
        setAuthModalOpen(true);
      } else {
        setPendingMerge(null);
      }
    }
    setCheckingSession(false);
  }, []);

  useEffect(() => {
    void refreshSession();

    const handleAuthChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ user?: AuthUserDto | null }>).detail;
      if (detail && 'user' in detail) {
        setSessionUser(detail.user ?? null);
        setCheckingSession(false);
      } else {
        void refreshSession();
      }
    };

    window.addEventListener(AUTH_CHANGED_EVENT, handleAuthChanged as EventListener);
    return () =>
      window.removeEventListener(AUTH_CHANGED_EVENT, handleAuthChanged as EventListener);
  }, [refreshSession]);

  const inStudioWorkspace = Boolean(sessionUser || guestMode);

  return (
    <div className="flex min-h-[100dvh] w-full min-w-0 overflow-x-hidden bg-cik-bg text-cik-text">
      <DesktopLeftNav
        activeRoute="studio"
        activeTab="explore"
        lang={language}
        darkMode={sidebarMem.darkMode}
        showQuizDot={false}
        xp={sessionUser?.xp ?? sidebarMem.xp}
        streakDays={sidebarMem.streakDays}
        accountLabel={sessionUser?.nickname ?? sidebarMem.nickname}
        accountEmail={sessionUser?.email ?? null}
        onBindEmail={sessionUser ? undefined : () => openAuthModal('manual')}
        collapsible={inStudioWorkspace}
        defaultCollapsed={Boolean(sessionUser)}
      />

      <div className="min-w-0 flex-1 overflow-x-hidden">
        {checkingSession ? (
          <main className="flex min-h-[100dvh] items-center justify-center bg-cik-bg text-cik-text">
            <div className="flex items-center gap-2.5 rounded-xl border border-cik-line bg-cik-surface px-4 py-2.5 text-xs font-bold text-cik-text-2 shadow-sm">
              <Loader2 className="h-4 w-4 animate-spin text-cik-cta" aria-hidden="true" />
              <span>{language === 'tr' ? 'Stüdyo hazırlanıyor...' : 'Loading Studio...'}</span>
            </div>
          </main>
        ) : inStudioWorkspace ? (
          <StoryStudioClient
            user={sessionUser}
            initialLanguage={language}
            authModalOpen={authModalOpen}
            initialCountry={initialCountry}
            onLanguageChange={handleLanguageChange}
            onRequestAuth={openAuthModal}
            onSignedOut={() => {
              setSessionUser(null);
              setGuestMode(false);
              setStudioGuestModeActive(false);
            }}
          />
        ) : (
          <StudioLandingView
            language={language}
            initialCountry={initialCountry}
            onChangeLanguage={handleLanguageChange}
            onEnterGuestStudio={handleEnterGuestStudio}
            onOpenAuthModal={() => openAuthModal('studio_account')}
          />
        )}
      </div>

      <LazyAuthPrompt
        open={authModalOpen}
        nudgeOpen={false}
        nudgePlacement="hidden"
        trigger={authTrigger}
        lang={language}
        currentXp={isStudioAuthTrigger(authTrigger) ? 0 : (sessionUser?.xp ?? sidebarMem.xp)}
        pendingMerge={pendingMerge}
        onPendingMergeCleared={() => setPendingMerge(null)}
        onCloseModal={() => setAuthModalOpen(false)}
        onDismissNudge={() => {}}
        onOpenModalFromNudge={() => setAuthModalOpen(true)}
        onAuthenticated={(user) => {
          setPendingMerge(null);
          setSessionUser(user);
          setStudioGuestModeActive(false);
          setAuthModalOpen(false);
        }}
      />
    </div>
  );
}
