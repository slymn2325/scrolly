'use client';

import React, { useEffect, useState } from 'react';
import ErrorFallbackView from '@/components/ErrorFallbackView';
import type { Language } from '@/i18n/translations';
import { resolveRecoveryLocale } from '@/lib/recoveryLocale';

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function ErrorPage({ error, reset }: ErrorPageProps) {
  const [lang, setLang] = useState<Language>(() => resolveRecoveryLocale());

  useEffect(() => {
    setLang(resolveRecoveryLocale());
  }, []);

  return <ErrorFallbackView error={error} reset={reset} lang={lang} />;
}
