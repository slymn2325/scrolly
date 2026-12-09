'use client';

import React, { forwardRef } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { pressTransition } from '@/lib/motion';

export type ButtonTone = 'primary' | 'ghost' | 'unstyled';
export type ButtonSize = 'default' | 'compact';

export type ButtonProps = Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  'aria-label' | 'onAnimationStart' | 'onDrag' | 'onDragStart' | 'onDragEnd'
> & {
  tone?: ButtonTone;
  size?: ButtonSize;
  srContext?: string;
  animated?: boolean;
  children: React.ReactNode;
};

const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    tone = 'primary',
    size = 'default',
    srContext,
    animated = true,
    className = '',
    children,
    disabled,
    type = 'button',
    ...rest
  },
  ref,
) {
  const reduced = useReducedMotion() === true;
  const sizeClass =
    size === 'compact'
      ? 'cik-target-min gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold'
      : 'cik-headline h-11 min-w-11 gap-2 rounded-xl px-4';
  const baseClassName =
    tone === 'unstyled'
      ? className
      : `inline-flex items-center justify-center whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${sizeClass} ${
          tone === 'primary'
            ? 'bg-cik-cta text-cik-on-cta shadow-sm hover:bg-accent-hover'
            : 'bg-transparent text-cik-text shadow-none hover:bg-cik-surface-2'
        } ${className}`;

  const hasSrContext = typeof srContext === 'string' && srContext.trim().length > 0;
  const formattedSrContext = hasSrContext
    ? /^[,\s:;—–-]/.test(srContext)
      ? srContext
      : ` — ${srContext}`
    : null;

  const content = (
    <>
      {children}
      {formattedSrContext ? <span className="sr-only">{formattedSrContext}</span> : null}
    </>
  );

  if (!animated) {
    return (
      <button ref={ref} type={type} disabled={disabled} className={baseClassName} {...rest}>
        {content}
      </button>
    );
  }

  return (
    <motion.button
      ref={ref}
      type={type}
      disabled={disabled}
      whileTap={reduced || disabled ? undefined : { scale: 0.98 }}
      transition={pressTransition(reduced)}
      className={baseClassName}
      {...rest}
    >
      {content}
    </motion.button>
  );
});

export default Button;
