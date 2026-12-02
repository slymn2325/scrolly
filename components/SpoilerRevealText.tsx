'use client';

import React, { useMemo } from 'react';
import { splitSpoilerSegments, SPOILER_MASK, type SpoilerTarget } from '@/utils/spoilerMask';

interface SpoilerRevealTextProps {
  text: string;
  target?: SpoilerTarget | null;
  revealed: boolean;
  badgeLabel?: string;
  renderPlain?: (plainText: string, keyPrefix: string) => React.ReactNode;
}

/**
 * Renders headlines or summaries with numeric Quick Guess / Quiz answers masked
 * behind `[ ??? ]` + blur until locked, then animates smoothly into crisp text.
 */
export default function SpoilerRevealText({
  text,
  target,
  revealed,
  badgeLabel = 'Hidden answer',
  renderPlain,
}: SpoilerRevealTextProps) {
  const segments = useMemo(() => splitSpoilerSegments(text, target), [text, target]);
  const hasSpoiler = segments.some((seg) => seg.isSpoiler);

  if (!hasSpoiler) {
    return <>{renderPlain ? renderPlain(text, 'plain-all') : text}</>;
  }

  return (
    <>
      {segments.map((seg, idx) =>
        seg.isSpoiler ? (
          <span
            key={`sp-${idx}`}
            data-testid="spoiler-segment"
            data-revealed={revealed ? 'true' : 'false'}
            className="relative mx-0.5 inline-flex items-baseline justify-center align-baseline"
          >
            <span
              aria-hidden={!revealed}
              className={`rounded-md transition-all duration-300 ease-out ${
                revealed
                  ? 'border border-cik-mint-text/40 bg-cik-mint px-1.5 py-0.5 font-extrabold text-cik-mint-text opacity-100'
                  : 'pointer-events-none min-w-[3.6em] select-none px-1 text-center opacity-35 blur-sm'
              }`}
            >
              {seg.text}
            </span>
            {!revealed ? (
              <span
                data-testid="spoiler-mask-badge"
                aria-label={badgeLabel}
                className="pointer-events-none absolute inset-0 inline-flex items-center justify-center whitespace-nowrap rounded-md border border-cik-cta/35 bg-cik-surface/95 px-1.5 text-[0.76em] font-extrabold leading-none tracking-wide text-cik-cta shadow-sm"
              >
                {SPOILER_MASK}
              </span>
            ) : null}
          </span>
        ) : (
          <React.Fragment key={`pl-${idx}`}>
            {renderPlain ? renderPlain(seg.text, `pl-${idx}`) : seg.text}
          </React.Fragment>
        )
      )}
    </>
  );
}
