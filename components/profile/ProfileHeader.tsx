'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Pencil, Shield } from 'lucide-react';
import IconButton from '@/components/cikartma/IconButton';
import LeagueBadge from '@/components/cikartma/LeagueBadge';
import { profileCopy } from '@/components/profile/copy';
import type { Language } from '@/i18n/translations';
import { translations } from '@/i18n/translations';
import { motionSpring, motionTiming } from '@/lib/motion';
import { UI_ICON_PATHS } from '@/utils/icons8Assets';
import { MAX_STREAK_FREEZES } from '@/utils/streakFreeze';
import { getLeagueInfo, localizeDisplayNickname, type UserMemoryState } from '@/utils/userMemory';

interface ProfileHeaderProps {
  lang: Language;
  memory: UserMemoryState;
  focusNonce: number;
  onUpdateNickname: (nickname: string) => void;
}

function leagueProgress(xp: number, lang: Language): number {
  const league = getLeagueInfo(xp, lang);
  if (league.nextMinXp == null) return 1;
  const span = Math.max(1, league.nextMinXp - league.minXp);
  return Math.max(0, Math.min(1, (xp - league.minXp) / span));
}

function XpRing({
  progress,
  label,
  levelText,
  hasXp,
}: {
  progress: number;
  label: string;
  levelText: string;
  hasXp: boolean;
}) {
  const reduced = useReducedMotion() === true;
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.max(0, Math.min(1, progress));
  const strokePct = hasXp ? Math.max(0.08, pct) : 0.04;
  return (
    <svg width={64} height={64} viewBox="0 0 64 64" role="img" aria-label={label} className="shrink-0">
      <circle cx={32} cy={32} r={radius} fill="none" stroke="var(--cik-line)" strokeWidth={6} />
      <motion.circle
        cx={32}
        cy={32}
        r={radius}
        fill="none"
        stroke="var(--cik-cta)"
        strokeWidth={6}
        strokeLinecap="round"
        strokeDasharray={circumference}
        initial={{ strokeDashoffset: circumference }}
        animate={{ strokeDashoffset: circumference * (1 - strokePct) }}
        transition={reduced ? motionTiming.reducedFade : motionSpring.reveal}
        transform="rotate(-90 32 32)"
      />
      <text
        x={32}
        y={32}
        textAnchor="middle"
        dominantBaseline="central"
        fill="var(--cik-text)"
        fontSize={12}
        fontWeight={800}
        className="cik-tabular select-none"
      >
        {levelText}
      </text>
    </svg>
  );
}

export default function ProfileHeader({ lang, memory, focusNonce, onUpdateNickname }: ProfileHeaderProps) {
  const t = translations[lang];
  const copy = profileCopy(lang);
  const league = getLeagueInfo(memory.xp, lang);
  const level = Math.max(1, Math.floor(Math.max(0, memory.xp) / 200) + 1);
  const levelText = lang === 'tr' ? `Sv. ${level}` : `Lv. ${level}`;
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(() => localizeDisplayNickname(memory.nickname, lang));

  useEffect(() => {
    setDraft(localizeDisplayNickname(memory.nickname, lang));
  }, [memory.nickname, lang]);

  useEffect(() => {
    if (focusNonce === 0) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusNonce]);

  const commit = () => {
    const next = draft.trim().slice(0, 24);
    if (!next || next === memory.nickname) {
      setDraft(memory.nickname);
      return;
    }
    onUpdateNickname(next);
  };

  return (
    <div className="flex items-start gap-4">
      <img
        src="/assets/fluent/grinning-face.png"
        alt=""
        width={72}
        height={72}
        className="h-[72px] w-[72px] shrink-0 object-contain"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <input
            ref={inputRef}
            id={inputId}
            data-testid="diploma-nickname-input"
            value={draft}
            maxLength={24}
            aria-label={t.diplomaNickLabel}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commit();
                event.currentTarget.blur();
              } else if (event.key === 'Escape') {
                setDraft(memory.nickname);
                event.currentTarget.blur();
              }
            }}
            className="cik-large-title min-w-0 flex-1 border-0 bg-transparent p-0 text-cik-text"
          />
          <IconButton
            label={copy.editNick}
            onClick={() => {
              inputRef.current?.focus();
              inputRef.current?.select();
            }}
          >
            <Pencil size={20} strokeWidth={2} aria-hidden="true" />
          </IconButton>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <XpRing
            progress={leagueProgress(memory.xp, lang)}
            label={`${copy.xpRing}: ${memory.xp} XP (${levelText})`}
            levelText={levelText}
            hasXp={memory.xp > 0}
          />
          <LeagueBadge tier={league.id} size={48} lang={lang} />
          <div className="flex flex-wrap items-center gap-2">
            <img src={UI_ICON_PATHS.streakFire} alt="" width={24} height={24} className="h-6 w-6 object-contain" />
            <span className="cik-headline cik-tabular text-cik-text">{memory.streakDays}</span>
            <span className="cik-footnote text-cik-text-2">{t.drawerStreak}</span>
            <span
              data-testid="profile-streak-freeze-pill"
              className="inline-flex items-center gap-1 rounded-full border border-cik-ice-border bg-cik-ice px-2.5 py-0.5 text-xs font-semibold tabular-nums text-cik-ice-text"
            >
              <Shield className="h-3.5 w-3.5 shrink-0 fill-current text-cik-ice-icon" aria-hidden="true" />
              <span>
                {memory.streakFreezes}/{MAX_STREAK_FREEZES} {copy.streakFreezesLabel}
              </span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
