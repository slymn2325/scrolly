'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { Home, RotateCcw } from 'lucide-react';
import type { Language } from '@/i18n/translations';
import { getErrorRecoveryContent } from '@/lib/locale';
import { captureClientException } from '@/lib/sentryClient';
import { STATE_ILLUSTRATION_PATHS } from '@/utils/fluentAssets';

export interface ErrorFallbackViewProps {
  error: Error & { digest?: string };
  reset: () => void;
  lang?: Language;
  fallbackTitle?: string;
}

export default function ErrorFallbackView({
  error,
  reset,
  lang,
  fallbackTitle,
}: ErrorFallbackViewProps) {
  useEffect(() => {
    console.error('[Scrolly Error Boundary]:', error);
    captureClientException(error, {
      boundary: 'route_error',
      lang,
      digest: error?.digest,
    });
  }, [error, lang]);

  const content = getErrorRecoveryContent({
    lang,
    fallbackTitle,
    digest: error?.digest,
  });

  return (
    <main className="flex min-h-screen w-full flex-col items-center justify-center bg-cik-bg px-4 py-12 text-center text-cik-text sm:p-8">
      <div className="flex w-full max-w-[460px] flex-col items-center rounded-sticker border border-cik-line bg-cik-surface px-7 pb-8 pt-10 text-center shadow-cozy sm:px-10 sm:pt-11">
        <div className="mb-6 flex items-center justify-center" aria-hidden="true">
          <img
            src={STATE_ILLUSTRATION_PATHS.errorWarning}
            alt=""
            width={72}
            height={72}
            decoding="async"
            className="h-[72px] w-[72px] object-contain"
          />
        </div>

        <h1 className="cik-title-1 mb-2.5 text-cik-text">{content.heading}</h1>
        <p className="cik-body mb-7 max-w-[320px] text-cik-text-2">{content.subtitle}</p>

        <div className="mb-8 flex w-full flex-col items-center justify-center gap-3 sm:flex-row">
          <button
            type="button"
            onClick={reset}
            className="cik-headline inline-flex h-11 w-full items-center justify-center gap-2 rounded-pill bg-cik-cta px-6 text-sm font-semibold text-cik-on-cta shadow-e1 transition-colors hover:opacity-95 sm:w-auto"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>{content.tryAgainLabel}</span>
          </button>
          <Link
            href={content.homeHref}
            className="cik-headline inline-flex h-11 w-full items-center justify-center gap-2 rounded-pill border border-cik-line bg-cik-surface px-6 text-sm font-semibold text-cik-text transition-colors hover:bg-cik-surface-2 sm:w-auto"
          >
            <Home className="h-4 w-4 text-cik-text-2" aria-hidden="true" />
            <span>{content.homeLabel}</span>
          </Link>
        </div>

        <div className="flex w-full flex-col items-center gap-1.5 border-t border-cik-line pt-5">
          {content.digestLabel ? (
            <p className="font-mono text-xs text-cik-text-3">{content.digestLabel}</p>
          ) : null}
          <Link
            href={content.supportHref}
            className="text-xs font-semibold text-cik-cta transition-colors hover:underline"
          >
            {content.supportLabel}
          </Link>
        </div>
      </div>
    </main>
  );
}
