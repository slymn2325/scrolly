'use client';

import React, { useId } from 'react';
import Button from '@/components/cikartma/Button';
import LeagueBadge from '@/components/cikartma/LeagueBadge';
import ModalDialog from '@/components/cikartma/ModalDialog';
import { translations, type Language, type TranslationDict } from '@/i18n/translations';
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
  const copy = translations[lang];
  const open = moment !== null;
  const titleId = useId();
  const title = moment ? momentTitle(moment, copy) : copy.celebrationContinue;
  const leagueLabel =
    moment?.kind === 'league' ? getLeagueInfo(TIER_XP[moment.tier], lang).label : '';

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      aria-labelledby={titleId}
      layerName="celebration-modal"
      panelTestId="level-up-sheet"
      panelClassName="relative z-10 flex w-full max-w-sm flex-col items-center gap-4 rounded-2xl border border-cik-line bg-cik-surface p-6 text-center text-cik-text shadow-e3 outline-none"
    >
      {moment ? (
        <>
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
        </>
      ) : null}
    </ModalDialog>
  );
}

function momentTitle(moment: LevelUpMoment, copy: TranslationDict): string {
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
