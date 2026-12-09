'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';
import DesktopLeftNav from '@/components/DesktopLeftNav';
import LazyAuthPrompt from '@/components/LazyAuthPrompt';
import StoryStudioClient from '@/components/stories/StoryStudioClient';
import StudioLandingView from '@/components/stories/StudioLandingView';
import { AUTH_CHANGED_EVENT, fetchSession } from '@/lib/authClient';
import { readLanguageCookie, writeLanguageCookie } from '@/lib/locale';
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
  const [sessionError, setSessionError] = useState<'timeout' | 'network' | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const sessionAbortRef = useRef<AbortController | null>(null);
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

  const refreshSession = useCallback(async (options?: { showSpinner?: boolean }) => {
    sessionAbortRef.current?.abort();
    const controller = new AbortController();
    sessionAbortRef.current = controller;

    if (options?.showSpinner) {
      setCheckingSession(true);
    }
    setSessionError(null);

    const res = await fetchSession({ signal: controller.signal });
    if (controller.signal.aborted) return;

    if (!res.ok) {
      setCheckingSession(false);
      setSessionError(res.timedOut ? 'timeout' : 'network');
      return;
    }

    setSessionError(null);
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
        setSessionError(null);
        setCheckingSession(false);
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
          <main className="flex min-h-[100dvh] items-center justify-center bg-cik-bg text-cik-text">
            <div className="flex items-center gap-2.5 rounded-xl border border-cik-line bg-cik-surface px-4 py-2.5 text-xs font-bold text-cik-text-2 shadow-sm">
              <Loader2 className="h-4 w-4 animate-spin text-cik-cta" aria-hidden="true" />
              <span>{language === 'tr' ? 'Stüdyo hazırlanıyor...' : 'Loading Studio...'}</span>
            </div>
          </main>
        ) : sessionUser ? (
          <StoryStudioClient
            user={sessionUser}
            initialLanguage={language}
            initialCountry={initialCountry}
            onLanguageChange={handleLanguageChange}
            onSignedOut={() => setSessionUser(null)}
          />
        ) : sessionError ? (
          <main
            data-testid="studio-session-error"
            className="flex min-h-[100dvh] items-center justify-center bg-cik-bg px-4 text-cik-text"
          >
            <div
              role="alert"
              className="flex w-full max-w-md flex-col items-center gap-4 rounded-2xl border border-cik-line bg-cik-surface p-6 text-center shadow-sm"
            >
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-cik-rose text-cik-rose-text">
                <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h1 className="font-display text-base font-bold text-cik-text">
                  {sessionError === 'timeout'
                    ? language === 'tr'
                      ? 'Oturum kontrolü zaman aşımına uğradı'
                      : 'Session check timed out'
                    : language === 'tr'
                      ? 'Stüdyo bağlantısı kurulamadı'
                      : 'Could not connect to Studio'}
                </h1>
                <p className="text-xs leading-relaxed text-cik-text-2">
                  {sessionError === 'timeout'
                    ? language === 'tr'
                      ? 'Bağlantın yavaş görünüyor. Stüdyoyu açmak için tekrar deneyebilirsin.'
                      : 'Your connection seems slow. Try again to open Story Studio.'
                    : language === 'tr'
                      ? 'Oturum bilgisi doğrulanamadı. İnternet bağlantını kontrol edip tekrar dene.'
                      : 'We could not verify your session. Check your connection and try again.'}
                </p>
              </div>
              <button
                type="button"
                data-testid="studio-session-retry-btn"
                onClick={() => void refreshSession({ showSpinner: true })}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-cik-cta px-5 text-xs font-bold text-cik-on-cta shadow-sm transition-opacity hover:opacity-95 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-cik-focus"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>{language === 'tr' ? 'Tekrar Dene' : 'Try Again'}</span>
              </button>
            </div>
          </main>
        ) : (
          <StudioLandingView
            language={language}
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
