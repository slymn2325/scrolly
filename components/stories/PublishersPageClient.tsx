'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import LazyAuthPrompt from '@/components/LazyAuthPrompt';
import StudioLandingView from '@/components/stories/StudioLandingView';
import { fetchSession } from '@/lib/authClient';
import { writeLanguageCookie } from '@/lib/locale';
import type { AuthUserDto } from '@/types/auth';
import type { StoryLanguage } from '@/types/story';
import { loadUserMemory, saveUserMemory } from '@/utils/userMemory';

export default function PublishersPageClient({
  initialLanguage = 'tr',
  initialCountry = null,
}: {
  initialLanguage?: StoryLanguage;
  initialCountry?: string | null;
}) {
  const router = useRouter();
  const [language, setLanguage] = useState<StoryLanguage>(initialLanguage);
  const [sessionUser, setSessionUser] = useState<AuthUserDto | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const queryLang = new URLSearchParams(window.location.search).get('lang');
    const resolved: StoryLanguage =
      queryLang === 'en' || queryLang === 'tr' ? queryLang : initialLanguage;
    setLanguage(resolved);
    document.documentElement.lang = resolved;
  }, [initialLanguage]);

  useEffect(() => {
    void fetchSession().then((res) => {
      setSessionUser(res.authenticated && res.user ? res.user : null);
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

  const handleEnterStudio = useCallback(() => {
    if (sessionUser) {
      router.push(language === 'en' ? '/studio?lang=en' : '/studio');
      return;
    }
    setAuthModalOpen(true);
  }, [language, router, sessionUser]);

  return (
    <>
      <StudioLandingView
        language={language}
        initialCountry={initialCountry}
        onChangeLanguage={handleLanguageChange}
        onOpenAuthModal={handleEnterStudio}
      />

      <LazyAuthPrompt
        open={authModalOpen}
        nudgeOpen={false}
        nudgePlacement="hidden"
        trigger="studio_publish"
        lang={language}
        currentXp={sessionUser?.xp ?? 0}
        onCloseModal={() => setAuthModalOpen(false)}
        onDismissNudge={() => {}}
        onOpenModalFromNudge={() => setAuthModalOpen(true)}
        onAuthenticated={(user) => {
          setSessionUser(user);
          setAuthModalOpen(false);
          router.push(language === 'en' ? '/studio?lang=en' : '/studio');
        }}
      />
    </>
  );
}
