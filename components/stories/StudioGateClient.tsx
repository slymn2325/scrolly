'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import DesktopLeftNav from '@/components/DesktopLeftNav';
import MainLandmark from '@/components/cikartma/MainLandmark';
import LazyAuthPrompt from '@/components/LazyAuthPrompt';
import StoryStudioClient from '@/components/stories/StoryStudioClient';
import StudioLandingView from '@/components/stories/StudioLandingView';
import { AUTH_CHANGED_EVENT, fetchSession } from '@/lib/authClient';
import {
  getDirectionForLocale,
  normalizeAppLocale,
  normalizeLocale,
  readLanguageCookie,
  readUiLanguageCookie,
  writeLanguageCookie,
  type AppLocale,
} from '@/lib/locale';
import { getSyncUiStrings, loadUiStrings, type UiStrings } from '@/i18n/lazyLoader';
import type { AccountProgressSummary, AuthUserDto } from '@/types/auth';
import type { StoryLanguage } from '@/types/story';
import { loadUserMemory, saveUserMemory } from '@/utils/userMemory';

export default function StudioGateClient({
  initialCountry = null,
}: {
  initialCountry?: string | null;
}) {
  const [language, setLanguage] = useState<StoryLanguage>('tr');
  const [uiLang, setUiLang] = useState<AppLocale>('tr');
  const [uiStrings, setUiStrings] = useState<UiStrings>(() => getSyncUiStrings('tr'));
  const [checkingSession, setCheckingSession] = useState<boolean>(true);
  const [sessionUser, setSessionUser] = useState<AuthUserDto | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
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
    const queryAppLocale = normalizeAppLocale(queryLang);
    const cookieUiLang = readUiLanguageCookie();
    const cookieLang = readLanguageCookie();
    const mem = loadUserMemory();
    const memLang = mem.lang;
    const docAppLocale = normalizeAppLocale(document.documentElement.lang);
    const resolvedUiLang: AppLocale =
      queryAppLocale ?? cookieUiLang ?? memLang ?? docAppLocale ?? 'tr';
    const resolvedStoryLang: StoryLanguage =
      normalizeLocale(queryLang) ??
      normalizeLocale(resolvedUiLang) ??
      cookieLang ??
      memLang ??
      'en';
    setLanguage(resolvedStoryLang);
    setUiLang(resolvedUiLang);
    setUiStrings(getSyncUiStrings(resolvedUiLang));
    document.documentElement.lang = resolvedUiLang;
    document.documentElement.dir = getDirectionForLocale(resolvedUiLang);
    setSidebarMem({
      xp: mem.xp,
      streakDays: mem.streakDays,
      nickname: mem.nickname || null,
      darkMode: document.documentElement.classList.contains('dark'),
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadUiStrings(uiLang).then((strings) => {
      if (!cancelled) {
        setUiStrings(strings);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [uiLang]);

  const handleLanguageChange = useCallback((nextLang: StoryLanguage) => {
    setLanguage(nextLang);
    setUiLang(nextLang);
    setUiStrings(getSyncUiStrings(nextLang));
    writeLanguageCookie(nextLang);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = nextLang;
      document.documentElement.dir = getDirectionForLocale(nextLang);
    }
    const currentMem = loadUserMemory();
    if (currentMem.lang !== nextLang) {
      saveUserMemory({ ...currentMem, lang: nextLang });
    }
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
        onBindEmail={sessionUser ? undefined : () => setAuthModalOpen(true)}
        collapsible={Boolean(sessionUser)}
        defaultCollapsed={Boolean(sessionUser)}
      />

      <div className="min-w-0 flex-1 overflow-x-hidden">
        {checkingSession ? (
          <MainLandmark className="flex min-h-[100dvh] items-center justify-center bg-cik-bg text-cik-text">
            <div className="flex items-center gap-2.5 rounded-xl border border-cik-line bg-cik-surface px-4 py-2.5 text-xs font-bold text-cik-text-2 shadow-sm">
              <Loader2 className="h-4 w-4 animate-spin text-cik-cta" aria-hidden="true" />
              <span>{uiStrings.studioLoadingLabel}</span>
            </div>
          </MainLandmark>
        ) : sessionUser ? (
          <StoryStudioClient
            user={sessionUser}
            initialLanguage={language}
            uiLang={uiLang}
            uiStrings={uiStrings}
            initialCountry={initialCountry}
            onLanguageChange={handleLanguageChange}
            onSignedOut={() => setSessionUser(null)}
          />
        ) : (
          <StudioLandingView
            language={language}
            uiLang={uiLang}
            uiStrings={uiStrings}
            initialCountry={initialCountry}
            onChangeLanguage={handleLanguageChange}
            onOpenAuthModal={() => setAuthModalOpen(true)}
          />
        )}
      </div>

      <LazyAuthPrompt
        open={authModalOpen}
        nudgeOpen={false}
        nudgePlacement="hidden"
        trigger="manual"
        lang={language}
        uiLang={uiLang}
        uiStrings={uiStrings}
        currentXp={sessionUser?.xp ?? sidebarMem.xp}
        pendingMerge={pendingMerge}
        onPendingMergeCleared={() => setPendingMerge(null)}
        onCloseModal={() => setAuthModalOpen(false)}
        onDismissNudge={() => {}}
        onOpenModalFromNudge={() => setAuthModalOpen(true)}
        onAuthenticated={(user) => {
          setPendingMerge(null);
          setSessionUser(user);
          setAuthModalOpen(false);
        }}
      />
    </div>
  );
}
