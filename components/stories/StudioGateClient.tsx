'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import DesktopLeftNav from '@/components/DesktopLeftNav';
import LazyAuthPrompt, { type AuthTriggerSource } from '@/components/LazyAuthPrompt';
import StoryStudioClient from '@/components/stories/StoryStudioClient';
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
  initialLanguage = 'tr',
  initialCountry = null,
}: {
  initialLanguage?: StoryLanguage;
  initialCountry?: string | null;
}) {
  const [language, setLanguage] = useState<StoryLanguage>(initialLanguage);
  const [uiLang, setUiLang] = useState<AppLocale>(initialLanguage);
  const [uiStrings, setUiStrings] = useState<UiStrings>(() => getSyncUiStrings(initialLanguage));
  const [sessionUser, setSessionUser] = useState<AuthUserDto | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const sessionAbortRef = useRef<AbortController | null>(null);
  const [authTrigger, setAuthTrigger] = useState<AuthTriggerSource>('studio_publish');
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
      queryAppLocale ?? cookieUiLang ?? memLang ?? docAppLocale ?? initialLanguage;
    const resolvedStoryLang: StoryLanguage =
      normalizeLocale(queryLang) ??
      normalizeLocale(resolvedUiLang) ??
      cookieLang ??
      memLang ??
      initialLanguage;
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
  }, [initialLanguage]);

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
    sessionAbortRef.current?.abort();
    const controller = new AbortController();
    sessionAbortRef.current = controller;

    const res = await fetchSession({ signal: controller.signal });
    if (controller.signal.aborted) return;

    if (!res.ok) {
      return;
    }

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
  }, []);

  useEffect(() => {
    void refreshSession();

    const handleAuthChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ user?: AuthUserDto | null }>).detail;
      if (detail && 'user' in detail) {
        setSessionUser(detail.user ?? null);
      } else {
        void refreshSession();
      }
    };

    window.addEventListener(AUTH_CHANGED_EVENT, handleAuthChanged as EventListener);
    return () => {
      sessionAbortRef.current?.abort();
      window.removeEventListener(AUTH_CHANGED_EVENT, handleAuthChanged as EventListener);
    };
  }, [refreshSession]);

  const handleRequireAuth = useCallback((trigger: AuthTriggerSource = 'studio_publish') => {
    setAuthTrigger(trigger);
    setAuthModalOpen(true);
  }, []);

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
        onBindEmail={sessionUser ? undefined : () => handleRequireAuth('manual')}
        collapsible={true}
        defaultCollapsed={Boolean(sessionUser)}
      />

      <div className="min-w-0 flex-1 overflow-x-hidden">
        <StoryStudioClient
          user={sessionUser}
          initialLanguage={language}
          uiLang={uiLang}
          uiStrings={uiStrings}
          initialCountry={initialCountry}
          onLanguageChange={handleLanguageChange}
          onRequireAuth={handleRequireAuth}
          onSignedOut={() => setSessionUser(null)}
        />
      </div>

      <LazyAuthPrompt
        open={authModalOpen}
        nudgeOpen={false}
        nudgePlacement="hidden"
        trigger={authTrigger}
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
