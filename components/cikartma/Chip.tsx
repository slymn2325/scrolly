'use client';

import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { pressTransition } from '@/lib/motion';

interface ChipProps {
  label: string;
  selected?: boolean;
  onClick?: () => void;
  icon?: React.ReactNode;
}

export default function Chip({ label, selected = false, onClick, icon }: ChipProps) {
  const reduced = useReducedMotion() === true;
  const look = selected
    ? 'border-cik-cta bg-cik-cta text-cik-on-cta shadow-sm'
    : 'border-cik-line bg-cik-surface text-cik-text-2 hover:bg-cik-surface-2 hover:text-cik-text';
  return (
    <motion.button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      whileTap={reduced ? undefined : { scale: 0.98 }}
      transition={pressTransition(reduced)}
      className={`cik-footnote inline-flex h-10 min-w-10 items-center justify-center gap-2 rounded-xl border px-3.5 transition-colors ${look}`}
    >
      {icon}
      <span className="truncate">{label}</span>
    </motion.button>
  );
}
