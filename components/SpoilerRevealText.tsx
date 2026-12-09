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
  const segments = useMemo(() => {
    const raw = splitSpoilerSegments(text, target);
    return raw.map((seg, i) => {
      if (!seg.isSpoiler && i > 0 && raw[i - 1]?.isSpoiler) {
        return { ...seg, text: seg.text.replace(/^\s+(?=['’])/, '') };
      }
      return seg;
    });
  }, [text, target]);
  const hasSpoiler = segments.some((seg) => seg.isSpoiler);

  if (!hasSpoiler) {
    return <>{renderPlain ? renderPlain(text, 'plain-all') : text}</>;
  }

  return (
    <>
      {segments.map((seg, idx) => {
        if (seg.isSpoiler) {
          const prevText = idx > 0 ? segments[idx - 1]?.text ?? '' : '';
          const nextText = idx < segments.length - 1 ? segments[idx + 1]?.text ?? '' : '';
          const omitLeftMargin = !prevText || /(?:^|\s|[(«"“%])$/.test(prevText);
          const omitRightMargin = !nextText || /^['’.,:;!?%)\]\s]/.test(nextText);
          const marginCls = `${omitLeftMargin ? 'ml-0' : 'ml-0.5'} ${omitRightMargin ? 'mr-0' : 'mr-0.5'}`;

          return (
            <span
              key={`sp-${idx}`}
              data-testid="spoiler-segment"
              data-revealed={revealed ? 'true' : 'false'}
              className={`relative inline-flex items-baseline justify-center align-baseline ${marginCls}`.trim()}
            >
              {revealed ? (
                <span className="inline-flex items-center rounded-md border border-cik-mint-text/40 bg-cik-mint px-1.5 py-0.5 font-extrabold text-cik-mint-text transition-all duration-300 ease-out">
                  {seg.text}
                </span>
              ) : (
                <span
                  data-testid="spoiler-mask-badge"
                  aria-label={badgeLabel}
                  className="inline-flex items-center justify-center whitespace-nowrap rounded-md border border-cik-cta/35 bg-cik-surface px-1.5 py-0.5 text-[0.76em] font-extrabold leading-none tracking-wide text-cik-cta-text shadow-sm"
                >
                  {SPOILER_MASK}
                </span>
              )}
            </span>
          );
        }
        return (
          <React.Fragment key={`pl-${idx}`}>
            {renderPlain ? renderPlain(seg.text, `pl-${idx}`) : seg.text}
          </React.Fragment>
        );
      })}
    </>
  );
}
