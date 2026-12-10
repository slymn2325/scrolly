'use client';

import React from 'react';
import { Pause, Play } from 'lucide-react';
import IconButton from '@/components/cikartma/IconButton';

export interface MediaMotionToggleProps {
  paused: boolean;
  onToggle: () => void;
  lang?: string;
  pauseLabel?: string;
  playLabel?: string;
  className?: string;
  testId?: string;
}

function resolveMotionLocale(lang?: string): 'tr' | 'en' {
  if (lang) {
    return lang.toLowerCase().startsWith('tr') ? 'tr' : 'en';
  }
  if (typeof document !== 'undefined') {
    return document.documentElement.lang?.toLowerCase().startsWith('tr') ? 'tr' : 'en';
  }
  return 'en';
}

export default function MediaMotionToggle({
  paused,
  onToggle,
  lang,
  pauseLabel,
  playLabel,
  className = '',
  testId = 'media-motion-toggle',
}: MediaMotionToggleProps) {
  const locale = resolveMotionLocale(lang);
  const resolvedPauseLabel =
    pauseLabel ?? (locale === 'tr' ? 'Animasyonu duraklat' : 'Pause animation');
  const resolvedPlayLabel = playLabel ?? (locale === 'tr' ? 'Animasyonu oynat' : 'Play animation');
  const label = paused ? resolvedPlayLabel : resolvedPauseLabel;

  return (
    <IconButton
      type="button"
      label={label}
      aria-pressed={paused}
      data-testid={testId}
      onPointerDown={(event) => {
        event.stopPropagation();
      }}
      onDoubleClick={(event) => {
        event.stopPropagation();
      }}
      onKeyDown={(event) => {
        if (event.key === ' ' || event.key === 'Enter') {
          event.stopPropagation();
        }
      }}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onToggle();
      }}
      className={`pointer-events-auto !h-10 !w-10 !rounded-full !border-white/25 !bg-slate-900/80 !text-white shadow-md backdrop-blur-md hover:!bg-slate-900/95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${className}`}
    >
      {paused ? (
        <Play
          size={16}
          strokeWidth={2.25}
          className="translate-x-[1px] fill-current"
          aria-hidden="true"
        />
      ) : (
        <Pause size={16} strokeWidth={2.25} className="fill-current" aria-hidden="true" />
      )}
    </IconButton>
  );
}
