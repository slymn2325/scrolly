'use client';

import React, { useEffect, useState } from 'react';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';
import { translations, type Language } from '@/i18n/translations';
import { resolveRecoveryHomePath, resolveRecoveryLocale } from '@/lib/recoveryLocale';
import { captureClientException } from '@/lib/sentryClient';
import { resolveRecoveryDarkMode } from '@/lib/theme';
import './globals.css';

interface GlobalErrorProps {
  error: (Error & { digest?: string }) | unknown;
  reset?: () => void;
  retry?: () => void;
}

const GLOBAL_ERROR_THEME_BOOTSTRAP = `
try {
  var raw = window.localStorage ? window.localStorage.getItem('merak_user_state_v1') : null;
  var parsed = raw ? JSON.parse(raw) : null;
  var appearance = parsed && parsed.appearance;
  var osDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  var wantDark = false;
  if (appearance === 'dark') wantDark = true;
  else if (appearance === 'light') wantDark = false;
  else if (appearance === 'system') wantDark = !!osDark;
  else if (parsed && parsed.themeCustomized === true && parsed.darkMode === true) wantDark = true;
  document.documentElement.classList.toggle('dark', wantDark);
} catch (e) {}
`.trim();

export default function GlobalError({ error, reset, retry }: GlobalErrorProps) {
  const [lang, setLang] = useState<Language>(() => resolveRecoveryLocale());
  const [isDark, setIsDark] = useState<boolean>(() => resolveRecoveryDarkMode());

  useEffect(() => {
    const resolvedLang = resolveRecoveryLocale();
    const resolvedDark = resolveRecoveryDarkMode();
    setLang(resolvedLang);
    setIsDark(resolvedDark);
    document.documentElement.lang = resolvedLang;
    document.documentElement.classList.toggle('dark', resolvedDark);
    document.documentElement.style.colorScheme = resolvedDark ? 'dark' : 'light';
  }, []);

  useEffect(() => {
    console.error('[Scrolly GlobalError Boundary]:', error);
    const digest =
      typeof error === 'object' && error !== null && 'digest' in error && typeof (error as { digest?: unknown }).digest === 'string'
        ? (error as { digest: string }).digest
        : undefined;
    captureClientException(error, {
      boundary: 'global_error',
      digest,
    });
  }, [error]);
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

  const t = translations[lang];
  const homePath = resolveRecoveryHomePath(lang);
  const hasMessage = error instanceof Error ? Boolean(error.message) : Boolean(error);

  const palette = isDark
    ? {
        bg: '#090D16',
        surface: '#111827',
        border: '#1F2937',
        text: '#F8FAFC',
        textSecondary: '#94A3B8',
        iconBg: 'rgba(79, 70, 229, 0.16)',
        iconColor: '#818CF8',
        ctaBg: '#6366F1',
        ctaText: '#FFFFFF',
      }
    : {
        bg: '#F8FAFC',
        surface: '#FFFFFF',
        border: '#E2E8F0',
        text: '#0F172A',
        textSecondary: '#475569',
        iconBg: '#EEF2FF',
        iconColor: '#4F46E5',
        ctaBg: '#4F46E5',
        ctaText: '#FFFFFF',
      };

  return (
    <html lang={lang} className={isDark ? 'dark' : undefined} suppressHydrationWarning>
      <head>
        <title>{t.errorPageTitle}</title>
        <script
          dangerouslySetInnerHTML={{
            __html: GLOBAL_ERROR_THEME_BOOTSTRAP,
          }}
        />
      </head>
      <body
        data-theme={isDark ? 'dark' : 'light'}
        style={{ backgroundColor: palette.bg, color: palette.text }}
        className="flex min-h-screen items-center justify-center bg-cik-bg p-6 font-sans text-cik-text antialiased"
      >
        <main
          role="alert"
          data-testid="global-error-card"
          style={{
            maxWidth: '28rem',
            width: '100%',
            borderRadius: '1.5rem',
            border: `1px solid ${palette.border}`,
            backgroundColor: palette.surface,
            padding: '2rem 1.75rem',
            textAlign: 'center',
          }}
          className="w-full max-w-md rounded-sticker border border-cik-line bg-cik-surface px-7 py-8 text-center shadow-e2"
        >
          <div
            style={{
              backgroundColor: palette.iconBg,
              borderColor: palette.border,
              color: palette.iconColor,
            }}
            className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full border border-cik-line bg-cik-pink text-cik-cta"
            aria-hidden="true"
          >
            <AlertTriangle className="h-6 w-6" strokeWidth={2} />
          </div>

          <h1 className="text-xl font-bold tracking-tight text-cik-text">
            {t.errorGlobalHeading}
          </h1>

          <p
            style={{ color: palette.textSecondary }}
            className="mt-2.5 text-sm leading-relaxed text-cik-text-2"
          >
            {hasMessage ? t.errorGlobalDescWithMessage : t.errorGlobalDescGeneric}
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleRecover}
              data-testid="global-error-retry-btn"
              style={{ backgroundColor: palette.ctaBg, color: palette.ctaText }}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-pill bg-cik-cta px-5 py-2.5 text-sm font-semibold text-cik-on-cta shadow-sm transition-colors hover:opacity-95"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>{t.errorRetryBtn}</span>
            </button>
            <a
              href={homePath}
              data-testid="global-error-home-link"
              style={{
                borderColor: palette.border,
                backgroundColor: palette.surface,
                color: palette.text,
              }}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-pill border border-cik-line bg-cik-surface px-5 py-2.5 text-sm font-semibold text-cik-text transition-colors hover:bg-cik-surface-2"
            >
              <Home className="h-4 w-4" aria-hidden="true" />
              <span>{t.errorHomeBtn}</span>
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
