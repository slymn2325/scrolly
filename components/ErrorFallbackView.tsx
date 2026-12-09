'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';
import { translations, type Language } from '@/i18n/translations';
import { resolveRecoveryHomePath, resolveRecoveryLocale } from '@/lib/recoveryLocale';
import { captureClientException } from '@/lib/sentryClient';

interface ErrorFallbackViewProps {
  error: Error & { digest?: string };
  reset: () => void;
  lang?: Language;
  title?: string;
  description?: string;
}

export default function ErrorFallbackView({
  error,
  reset,
  lang,
  title,
  description,
}: ErrorFallbackViewProps) {
  const [detectedLang, setDetectedLang] = useState<Language>(() => lang ?? resolveRecoveryLocale());

  useEffect(() => {
    if (lang) {
      setDetectedLang(lang);
      return;
    }
    setDetectedLang(resolveRecoveryLocale());
  }, [lang]);

  useEffect(() => {
    console.error('[Scrolly Error Boundary]:', error);
    captureClientException(error, {
      boundary: 'route_error',
      lang,
      digest: error?.digest,
    });
  }, [error, lang]);

  const resolvedLang = lang ?? detectedLang;
  const t = translations[resolvedLang];
  const homePath = resolveRecoveryHomePath(resolvedLang);

  return (
    <main
      role="alert"
      data-testid="error-fallback-view"
      className="flex min-h-screen flex-col items-center justify-center bg-cik-bg px-4 py-16 text-center text-cik-text"
    >
      <div className="w-full max-w-md rounded-sticker border border-cik-line bg-cik-surface px-7 py-9 shadow-e2">
        <div
          className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full border border-cik-line bg-cik-pink text-cik-cta"
          aria-hidden="true"
        >
          <AlertTriangle className="h-6 w-6" strokeWidth={2} />
        </div>

        <h1 className="cik-title-2 tracking-tight text-cik-text">
          {title || t.errorFallbackTitle}
        </h1>
        <p className="cik-body mx-auto mt-2.5 max-w-xs text-cik-text-2">
          {description || t.errorFallbackDescription}
        </p>

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={reset}
            data-testid="error-fallback-retry-btn"
            className="cik-headline inline-flex h-11 items-center justify-center gap-2 rounded-pill bg-cik-cta px-5 text-cik-on-cta shadow-sm transition-colors hover:bg-accent-hover"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>{t.errorRetryBtn}</span>
          </button>
          <Link
            href={homePath}
            data-testid="error-fallback-home-link"
            className="cik-headline inline-flex h-11 items-center justify-center gap-2 rounded-pill border border-cik-line bg-cik-surface px-5 text-cik-text transition-colors hover:bg-cik-surface-2"
          >
            <Home className="h-4 w-4" aria-hidden="true" />
            <span>{t.errorHomeBtn}</span>
          </Link>
        </div>
      </div>
    </main>
  );
}
