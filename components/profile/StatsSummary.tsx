'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Shield, X } from 'lucide-react';
import TopicRadarChart from '@/components/TopicRadarChart';
import { profileCopy } from '@/components/profile/copy';
import { type CategoryId, type Language, translations } from '@/i18n/translations';
import { UI_ICON_PATHS } from '@/utils/icons8Assets';
import {
  MAX_STREAK_FREEZES,
  getXpUntilNextFreeze,
  sanitizeFrozenDates,
} from '@/utils/streakFreeze';
import { getLeagueInfo, getTodayDateString, type UserMemoryState } from '@/utils/userMemory';
import type { FactCard } from '@/utils/factsData';

const DISMISSED_FREEZE_BANNER_KEY = 'scrolly_dismissed_freeze_banner_date';

interface StatsSummaryProps {
  lang: Language;
  memory: UserMemoryState;
  allFacts: FactCard[];
  compactSummaryOnly?: boolean;
  onExploreCategory: (category: CategoryId) => void;
  onButtonPop: () => void;
}

function formatDay(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(year, (month || 1) - 1, day || 1);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function shiftDay(iso: string, delta: number): string {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(year, (month || 1) - 1, day || 1);
  date.setDate(date.getDate() + delta);
  return formatDay(
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`,
  );
}

function streakSet(
  streakDays: number,
  lastActive: string | undefined,
  frozenSet: Set<string>,
): Set<string> {
  const marks = new Set<string>();
  if (!lastActive || streakDays <= 0) return marks;
  const targetCount = Math.min(streakDays, 7);
  let cursor = lastActive;
  let steps = 0;
  while (marks.size < targetCount && steps < 14) {
    if (!frozenSet.has(cursor)) {
      marks.add(cursor);
    }
    cursor = shiftDay(cursor, -1);
    steps += 1;
  }
  return marks;
}

function formatShortDate(iso: string, locale: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  if (!year || !month || !day) return iso;
  const date = new Date(year, month - 1, day);
  return new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export default function StatsSummary({
  lang,
  memory,
  allFacts,
  compactSummaryOnly = false,
  onExploreCategory,
  onButtonPop,
}: StatsSummaryProps) {
  const t = translations[lang];
  const copy = profileCopy(lang);
  const league = getLeagueInfo(memory.xp, lang);
  const today = getTodayDateString();
  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => shiftDay(today, index - 6)), [today]);
  const frozenSet = useMemo(() => new Set(sanitizeFrozenDates(memory.frozenDates)), [memory.frozenDates]);
  const active = useMemo(
    () => streakSet(memory.streakDays, memory.lastActiveDate || memory.lastVisitDate, frozenSet),
    [memory.streakDays, memory.lastActiveDate, memory.lastVisitDate, frozenSet],
  );
  const goal = league.nextMinXp ?? Math.max(memory.weeklyXp, 1);
  const weeklyPct = Math.max(4, Math.min(100, Math.round((memory.weeklyXp / goal) * 100)));
  const locale = lang === 'tr' ? 'tr-TR' : 'en-US';
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'narrow' });

  const [dismissedFreezeDate, setDismissedFreezeDate] = useState<string>('');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      setDismissedFreezeDate(window.localStorage.getItem(DISMISSED_FREEZE_BANNER_KEY) || '');
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const showFreezeBanner = Boolean(
    memory.lastFreezeUsedDate &&
      days.includes(memory.lastFreezeUsedDate) &&
      dismissedFreezeDate !== memory.lastFreezeUsedDate,
  );

  const handleDismissFreezeBanner = () => {
    const target = memory.lastFreezeUsedDate;
    setDismissedFreezeDate(target);
    if (typeof window !== 'undefined' && target) {
      try {
        window.localStorage.setItem(DISMISSED_FREEZE_BANNER_KEY, target);
      } catch {
        // Ignore storage write errors
      }
    }
  };

  const xpUntilNextFreeze = getXpUntilNextFreeze(
    memory.streakFreezes,
    memory.xp,
    memory.lastFreezeEarnedAtXp,
  );
  const isProtected =
    memory.streakDays > 0 && (memory.streakFreezes > 0 || memory.frozenDates.length > 0);

  const cards = [
    { icon: UI_ICON_PATHS.xpSparkles, value: memory.xp, label: 'XP', isStreak: false },
    { icon: UI_ICON_PATHS.verifiedSeal, value: memory.seenIds.length, label: t.drawerDiscovered, isStreak: false },
    { icon: UI_ICON_PATHS.streakFire, value: memory.streakDays, label: t.drawerStreak, isStreak: true },
    { icon: UI_ICON_PATHS.trophy, value: memory.weeklyXp, label: copy.weeklyXp, isStreak: false },
  ];

  return (
    <div className="flex flex-col gap-4">
      {!compactSummaryOnly && (
        <>
          <div className="grid grid-cols-2 gap-3">
            {cards.map((card) => (
              <div key={card.label} className="rounded-2xl border border-cik-line bg-cik-surface p-5 shadow-sm">
                <img src={card.icon} alt="" width={24} height={24} className="h-6 w-6 object-contain" />
                <div className="mt-2 flex items-baseline gap-2">
                  <p className="cik-title-2 cik-tabular text-cik-text">{card.value}</p>
                  {card.isStreak && isProtected ? (
                    <span className="rounded-md bg-cik-ice px-1.5 py-0.5 text-[11px] font-semibold text-cik-ice-text">
                      {copy.streakProtected}
                    </span>
                  ) : null}
                </div>
                <p className="cik-footnote text-cik-text-2">{card.label}</p>
              </div>
            ))}
          </div>

          <TopicRadarChart
            lang={lang}
            memory={memory}
            allFacts={allFacts}
            onExploreCategory={onExploreCategory}
            onButtonPop={onButtonPop}
          />
        </>
      )}

      {showFreezeBanner ? (
        <div
          role="status"
          data-testid="streak-saved-banner"
          className="flex items-center justify-between gap-3 rounded-xl border border-cik-ice-border bg-cik-ice-soft px-4 py-2.5 text-xs font-medium text-cik-ice-text"
        >
          <div className="flex items-center gap-2.5">
            <Shield
              className="h-4 w-4 shrink-0 fill-current text-cik-ice-icon"
              aria-hidden="true"
            />
            <span>
              {copy.streakSavedBanner.replace(
                '{date}',
                formatShortDate(memory.lastFreezeUsedDate, locale),
              )}
            </span>
          </div>
          <button
            type="button"
            data-testid="streak-saved-dismiss-btn"
            aria-label={copy.dismissNotice}
            onClick={handleDismissFreezeBanner}
            className="rounded-md p-1 text-cik-ice-text opacity-80 transition-opacity hover:bg-cik-ice hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <section className="rounded-2xl border border-cik-line bg-cik-surface p-5 shadow-sm" aria-label={copy.streakCalendar}>
        <h3 className="cik-headline text-cik-text">{copy.streakCalendar}</h3>
        <div className="mt-3 grid grid-cols-7 gap-2">
          {days.map((iso) => {
            const [year, month, day] = iso.split('-').map(Number);
            const date = new Date(year, (month || 1) - 1, day || 1);
            const isFrozen = frozenSet.has(iso);
            const on = !isFrozen && active.has(iso);
            return (
              <div key={iso} className="flex flex-col items-center gap-2">
                <span className="cik-caption-2 text-cik-text-3">{weekday.format(date)}</span>
                {isFrozen ? (
                  <span
                    data-testid={`streak-day-frozen-${iso}`}
                    data-frozen="true"
                    title={copy.frozenDayTooltip}
                    aria-label={`${date.getDate()} — ${copy.frozenDayTooltip}`}
                    className="flex h-10 w-10 flex-col items-center justify-center gap-0.5 rounded-xl border border-cik-ice-border bg-cik-ice text-xs font-bold leading-none tabular-nums text-cik-ice-text"
                  >
                    <Shield
                      className="h-3 w-3 shrink-0 fill-current text-cik-ice-icon"
                      aria-hidden="true"
                    />
                    <span>{date.getDate()}</span>
                  </span>
                ) : (
                  <span
                    className={`flex h-10 w-10 items-center justify-center rounded-xl cik-caption-1 tabular-nums ${
                      on ? 'bg-cik-cta text-cik-on-cta' : 'bg-cik-surface-2 text-cik-text-3'
                    }`}
                  >
                    {date.getDate()}
                  </span>
                )}
              </div>
            );
          })}
        </div>
        <p
          data-testid="streak-freeze-footer"
          className="mt-4 border-t border-cik-line pt-3 text-xs text-cik-text-2"
        >
          {memory.streakFreezes >= MAX_STREAK_FREEZES
            ? copy.maxFreezesEquipped
            : copy.nextFreezeXp.replace('{xp}', String(xpUntilNextFreeze))}
        </p>
      </section>

      <section className="rounded-2xl border border-cik-line bg-cik-surface p-5 shadow-sm" aria-label={copy.weeklyXp}>
        <div className="flex items-end justify-between gap-3">
          <h3 className="cik-headline text-cik-text">{copy.weeklyXp}</h3>
          <p className="cik-title-3 cik-tabular text-cik-text">{memory.weeklyXp}</p>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-cik-surface-2" aria-hidden="true">
          <div className="h-full rounded-full bg-cik-cta" style={{ width: `${weeklyPct}%` }} />
        </div>
        <p className="cik-footnote mt-2 text-cik-text-2">{league.label}</p>
      </section>
    </div>
  );
}
