'use client';

import React, { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronUp, X } from 'lucide-react';
import { usePrefersReducedMotion } from '@/components/onboarding/usePrefersReducedMotion';

interface FirstVisitCuePillProps {
  visible: boolean;
  label: string;
  dismissAriaLabel: string;
  dir?: 'ltr' | 'rtl';
  onDismiss: () => void;
  onShown?: () => void;
}

export default function FirstVisitCuePill({
  visible,
  label,
  dismissAriaLabel,
  dir = 'ltr',
  onDismiss,
  onShown,
}: FirstVisitCuePillProps) {
  const reduced = usePrefersReducedMotion();
  const shownReportedRef = useRef(false);

  useEffect(() => {
    if (visible && !shownReportedRef.current) {
      shownReportedRef.current = true;
      onShown?.();
    }
  }, [visible, onShown]);

  return (
    <AnimatePresence>
      {visible ? (
        <div
          dir={dir}
          className="pointer-events-none relative z-20 mb-2.5 ml-2.5 mr-14 flex justify-center lg:mx-3"
        >
          <motion.div
            role="status"
            aria-live="polite"
            data-testid="first-visit-cue-pill"
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 4 }}
            transition={{ duration: reduced ? 0.12 : 0.22, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => {
              e.stopPropagation();
              onDismiss();
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            className="pointer-events-auto touch-pan-y inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-pill bg-cik-cta px-2.5 py-1.5 text-cik-on-cta shadow-[0_6px_18px_rgba(79,70,229,0.28)]"
          >
            <ChevronUp className="h-3.5 w-3.5 shrink-0 opacity-90" aria-hidden="true" />
            <span className="min-w-0 text-[10.5px] font-medium leading-tight tracking-tight sm:text-[11px]">
              {label}
            </span>
            <button
              type="button"
              data-testid="first-visit-cue-dismiss"
              aria-label={dismissAriaLabel}
              onClick={(e) => {
                e.stopPropagation();
                onDismiss();
              }}
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              className="-mr-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-cik-on-cta/90 transition-colors hover:bg-white/20 hover:text-cik-on-cta focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cik-on-cta"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
