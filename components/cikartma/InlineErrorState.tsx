'use client';

import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import Button from '@/components/cikartma/Button';

export interface InlineErrorStateProps {
  title: string;
  description?: string;
  retryLabel?: string;
  onRetry?: () => void;
  retrying?: boolean;
  secondaryLabel?: string;
  onSecondaryAction?: () => void;
  compact?: boolean;
  testId?: string;
  className?: string;
}

export default function InlineErrorState({
  title,
  description,
  retryLabel,
  onRetry,
  retrying = false,
  secondaryLabel,
  onSecondaryAction,
  compact = false,
  testId,
  className = '',
}: InlineErrorStateProps) {
  return (
    <section
      role="alert"
      data-testid={testId}
      className={`flex w-full flex-col items-center justify-center rounded-sticker border border-cik-line bg-cik-surface text-center shadow-e1 ${
        compact ? 'px-5 py-7' : 'px-8 py-12'
      } ${className}`}
    >
      <div
        className={`flex items-center justify-center rounded-full border border-cik-line bg-cik-pink text-cik-cta ${
          compact ? 'mb-3.5 h-12 w-12' : 'mb-5 h-14 w-14'
        }`}
        aria-hidden="true"
      >
        <AlertTriangle className={compact ? 'h-5 w-5' : 'h-6 w-6'} strokeWidth={2} />
      </div>

      <h3 className="cik-title-3 tracking-tight text-cik-text">{title}</h3>

      {description ? (
        <p className="cik-body mt-2 max-w-[280px] text-cik-text-2">{description}</p>
      ) : null}

      {(onRetry && retryLabel) || (onSecondaryAction && secondaryLabel) ? (
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {onRetry && retryLabel ? (
            <Button
              tone="primary"
              onClick={onRetry}
              disabled={retrying}
              data-testid={testId ? `${testId}-retry-btn` : undefined}
              className="rounded-pill px-5"
            >
              <RotateCcw
                className={`h-4 w-4 ${retrying ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{retryLabel}</span>
            </Button>
          ) : null}

          {onSecondaryAction && secondaryLabel ? (
            <Button
              tone="ghost"
              onClick={onSecondaryAction}
              data-testid={testId ? `${testId}-secondary-btn` : undefined}
              className="rounded-pill border border-cik-line bg-cik-surface px-5 text-cik-text hover:bg-cik-surface-2"
            >
              <span>{secondaryLabel}</span>
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
