'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Brain,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  Flame,
  Sparkles,
  Timer,
  Trophy,
  X,
} from 'lucide-react';
import CategoryIcon from '@/components/CategoryIcon';
import { IconButton } from '@/components/cikartma';
import DailyGuessCard from '@/components/DailyGuessCard';
import {
  CATEGORIES,
  getCategoriesBySuperGroup,
  getCategoryMeta,
  SUPER_GROUPS,
  type CategoryFilter,
  type CategoryId,
  type CategorySuperGroupId,
  type Language,
  translations,
  VOCABULARY_META,
} from '@/i18n/translations';
import { sheetTransition } from '@/lib/motion';
import type { FactCard } from '@/types/fact';
import { STATE_ILLUSTRATION_PATHS } from '@/utils/icons8Assets';
import { useEscapeClose } from '@/utils/useEscapeClose';
import { normalizeCategoryAccuracy, type UserMemoryState } from '@/utils/userMemory';

export type QuizModeChoice = 'daily' | 'weekly' | 'memory' | 'vocabulary';

interface QuizHubModalProps {
  open: boolean;
  lang: Language;
  dailyCompleted: boolean;
  dailyBestScore: number;
  recentCount: number;
  streakDays?: number;
  xp?: number;
  categoryAccuracy?: UserMemoryState['categoryAccuracy'];
  dailyGuessFact?: FactCard | null;
  presentation?: 'modal' | 'page';
  onSelectMode: (mode: QuizModeChoice) => void;
  onDailyGuessReward?: (
    xpAwarded: number,
    isAccurate: boolean,
    category?: CategoryId,
    accuracyPct?: number
  ) => void;
  onClose: () => void;
  onButtonPop: () => void;
}

const focusRing =
  'focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-cik-focus';

const pageContainer =
  'mx-auto w-full max-w-6xl px-4 pt-[calc(env(safe-area-inset-top)+1rem)] pb-24 sm:px-6 lg:px-10 lg:py-8 lg:pb-12';

export default function QuizHubModal({
  open,
  lang,
  dailyCompleted,
  dailyBestScore,
  recentCount,
  streakDays = 0,
  xp = 0,
  categoryAccuracy,
  dailyGuessFact = null,
  presentation = 'modal',
  onSelectMode,
  onDailyGuessReward,
  onClose,
  onButtonPop,
}: QuizHubModalProps) {
  const t = translations[lang];
  const isPage = presentation === 'page';
  const reduced = useReducedMotion() === true;
  const clampedRecent = Math.min(5, Math.max(0, recentCount));
  const [activeGroup, setActiveGroup] = useState<CategorySuperGroupId>('all');
  const [focusedCategory, setFocusedCategory] = useState<CategoryFilter>('all');

  useEscapeClose(open && !isPage, onClose);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const preloadImg = new window.Image();
    preloadImg.decoding = 'sync';
    preloadImg.src = STATE_ILLUSTRATION_PATHS.quizCelebration;
  }, []);

  const normalizedAccuracy = useMemo(
    () => normalizeCategoryAccuracy(categoryAccuracy),
    [categoryAccuracy]
  );

  const categoryDomains = useMemo(() => {
    const groupCats = getCategoriesBySuperGroup(activeGroup).filter((c) => c.id !== 'all');
    if (activeGroup === 'all' || activeGroup === 'language_culture') {
      return [...groupCats, VOCABULARY_META];
    }
    return groupCats;
  }, [activeGroup]);

  const accuracySummaryRows = useMemo(() => {
    const candidates = CATEGORIES.filter((c) => c.id !== 'all');
    const ranked = candidates
      .map((cat) => {
        const stat = normalizedAccuracy[cat.id as CategoryId];
        const attempts = stat?.attempts ?? 0;
        const avgPct = attempts > 0 ? Math.round((stat.totalPct || 0) / attempts) : 0;
        return { cat, attempts, avgPct };
      })
      .filter((row) => row.attempts > 0)
      .sort((a, b) => b.attempts - a.attempts || b.avgPct - a.avgPct);

    if (focusedCategory !== 'all' && focusedCategory !== 'vocabulary') {
      const catMeta = getCategoryMeta(focusedCategory);
      const stat = normalizedAccuracy[focusedCategory as CategoryId];
      const attempts = stat?.attempts ?? 0;
      const avgPct = attempts > 0 ? Math.round((stat.totalPct || 0) / attempts) : 0;
      const others = ranked.filter((r) => r.cat.id !== focusedCategory).slice(0, 3);
      return [{ cat: catMeta, attempts, avgPct }, ...others];
    }

    return ranked.slice(0, 4);
  }, [normalizedAccuracy, focusedCategory]);

  if (!open) return null;

  const modes: Array<{
    id: QuizModeChoice;
    testId: string;
    title: string;
    body: string;
    icon: React.ReactNode;
    meta?: string;
    tone: string;
  }> = [
    {
      id: 'daily',
      testId: 'start-daily-sprint-btn',
      title: t.dailySprintTitle,
      body: t.dailySprintDesc,
      icon: <Calendar size={22} strokeWidth={2} aria-hidden="true" />,
      meta: dailyCompleted
        ? dailyBestScore > 0
          ? `${dailyBestScore} XP`
          : t.dailySprintDoneBadge
        : undefined,
      tone: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300',
    },
    {
      id: 'weekly',
      testId: 'start-weekly-marathon-btn',
      title: t.weeklyMarathonTitle,
      body: t.weeklyMarathonDesc,
      icon: <Trophy size={22} strokeWidth={2} aria-hidden="true" />,
      meta: '2x XP',
      tone: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
    },
    {
      id: 'memory',
      testId: 'start-memory-quiz-btn',
      title: t.memoryQuizTitle,
      body: t.memoryQuizDesc,
      icon: <Brain size={22} strokeWidth={2} aria-hidden="true" />,
      meta: `${clampedRecent}/5`,
      tone: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
    },
    {
      id: 'vocabulary',
      testId: 'start-vocab-quiz-btn',
      title: t.wordLabTitle,
      body: t.wordLabDesc,
      icon: <BookOpen size={22} strokeWidth={2} aria-hidden="true" />,
      meta: 'B1–C2',
      tone: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
    },
  ];

  const categoryFilterBar = (
    <div className="space-y-2.5 rounded-2xl border border-cik-line bg-cik-surface p-3.5 shadow-sm">
      <div
        role="tablist"
        aria-label={lang === 'tr' ? 'Kategori grupları' : 'Category groups'}
        className="no-scrollbar flex items-center gap-1.5 overflow-x-auto"
      >
        {SUPER_GROUPS.map((group) => {
          const selected = activeGroup === group.id;
          return (
            <button
              key={group.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => {
                onButtonPop();
                setActiveGroup(group.id);
                setFocusedCategory('all');
              }}
              className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 text-xs font-semibold transition-colors ${
                selected
                  ? 'border-cik-cta bg-cik-cta text-cik-on-cta shadow-sm'
                  : 'border-cik-line bg-cik-surface-2 text-cik-text-2 hover:text-cik-text'
              }`}
            >
              <span aria-hidden="true">{group.emoji}</span>
              <span>{group.label[lang]}</span>
            </button>
          );
        })}
      </div>

      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pt-0.5">
        <button
          type="button"
          onClick={() => {
            onButtonPop();
            setFocusedCategory('all');
          }}
          className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 text-xs font-semibold transition-colors ${
            focusedCategory === 'all'
              ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-500/40 dark:bg-indigo-500/20 dark:text-indigo-200'
              : 'border-cik-line bg-cik-surface text-cik-text-2 hover:bg-cik-surface-2'
          }`}
        >
          <span>{lang === 'tr' ? 'Tüm Konular' : 'All Topics'}</span>
        </button>

        {categoryDomains.map((cat) => {
          const selected = focusedCategory === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                onButtonPop();
                setFocusedCategory(cat.id as CategoryFilter);
              }}
              className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 text-xs font-medium transition-colors ${
                selected
                  ? 'border-indigo-300 bg-indigo-50 font-semibold text-indigo-700 dark:border-indigo-500/40 dark:bg-indigo-500/20 dark:text-indigo-200'
                  : 'border-cik-line bg-cik-surface text-cik-text-2 hover:bg-cik-surface-2 hover:text-cik-text'
              }`}
            >
              <CategoryIcon id={cat.id as CategoryFilter} size={14} />
              <span>{cat.label[lang]}</span>
            </button>
          );
        })}
      </div>
    </div>
  );

  const rightSidebarColumn = (
    <div className="space-y-4">
      {/* Daily Sprint 5/5 Card */}
      <div className="rounded-2xl border border-cik-line bg-cik-surface p-5 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-cik-cta">
            <Sparkles size={14} aria-hidden="true" />
            <span>{lang === 'tr' ? 'Günlük Sprint' : 'Daily Sprint'}</span>
          </span>
          <span className="tabular-nums rounded-xl bg-cik-butter px-2.5 py-0.5 text-xs font-bold text-cik-butter-text">
            {dailyCompleted
              ? `${t.dailySprintDoneBadge}${dailyBestScore > 0 ? ` · ${dailyBestScore} XP` : ''}`
              : `${clampedRecent}/5`}
          </span>
        </div>

        <p
          data-testid="quiz-hub-progress-strip"
          className="cik-footnote cik-tabular mt-2.5 text-cik-text-2"
        >
          {clampedRecent}/5
          {' · '}
          {dailyCompleted
            ? `${t.dailySprintDoneBadge}${dailyBestScore > 0 ? ` · ${dailyBestScore} XP` : ''}`
            : t.dailySprintTitle}
        </p>

        <div className="mt-3 flex items-center gap-1.5" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((slot) => (
            <span
              key={slot}
              className={`h-2 flex-1 rounded-full ${
                slot < clampedRecent ? 'bg-cik-cta' : 'bg-cik-surface-2'
              }`}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={() => {
            onButtonPop();
            onSelectMode(dailyCompleted ? 'memory' : 'daily');
          }}
          className="mt-4 inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl bg-cik-cta px-4 text-xs font-bold text-cik-on-cta transition-colors hover:bg-cik-cta-pressed"
        >
          <span>
            {dailyCompleted
              ? lang === 'tr'
                ? 'Hafıza Quizini Başlat'
                : 'Start Memory Quiz'
              : lang === 'tr'
                ? 'Günlük Sprinti Çöz'
                : 'Play Daily Sprint'}
          </span>
          <ArrowRight size={15} aria-hidden="true" />
        </button>
      </div>

      {/* Category Accuracy Summary */}
      <div className="rounded-2xl border border-cik-line bg-cik-surface p-5 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-cik-text-2">
            <BarChart3 size={14} className="text-cik-cta" aria-hidden="true" />
            <span>{lang === 'tr' ? 'Kategori İsabeti' : 'Category Accuracy'}</span>
          </span>
        </div>

        {accuracySummaryRows.length > 0 ? (
          <div className="mt-3.5 space-y-3">
            {accuracySummaryRows.map(({ cat, attempts, avgPct }) => (
              <div key={cat.id} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-cik-text">
                    <CategoryIcon id={cat.id} size={14} />
                    <span className="truncate">{cat.label[lang]}</span>
                  </span>
                  <span className="tabular-nums font-bold text-cik-text-2">
                    %{avgPct} · {attempts}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-cik-surface-2">
                  <div
                    className="h-full rounded-full bg-cik-cta"
                    style={{ width: `${Math.min(100, Math.max(4, avgPct))}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-3 text-xs leading-relaxed text-cik-text-2">
            {lang === 'tr'
              ? 'Quiz çözdükçe kategori bazlı isabet yüzdelerin burada görünecek.'
              : 'Your per-category accuracy stats will appear here as you answer quizzes.'}
          </p>
        )}
      </div>

      {/* Quick Mode Switcher */}
      <div className="rounded-2xl border border-cik-line bg-cik-surface p-5 shadow-sm">
        <p className="text-xs font-bold uppercase tracking-wide text-cik-text-2">
          {lang === 'tr' ? 'Hızlı Geçiş' : 'Quick Switch'}
        </p>
        <div className="mt-3 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => {
              onButtonPop();
              onSelectMode('memory');
            }}
            className="inline-flex min-h-10 w-full items-center justify-between rounded-xl border border-cik-line bg-cik-surface-2 px-3.5 text-xs font-semibold text-cik-text transition-colors hover:border-indigo-300 dark:hover:border-indigo-500/40"
          >
            <span className="inline-flex items-center gap-2">
              <Brain size={15} className="text-cik-cta" aria-hidden="true" />
              <span>{t.memoryQuizTitle}</span>
            </span>
            <span className="tabular-nums text-cik-text-2">{clampedRecent}/5</span>
          </button>

          <Link
            href={lang === 'en' ? '/daily?lang=en' : '/daily'}
            className="inline-flex min-h-10 w-full items-center justify-between rounded-xl border border-amber-200 bg-cik-butter px-3.5 text-xs font-bold text-cik-butter-text transition-opacity hover:opacity-90 dark:border-amber-800/40"
          >
            <span className="inline-flex items-center gap-2">
              <CalendarCheck size={15} aria-hidden="true" />
              <span>{lang === 'tr' ? "Günün 3'lü Tahmini" : 'Daily Triple'}</span>
            </span>
            <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </div>
  );

  const modesGrid = (
    <div className={`grid gap-4 ${isPage ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
      {modes.map((mode) => (
        <motion.button
          key={mode.id}
          type="button"
          whileTap={reduced ? undefined : { scale: 0.98 }}
          transition={sheetTransition(reduced, 'close')}
          onClick={() => {
            onButtonPop();
            onSelectMode(mode.id);
          }}
          data-testid={mode.testId}
          className={`flex min-h-[104px] w-full items-start gap-4 rounded-2xl border border-cik-line bg-cik-surface p-5 text-left text-cik-text shadow-sm transition-colors hover:border-indigo-300 dark:hover:border-indigo-500/40 ${focusRing}`}
        >
          <span
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${mode.tone}`}
          >
            {mode.icon}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-display text-base font-bold text-cik-text">{mode.title}</span>
              {mode.meta ? (
                <span className="tabular-nums inline-flex items-center gap-1 rounded-xl bg-cik-butter px-2.5 py-0.5 text-[11px] font-bold text-cik-butter-text">
                  {mode.id === 'daily' && dailyCompleted ? (
                    <CheckCircle2 size={13} strokeWidth={2.2} aria-hidden="true" />
                  ) : null}
                  {mode.meta}
                </span>
              ) : null}
            </span>
            <span className="mt-1.5 block text-xs leading-relaxed text-cik-text-2">{mode.body}</span>
          </span>
          {mode.id === 'daily' && !mode.meta ? (
            <Timer size={18} strokeWidth={2} className="shrink-0 text-cik-text-2" aria-hidden="true" />
          ) : null}
        </motion.button>
      ))}
    </div>
  );

  const body = (
    <div className="space-y-6">
      {!isPage && (
        <div className="absolute right-3 top-3">
          <IconButton
            label={t.sheetClose}
            data-testid="quiz-hub-close-btn"
            onClick={() => {
              onButtonPop();
              onClose();
            }}
          >
            <X size={20} strokeWidth={2} aria-hidden="true" />
          </IconButton>
        </div>
      )}

      {/* Horizontal Header Bar */}
      <div className="flex flex-col gap-4 border-b border-cik-line pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <img
            src={STATE_ILLUSTRATION_PATHS.quizCelebration}
            alt=""
            aria-hidden="true"
            width={56}
            height={56}
            className="h-14 w-14 shrink-0 object-contain"
          />
          <div className="min-w-0">
            <h2 className="font-display text-2xl font-bold tracking-tight text-cik-text">
              {t.quizHubTitle}
            </h2>
            <p className="mt-0.5 text-sm text-cik-text-2">{t.quizHubSubtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="tabular-nums inline-flex items-center gap-1.5 rounded-xl border border-cik-line bg-cik-surface px-3 py-1.5 text-xs font-bold text-cik-text shadow-sm">
            <Flame size={14} className="text-amber-500" aria-hidden="true" />
            <span>
              {streakDays} {lang === 'tr' ? 'gün' : 'd'}
            </span>
          </span>
          <span className="tabular-nums inline-flex items-center gap-1.5 rounded-xl border border-cik-line bg-cik-surface px-3 py-1.5 text-xs font-bold text-cik-text shadow-sm">
            <Sparkles size={14} className="text-cik-cta" aria-hidden="true" />
            <span>{xp.toLocaleString()} XP</span>
          </span>
          {dailyBestScore > 0 ? (
            <span className="tabular-nums inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-cik-butter px-3 py-1.5 text-xs font-bold text-cik-butter-text dark:border-amber-800/40">
              <Trophy size={14} aria-hidden="true" />
              <span>{dailyBestScore} XP</span>
            </span>
          ) : null}
        </div>
      </div>

      {/* Compact 4-Group + Single-Row Category Strip */}
      {categoryFilterBar}

      {isPage ? (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-8">
            {dailyGuessFact && onDailyGuessReward ? (
              <DailyGuessCard
                fact={dailyGuessFact}
                lang={lang}
                onGuessReward={onDailyGuessReward}
                onButtonPop={onButtonPop}
              />
            ) : null}
            {modesGrid}
          </div>
          <div className="lg:col-span-4">{rightSidebarColumn}</div>
        </div>
      ) : (
        <div className="space-y-5">
          {rightSidebarColumn}
          {dailyGuessFact && onDailyGuessReward ? (
            <DailyGuessCard
              fact={dailyGuessFact}
              lang={lang}
              onGuessReward={onDailyGuessReward}
              onButtonPop={onButtonPop}
            />
          ) : null}
          {modesGrid}
        </div>
      )}
    </div>
  );

  return (
    <div
      role={isPage ? 'region' : 'dialog'}
      aria-modal={isPage ? undefined : true}
      aria-label={t.quizHubTitle}
      data-testid="quiz-hub-modal"
      data-presentation={presentation}
      className={
        isPage
          ? 'relative z-20 w-full flex-1 bg-cik-bg text-cik-text'
          : 'fixed inset-0 z-modal flex h-full w-full items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm'
      }
    >
      <motion.div
        initial={reduced || isPage ? { opacity: 1, y: 0 } : { opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={sheetTransition(reduced, 'open')}
        className={
          isPage
            ? `relative outline-none ring-0 focus:outline-none focus:ring-0 ${pageContainer}`
            : 'relative max-h-[86dvh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-cik-line bg-cik-bg-elevated p-6 pb-8 text-cik-text shadow-2xl outline-none ring-0 focus:outline-none focus:ring-0'
        }
      >
        {body}
      </motion.div>
    </div>
  );
}
