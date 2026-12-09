'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Sparkles, X } from 'lucide-react';
import CelebrationHost from '@/components/celebrations/CelebrationHost';
import { isFirstVisitProfile } from '@/components/onboarding/firstVisit';
import type { CategoryFilter, Language } from '@/i18n/translations';
import { motionTiming } from '@/lib/motion';
import type { ConsentChoice } from '@/utils/consent';

export const MINI_ONBOARDING_DISMISSED_KEY = 'scrolly_mini_onboarding_dismissed_v1';

export function readMiniOnboardingDismissed(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(MINI_ONBOARDING_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function persistMiniOnboardingDismissed(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MINI_ONBOARDING_DISMISSED_KEY, '1');
  } catch {
    // Ignore storage failures
  }
}

export function clearMiniOnboardingDismissed(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(MINI_ONBOARDING_DISMISSED_KEY);
  } catch {
    // Ignore storage failures
  }
}

interface MiniOnboardingHintProps {
  visible: boolean;
  xp: number;
  lang: Language;
  darkMode?: boolean;
  hasSwiped?: boolean;
  onDismiss: () => void;
  cookieAccepted?: boolean;
  onSelectCategory?: (category: CategoryFilter) => void;
  onConsent?: (choice: ConsentChoice) => void;
}

export default function MiniOnboardingHint({
  visible,
  xp,
  lang,
  darkMode: _darkMode = true,
  hasSwiped = false,
  onDismiss,
  cookieAccepted: _cookieAccepted = false,
  onSelectCategory: _onSelectCategory,
  onConsent: _onConsent,
}: MiniOnboardingHintProps) {
  const latched = useRef(false);
  const [open, setOpen] = useState(false);
  const reduced = useReducedMotion() === true;

  useEffect(() => {
    if (hasSwiped && open) {
      latched.current = false;
      setOpen(false);
      onDismiss();
      return;
    }
    if (!visible || hasSwiped || readMiniOnboardingDismissed()) {
      latched.current = false;
      setOpen(false);
      return;
    }
    if (latched.current || isFirstVisitProfile(xp)) {
      latched.current = true;
      setOpen(true);
    }
  }, [visible, xp, hasSwiped, open, onDismiss]);

  const tipText =
    lang === 'tr'
      ? "Kaydır, tahmin et, şaşır. Cevabı açmak için Devamını oku / Tahmin Et'e dokun."
      : 'Swipe, guess, be surprised. Tap Read more / Guess to reveal the answer.';

  const handleDismiss = () => {
    persistMiniOnboardingDismissed();
    latched.current = false;
    setOpen(false);
    onDismiss();
  };

  return (
    <>
      <CelebrationHost lang={lang} />
      <AnimatePresence>
        {open && (
          <div className="pointer-events-none absolute inset-x-3 top-[calc(max(env(safe-area-inset-top),12px)+48px)] z-30 flex justify-center lg:top-3">
            <motion.div
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
              transition={motionTiming.reducedFade}
              role="status"
              aria-live="polite"
              data-testid="mini-onboarding-hint"
              className="material-thick pointer-events-auto flex w-full max-w-md items-center justify-between gap-2 rounded-pill border border-cik-line/80 px-3 py-2 text-cik-text shadow-e1"
            >
              <div className="flex min-w-0 items-center gap-2">
                <Sparkles
                  className="h-3.5 w-3.5 shrink-0 text-cik-cta"
                  aria-hidden="true"
                />
                <p className="text-[11px] font-medium leading-tight text-cik-text-2">
                  {tipText}
                </p>
              </div>
              <button
                type="button"
                data-testid="mini-onboarding-dismiss"
                onClick={handleDismiss}
                aria-label={lang === 'tr' ? 'İpucunu kapat' : 'Dismiss tip'}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-cik-surface-2 text-cik-text-2 transition-colors hover:bg-cik-line focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-cik-focus"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
