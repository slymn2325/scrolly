'use client';

import React, { useEffect, useId, useRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import Button from '@/components/cikartma/Button';
import LeagueBadge from '@/components/cikartma/LeagueBadge';
import { useUiStrings } from '@/i18n/I18nContext';
import type { UiStrings } from '@/i18n/lazyLoader';
import { type Language } from '@/i18n/translations';
import { sheetTransition } from '@/lib/motion';
import { getLeagueInfo } from '@/utils/userMemory';
import { UI_ICON_PATHS, type LeagueTierId } from '@/utils/icons8Assets';

const TIER_XP: Record<LeagueTierId, number> = {
  bronze: 0,
  silver: 400,
  gold: 1000,
  platinum: 1800,
  diamond: 2800,
};

export type LevelUpMoment =
  | { kind: 'league'; tier: LeagueTierId }
  | { kind: 'streak' };

interface LevelUpSheetProps {
  moment: LevelUpMoment | null;
  lang: Language;
  onClose: () => void;
}

export default function LevelUpSheet({ moment, lang, onClose }: LevelUpSheetProps) {
  const copy = useUiStrings(lang);
  const open = moment !== null;
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion() === true;
  const title = moment ? momentTitle(moment, copy) : copy.celebrationContinue;
  const leagueLabel =
    moment?.kind === 'league' ? getLeagueInfo(TIER_XP[moment.tier], lang).label : '';

  useEffect(() => {
    if (!open) return;
    dialogRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {moment ? (
        <div
          data-cik-layer="celebration-modal"
          className="fixed inset-0 z-modal flex items-center justify-center p-4"
          role="presentation"
        >
          <motion.div
            className="cik-scrim absolute inset-0"
            aria-hidden="true"
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: sheetTransition(reduced, 'close') }}
            transition={{ duration: reduced ? 0.08 : 0.16 }}
          />
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            data-testid="level-up-sheet"
            initial={{ opacity: 0, scale: reduced ? 1 : 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: reduced ? 1 : 0.96 }}
            transition={{ duration: reduced ? 0.08 : 0.18, ease: [0.22, 1, 0.36, 1] }}
            onClick={(event) => event.stopPropagation()}
            className="relative z-10 flex w-full max-w-sm flex-col items-center gap-4 rounded-2xl border border-cik-line bg-cik-surface p-6 text-center text-cik-text shadow-e3 outline-none"
          >
            <h2 id={titleId} className="cik-title-3 text-cik-text">
              {title}
            </h2>
            <div className="flex h-16 w-16 shrink-0 items-center justify-center">
              {moment.kind === 'league' ? (
                <LeagueBadge tier={moment.tier} size={64} lang={lang} />
              ) : (
                <img
                  src={UI_ICON_PATHS.streakFire}
                  alt=""
                  width={64}
                  height={64}
                  className="h-16 w-16 object-contain"
                />
              )}
            </div>
            {moment.kind === 'league' ? (
              <p className="cik-headline text-cik-text">{leagueLabel}</p>
            ) : (
              <p className="cik-body text-cik-text-2">{copy.streakUpBody}</p>
            )}
            <Button className="w-full" onClick={onClose}>
              {copy.celebrationContinue}
            </Button>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}

function momentTitle(moment: LevelUpMoment, copy: UiStrings): string {
  switch (moment.kind) {
    case 'league':
      return copy.leagueUpTitle;
    case 'streak':
      return copy.streakUpTitle;
    default: {
      const neverMoment: never = moment;
      return neverMoment;
    }
  }
}
