'use client';

import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { pressTransition } from '@/lib/motion';

type ButtonTone = 'primary' | 'ghost';
type ButtonSize = 'default' | 'compact';

type ButtonProps = Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  'onAnimationStart' | 'onDrag' | 'onDragStart' | 'onDragEnd'
> & {
  tone?: ButtonTone;
  size?: ButtonSize;
  children: React.ReactNode;
};

export default function Button({
  tone = 'primary',
  size = 'default',
  className = '',
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  const reduced = useReducedMotion() === true;
  const look =
    tone === 'primary'
      ? 'bg-cik-cta text-cik-on-cta shadow-sm hover:bg-accent-hover'
      : 'bg-transparent text-cik-text shadow-none hover:bg-cik-surface-2';
  const sizeClass =
    size === 'compact'
      ? 'cik-target-min gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold'
      : 'cik-headline h-11 min-w-11 gap-2 rounded-xl px-4';
  return (
    <motion.button
      type={type}
      disabled={disabled}
      whileTap={reduced || disabled ? undefined : { scale: 0.98 }}
      transition={pressTransition(reduced)}
      className={`inline-flex items-center justify-center whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${sizeClass} ${look} ${className}`}
      {...rest}
    >
      {children}
    </motion.button>
  );
}
