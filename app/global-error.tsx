'use client';

import React, { useEffect } from 'react';
import { Home, RotateCcw } from 'lucide-react';
import { getErrorRecoveryContent, type ErrorRecoveryContent } from '@/lib/locale';
import { captureClientException } from '@/lib/sentryClient';
import { STATE_ILLUSTRATION_PATHS } from '@/utils/fluentAssets';
import './globals.css';

interface GlobalErrorProps {
  error: (Error & { digest?: string }) | unknown;
  reset?: () => void;
  retry?: () => void;
}

function extractDigest(error: unknown): string | undefined {
  if (error && typeof error === 'object' && 'digest' in error) {
    const raw = (error as { digest?: unknown }).digest;
    if (typeof raw === 'string') {
      return raw;
    }
  }
  return undefined;
}

function resolveSafeContent(digest?: string): ErrorRecoveryContent {
  try {
    return getErrorRecoveryContent({ digest });
  } catch {
    return getErrorRecoveryContent({ lang: 'tr', digest });
  }
}

export default function GlobalError({ error, reset, retry }: GlobalErrorProps) {
  const digest = extractDigest(error);
  const content = resolveSafeContent(digest);

  useEffect(() => {
    console.error('[Scrolly GlobalError Boundary]:', error);
    captureClientException(error, {
      boundary: 'global_error',
      digest,
    });
  }, [error, digest]);
  const handleRecover = () => {
    if (typeof retry === 'function') {
      retry();
      return;
    }
    if (typeof reset === 'function') {
      reset();
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  return (
    <html lang={content.lang}>
      <head>
        <title>{content.pageTitle}</title>
      </head>
      <body
        style={{ backgroundColor: '#F8FAFC', color: '#0F172A' }}
        className="flex min-h-screen w-full items-center justify-center bg-cik-bg px-4 py-12 font-sans text-cik-text antialiased sm:p-8"
      >
        <main
          style={{
            maxWidth: '460px',
            width: '100%',
            borderRadius: '1rem',
            border: '1px solid #E2E8F0',
            backgroundColor: '#FFFFFF',
            padding: '2.5rem 2rem 2rem',
            textAlign: 'center',
          }}
          className="flex w-full max-w-[460px] flex-col items-center rounded-sticker border border-cik-line bg-cik-surface px-7 pb-8 pt-10 text-center shadow-cozy sm:px-10 sm:pt-11"
        >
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
              onClick={handleRecover}
              style={{ backgroundColor: '#4F46E5', color: '#FFFFFF' }}
              className="cik-headline inline-flex h-11 w-full items-center justify-center gap-2 rounded-pill bg-cik-cta px-6 text-sm font-semibold text-cik-on-cta shadow-e1 transition-colors hover:opacity-95 sm:w-auto"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>{content.tryAgainLabel}</span>
            </button>
            <a
              href={content.homeHref}
              style={{ borderColor: '#E2E8F0', color: '#0F172A' }}
              className="cik-headline inline-flex h-11 w-full items-center justify-center gap-2 rounded-pill border border-cik-line bg-cik-surface px-6 text-sm font-semibold text-cik-text transition-colors hover:bg-cik-surface-2 sm:w-auto"
            >
              <Home className="h-4 w-4 text-cik-text-2" aria-hidden="true" />
              <span>{content.homeLabel}</span>
            </a>
          </div>

          <div className="flex w-full flex-col items-center gap-1.5 border-t border-cik-line pt-5">
            {content.digestLabel ? (
              <p className="font-mono text-xs text-cik-text-3">{content.digestLabel}</p>
            ) : null}
            <a
              href={content.supportHref}
              style={{ color: '#4F46E5' }}
              className="text-xs font-semibold text-cik-cta transition-colors hover:underline"
            >
              {content.supportLabel}
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
