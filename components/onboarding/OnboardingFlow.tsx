'use client';

import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUp, X } from 'lucide-react';
import { translations, type CategoryFilter, type Language } from '@/i18n/translations';
import type { ConsentChoice } from '@/utils/consent';
import { usePrefersReducedMotion } from '@/components/onboarding/usePrefersReducedMotion';

interface OnboardingFlowProps {
  open: boolean;
  lang: Language;
  cookieAccepted?: boolean;
  onDismiss: () => void;
  onSelectCategory?: (category: CategoryFilter) => void;
  onConsent?: (choice: ConsentChoice) => void;
}

export default function OnboardingFlow({
  open,
  lang,
  onDismiss,
}: OnboardingFlowProps) {
  const copy = translations[lang];
  const reduced = usePrefersReducedMotion();

  const hintText =
    lang === 'tr'
      ? 'Sonraki bilgi kartı için yukarı kaydır'
      : 'Swipe up for the next fact';

  return (
    <AnimatePresence>
      {open ? (
        <div
          data-testid="onboarding-flow"
          className="pointer-events-none absolute inset-x-3 top-[calc(max(env(safe-area-inset-top),12px)+52px)] z-30 flex justify-center lg:top-4"
        >
          <motion.div
            role="status"
            aria-live="polite"
            lang={lang}
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: reduced ? 0.12 : 0.2 }}
            onClick={onDismiss}
            className="pointer-events-auto inline-flex max-w-full cursor-pointer items-center gap-2 rounded-pill border border-cik-line bg-cik-surface/95 py-1.5 pl-3 pr-1.5 text-cik-text shadow-e2 backdrop-blur-md"
          >
            <span
              aria-hidden="true"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-pill bg-cik-pink text-cik-cta"
            >
              <ArrowUp size={14} strokeWidth={2.5} />
            </span>
            <span className="cik-caption-1 min-w-0 truncate font-semibold text-cik-text">
              {hintText}
            </span>
            <button
              type="button"
              data-testid="mini-onboarding-dismiss-btn"
              onClick={(e) => {
                e.stopPropagation();
                onDismiss();
              }}
              aria-label={copy.onboardingSkip}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-pill text-cik-text-2 transition-colors hover:bg-cik-surface-2 hover:text-cik-text"
            >
              <X size={14} strokeWidth={2.2} aria-hidden="true" />
            </button>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
