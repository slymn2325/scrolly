'use client';

import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Sparkles } from 'lucide-react';
import { usePrefersReducedMotion } from '@/components/onboarding/usePrefersReducedMotion';

interface TopicPromptChipProps {
  visible: boolean;
  label: string;
  onOpenTopics: () => void;
  className?: string;
  testId?: string;
}

export default function TopicPromptChip({
  visible,
  label,
  onOpenTopics,
  className = '',
  testId = 'topic-prompt-chip',
}: TopicPromptChipProps) {
  const reduced = usePrefersReducedMotion();

  return (
    <AnimatePresence>
      {visible ? (
        <motion.button
          type="button"
          data-testid={testId}
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
          transition={{ duration: reduced ? 0.12 : 0.2, ease: [0.22, 1, 0.36, 1] }}
          onClick={(e) => {
            e.stopPropagation();
            onOpenTopics();
          }}
          onPointerDown={(e) => e.stopPropagation()}
          className={`pointer-events-auto inline-flex items-center gap-1.5 whitespace-nowrap rounded-pill border border-cik-cta/25 bg-cik-surface/95 px-2.5 py-1 text-[11px] font-medium text-cik-text shadow-e1 backdrop-blur-md transition-colors hover:border-cik-cta/50 hover:bg-cik-surface-2 active:scale-95 motion-reduce:transform-none ${className}`}
        >
          <Sparkles className="h-3 w-3 shrink-0 text-cik-cta" aria-hidden="true" />
          <span>{label}</span>
        </motion.button>
      ) : null}
    </AnimatePresence>
  );
}
