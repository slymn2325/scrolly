'use client';

import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { pressTransition } from '@/lib/motion';

type IconButtonProps = Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  'children' | 'aria-label' | 'onAnimationStart' | 'onDrag' | 'onDragStart' | 'onDragEnd'
> & {
  label: string;
  children: React.ReactNode;
};

export default function IconButton({
  label,
  children,
  className = '',
  disabled,
  type = 'button',
  ...rest
}: IconButtonProps) {
  const reduced = useReducedMotion() === true;
  return (
    <motion.button
      type={type}
      aria-label={label}
      disabled={disabled}
      whileTap={reduced || disabled ? undefined : { scale: 0.96 }}
      transition={pressTransition(reduced)}
      className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border border-cik-line bg-cik-surface text-cik-text shadow-sm transition-colors hover:bg-cik-surface-2 ${className}`}
      {...rest}
    >
      {children}
    </motion.button>
  );
}
