'use client';

import React, { forwardRef } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { pressTransition } from '@/lib/motion';

export type IconButtonProps = Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  'children' | 'aria-label' | 'onAnimationStart' | 'onDrag' | 'onDragStart' | 'onDragEnd'
> & {
  label: string;
  badge?: React.ReactNode;
  badgeClassName?: string;
  animated?: boolean;
  unstyled?: boolean;
  children: React.ReactNode;
};

const DEFAULT_BADGE_CLASS =
  'pointer-events-none absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-cik-cta px-1 text-[10px] font-semibold leading-none text-cik-on-cta';

const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  {
    label,
    badge,
    badgeClassName,
    animated = true,
    unstyled = false,
    children,
    className = '',
    disabled,
    type = 'button',
    ...rest
  },
  ref,
) {
  const reduced = useReducedMotion() === true;
  const hasBadge = badge !== undefined && badge !== null && badge !== false && badge !== '';
  const baseClassName = unstyled
    ? `${hasBadge ? 'relative ' : ''}${className}`.trim()
    : `${hasBadge ? 'relative ' : ''}inline-flex h-10 w-10 items-center justify-center rounded-xl border border-cik-line bg-cik-surface text-cik-text shadow-sm transition-colors hover:bg-cik-surface-2 ${className}`;

  const content = (
    <>
      {children}
      {hasBadge ? (
        <span aria-hidden="true" className={badgeClassName ?? DEFAULT_BADGE_CLASS}>
          {badge}
        </span>
      ) : null}
    </>
  );

  if (!animated) {
    return (
      <button
        ref={ref}
        type={type}
        aria-label={label}
        disabled={disabled}
        className={baseClassName}
        {...rest}
      >
        {content}
      </button>
    );
  }

  return (
    <motion.button
      ref={ref}
      type={type}
      aria-label={label}
      disabled={disabled}
      whileTap={reduced || disabled ? undefined : { scale: 0.96 }}
      transition={pressTransition(reduced)}
      className={baseClassName}
      {...rest}
    >
      {content}
    </motion.button>
  );
});

export default IconButton;
