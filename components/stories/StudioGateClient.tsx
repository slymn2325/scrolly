'use client';

import React, { useCallback, useEffect, useState } from 'react';
import DesktopLeftNav from '@/components/DesktopLeftNav';
import LazyAuthPrompt, { type AuthTriggerSource } from '@/components/LazyAuthPrompt';
import StoryStudioClient from '@/components/stories/StoryStudioClient';
import { AUTH_CHANGED_EVENT, fetchSession } from '@/lib/authClient';
import { writeLanguageCookie } from '@/lib/locale';
import type { AuthUserDto } from '@/types/auth';
import type { StoryLanguage } from '@/types/story';
import { loadUserMemory, saveUserMemory } from '@/utils/userMemory';

export default function StudioGateClient({
  initialLanguage = 'tr',
  initialCountry: _initialCountry = null,
}: {
  initialLanguage?: StoryLanguage;
  initialCountry?: string | null;
}) {
  const [language, setLanguage] = useState<StoryLanguage>(initialLanguage);
  const [sessionUser, setSessionUser] = useState<AuthUserDto | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [authTrigger, setAuthTrigger] = useState<AuthTriggerSource>('studio_publish');
  const [sidebarMem, setSidebarMem] = useState<{
    xp: number;
    streakDays: number;
    nickname: string | null;
    darkMode: boolean;
  }>({ xp: 0, streakDays: 0, nickname: null, darkMode: false });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const queryLang = new URLSearchParams(window.location.search).get('lang');
    const resolved: StoryLanguage =
      queryLang === 'en' || queryLang === 'tr' ? queryLang : initialLanguage;
    setLanguage(resolved);
    document.documentElement.lang = resolved;
    const mem = loadUserMemory();
    setSidebarMem({
      xp: mem.xp,
      streakDays: mem.streakDays,
      nickname: mem.nickname || null,
      darkMode: document.documentElement.classList.contains('dark'),
    });
  }, [initialLanguage]);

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

  const refreshSession = useCallback(async () => {
    const res = await fetchSession();
    setSessionUser(res.authenticated && res.user ? res.user : null);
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
    return () =>
      window.removeEventListener(AUTH_CHANGED_EVENT, handleAuthChanged as EventListener);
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
        currentXp={sessionUser?.xp ?? 0}
        onCloseModal={() => setAuthModalOpen(false)}
        onDismissNudge={() => {}}
        onOpenModalFromNudge={() => setAuthModalOpen(true)}
        onAuthenticated={(user) => {
          setSessionUser(user);
          setAuthModalOpen(false);
        }}
      />
    </div>
  );
}
