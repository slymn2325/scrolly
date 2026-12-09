'use client';

import React from 'react';
import { Globe } from 'lucide-react';
import Button from '@/components/cikartma/Button';
import { getLanguageMeta, type EnabledLanguageCode } from '@/lib/languages';
import { getUiChromeCopy } from '@/lib/uiChromeCopy';

interface LanguageSwitchButtonProps {
  uiLang: EnabledLanguageCode;
  targetLang?: EnabledLanguageCode;
  variant: 'desktop' | 'mobile';
  expanded?: boolean;
  disabled?: boolean;
  onClick: () => void;
  testId?: string;
}

export default function LanguageSwitchButton({
  uiLang,
  targetLang,
  variant,
  expanded,
  disabled = false,
  onClick,
  testId,
}: LanguageSwitchButtonProps) {
  const chrome = getUiChromeCopy(uiLang);
  const arrow = getLanguageMeta(uiLang)?.dir === 'rtl' ? '←' : '→';
  const resolvedTestId =
    testId ?? (variant === 'desktop' ? 'lang-menu-btn' : 'mobile-lang-menu-btn');

  if (variant === 'desktop') {
    return (
      <Button
        tone="unstyled"
        data-testid={resolvedTestId}
        aria-expanded={expanded}
        disabled={disabled}
        srContext={chrome.langAndLearningAria}
        onClick={onClick}
        className="relative z-10 inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-cik-line bg-cik-surface-2 px-3 text-xs font-bold text-cik-text transition-colors hover:border-cik-cta/50"
      >
        <Globe className="pointer-events-none h-3.5 w-3.5 shrink-0 text-cik-cta" aria-hidden="true" />
        <span className="pointer-events-none rounded-md bg-cik-surface px-1.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-cik-text ring-1 ring-cik-line">
          {uiLang.toUpperCase()}
        </span>
        {targetLang ? (
          <>
            <span className="sr-only"> </span>
            <span aria-hidden="true" className="pointer-events-none text-cik-cta">
              {arrow}
            </span>
            <span className="pointer-events-none rounded-md bg-cik-surface px-1.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-cik-text ring-1 ring-cik-line">
              {targetLang.toUpperCase()}
            </span>
          </>
        ) : null}
      </Button>
    );
  }

  return (
    <Button
      tone="unstyled"
      data-testid={resolvedTestId}
      title={chrome.langAndLearningAria}
      disabled={disabled}
      srContext={chrome.langAndLearningAria}
      onClick={onClick}
      className="relative inline-flex h-9 shrink-0 items-center gap-0.5 rounded-xl border border-cik-line bg-cik-surface/95 px-1.5 text-[10px] font-extrabold tracking-wide text-cik-text shadow-e1 backdrop-blur-md transition-colors hover:bg-cik-surface-2 sm:gap-1 sm:px-2.5 sm:text-[11px]"
    >
      <Globe size={13} strokeWidth={2} aria-hidden="true" className="text-cik-cta sm:h-3.5 sm:w-3.5" />
      <span>{uiLang.toUpperCase()}</span>
      {targetLang ? (
        <>
          <span className="sr-only"> </span>
          <span aria-hidden="true" className="text-cik-cta">
            {arrow}
          </span>
          <span>{targetLang.toUpperCase()}</span>
        </>
      ) : null}
    </Button>
  );
}
