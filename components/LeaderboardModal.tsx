'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Button, EmptyState, IconButton, LeagueBadge, Skeleton } from '@/components/cikartma';
import FriendLeaguePanel from '@/components/FriendLeaguePanel';
import { motionSpring } from '@/lib/motion';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  Check,
  Crown,
  Mail,
  Medal,
  Radio,
  RefreshCw,
  Swords,
  Users,
  X,
} from 'lucide-react';
import { type Language, translations } from '@/i18n/translations';
import { DOCK_ICON_MAP, UI_ICON_PATHS } from '@/utils/icons8Assets';
import {
  fetchLeaderboardEntries,
  type LeaderboardEntry,
  type LeaderboardTab,
  pollLeaderboardUpdates,
} from '@/utils/leaderboardClient';
import { useEscapeClose } from '@/utils/useEscapeClose';
import { getLeagueInfo } from '@/utils/userMemory';

interface LeaderboardModalProps {
  open: boolean;
  isVisible?: boolean;
  lang: Language;
  nickname: string;
  userXp: number;
  weeklyXp: number;
  dailyBestScore: number;
  streakDays: number;
  initialLeagueCode?: string | null;
  presentation?: 'modal' | 'page';
  onClearInitialLeagueCode?: () => void;
  onInviteDuel?: () => void;
  onClose: () => void;
}

type ActiveLeaderboardSubTab = LeaderboardTab | 'friends';

const LEADERBOARD_SWR_CACHE = new Map<
  LeaderboardTab,
  { entries: LeaderboardEntry[]; isLiveBackend: boolean; updatedAt: number }
>();

export default function LeaderboardModal({
  open,
  isVisible,
  lang,
  nickname,
  userXp,
  weeklyXp,
  dailyBestScore,
  streakDays,
  initialLeagueCode = null,
  presentation = 'modal',
  onClearInitialLeagueCode,
  onInviteDuel,
  onClose,
}: LeaderboardModalProps) {
  const isPage = presentation === 'page';
  const activeVisible = isVisible ?? open;
  const t = translations[lang];
  const initialTab: ActiveLeaderboardSubTab = initialLeagueCode ? 'friends' : 'weekly';
  const [activeTab, setActiveTab] = useState<ActiveLeaderboardSubTab>(initialTab);
  const initialCached =
    initialTab !== 'friends' ? LEADERBOARD_SWR_CACHE.get(initialTab) : undefined;
  const [entries, setEntries] = useState<LeaderboardEntry[]>(initialCached?.entries ?? []);
  const [isLiveBackend, setIsLiveBackend] = useState(initialCached?.isLiveBackend ?? false);
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [authEmail, setAuthEmail] = useState<string | null>(null);
  const [isUserRowVisible, setIsUserRowVisible] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const userRowRef = useRef<HTMLDivElement | null>(null);
  const inFlightRef = useRef(false);
  const activeControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const preloadImg = new window.Image();
    preloadImg.decoding = 'sync';
    preloadImg.src = DOCK_ICON_MAP.leaderboard;

    const readAuthEmail = () => {
      try {
        const stored = window.localStorage.getItem('scrolly_auth_user_email');
        setAuthEmail(stored && stored.trim() ? stored.trim() : null);
      } catch {
        setAuthEmail(null);
      }
    };

    readAuthEmail();
    const onAuthChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ user?: { email?: string } | null }>).detail;
      if (detail && 'user' in detail) {
        const nextEmail = detail.user?.email?.trim() || null;
        setAuthEmail(nextEmail);
      } else {
        readAuthEmail();
      }
    };
    window.addEventListener('scrolly-auth-changed', onAuthChanged as EventListener);
    window.addEventListener('storage', readAuthEmail);
    return () => {
      window.removeEventListener('scrolly-auth-changed', onAuthChanged as EventListener);
      window.removeEventListener('storage', readAuthEmail);
    };
  }, [open]);

  const handleInviteClick = async () => {
    if (onInviteDuel) {
      onInviteDuel();
      return;
    }
    try {
      const url = typeof window !== 'undefined' ? window.location.origin : 'https://scrolly.live';
      await navigator.clipboard.writeText(url);
      setInviteCopied(true);
      setTimeout(() => setInviteCopied(false), 2400);
    } catch {
      // Ignore clipboard failure
    }
  };

  const league = getLeagueInfo(userXp, lang);

  useEffect(() => {
    if (open && initialLeagueCode) {
      setActiveTab('friends');
    }
  }, [open, initialLeagueCode]);

  const loadLeaderboard = useCallback(
    async (background = false, externalSignal?: AbortSignal) => {
      if (activeTab === 'friends' || externalSignal?.aborted || inFlightRef.current) return;

      const controller = new AbortController();
      const onExternalAbort = () => controller.abort();
      externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

      activeControllerRef.current = controller;
      inFlightRef.current = true;

      if (background) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setHasError(false);

      try {
        const result = await fetchLeaderboardEntries(
          activeTab,
          nickname,
          userXp,
          weeklyXp,
          dailyBestScore,
          streakDays,
          controller.signal
        );
        if (controller.signal.aborted || result.aborted) return;
        const live = Boolean(result.isLiveBackend);
        if (!result.degraded) {
          LEADERBOARD_SWR_CACHE.set(activeTab, {
            entries: result.entries,
            isLiveBackend: live,
            updatedAt: Date.now(),
          });
        }
        setEntries(result.entries);
        setIsLiveBackend(live);
        setHasError(Boolean(result.degraded));
      } catch {
        if (controller.signal.aborted) return;
        setHasError(true);
      } finally {
        externalSignal?.removeEventListener('abort', onExternalAbort);
        if (activeControllerRef.current === controller) {
          activeControllerRef.current = null;
          inFlightRef.current = false;
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [activeTab, nickname, userXp, weeklyXp, dailyBestScore, streakDays]
  );

  useEffect(() => {
    if (!open || !activeVisible || activeTab === 'friends') {
      activeControllerRef.current?.abort();
      activeControllerRef.current = null;
      inFlightRef.current = false;
      return;
    }
    const effectController = new AbortController();
    const cached = LEADERBOARD_SWR_CACHE.get(activeTab);
    if (cached && cached.entries.length > 0) {
      setEntries(cached.entries);
      setIsLiveBackend(cached.isLiveBackend);
      setIsLoading(false);
      void loadLeaderboard(true, effectController.signal);
    } else {
      void loadLeaderboard(false, effectController.signal);
    }
    const unsub = pollLeaderboardUpdates((signal) => loadLeaderboard(true, signal));
    return () => {
      effectController.abort();
      activeControllerRef.current?.abort();
      activeControllerRef.current = null;
      inFlightRef.current = false;
      unsub();
    };
  }, [open, activeVisible, activeTab, loadLeaderboard]);

  useEscapeClose(open && activeVisible && !isPage, onClose);

  const progressPct = useMemo(() => {
    if (!league.nextMinXp) return 100;
    const span = league.nextMinXp - league.minXp;
    const current = userXp - league.minXp;
    return Math.min(100, Math.max(4, Math.round((current / span) * 100)));
  }, [league, userXp]);

  const myEntry = useMemo(() => entries.find((e) => e.isUser) ?? null, [entries]);

  useEffect(() => {
    if (!open || activeTab === 'friends' || isLoading || !myEntry || entries.length === 0) {
      setIsUserRowVisible(false);
      return;
    }
    const rowEl = userRowRef.current;
    const containerEl = listRef.current;
    if (!rowEl || typeof IntersectionObserver === 'undefined') {
      setIsUserRowVisible(Boolean(myEntry && entries.length <= 5));
      return;
    }
    const observer = new IntersectionObserver(
      (observed) => {
        const first = observed[0];
        if (first) setIsUserRowVisible(first.isIntersecting);
      },
      { root: isPage ? null : containerEl, threshold: 0.55 }
    );
    observer.observe(rowEl);
    return () => observer.disconnect();
  }, [open, isPage, activeTab, isLoading, myEntry, entries]);
  const myRank = myEntry?.rank ?? 1;
  const activeTabScore =
    myEntry?.score ??
    (activeTab === 'daily'
      ? dailyBestScore
      : activeTab === 'weekly'
        ? Math.max(weeklyXp, userXp)
        : userXp);

  const tabMetricLabel =
    activeTab === 'daily'
      ? lang === 'tr'
        ? 'Bugünün En İyisi'
        : "Today's Best"
      : activeTab === 'weekly'
        ? lang === 'tr'
          ? 'Haftalık XP'
          : 'Weekly XP'
        : lang === 'tr'
          ? 'Toplam XP'
          : 'Total XP';

  const myZoneBadge = myEntry
    ? myEntry.zone === 'promotion'
      ? {
          label: lang === 'tr' ? '▲ Yükselme Hattı' : '▲ Promotion Zone',
          cls: 'bg-cik-mint text-cik-mint-text',
        }
      : myEntry.zone === 'relegation'
        ? {
            label: lang === 'tr' ? '▼ Düşme Riski' : '▼ Relegation Risk',
            cls: 'bg-cik-rose text-cik-rose-text',
          }
        : {
            label: lang === 'tr' ? '● Güvenli Bölge' : '● Safe Zone',
            cls: 'bg-cik-surface-2 text-cik-text',
          }
    : null;

  const scrollToMyRank = () => {
    userRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const reduced = useReducedMotion() === true;

  if (!open) return null;

  const shell = isPage
    ? 'relative z-20 w-full flex-1 bg-cik-bg text-cik-text outline-none ring-0 focus:outline-none focus:ring-0'
    : 'fixed inset-0 z-modal flex h-full w-full items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm outline-none ring-0 focus:outline-none focus:ring-0';
  const panel = isPage
    ? 'relative mx-auto w-full max-w-5xl space-y-6 px-4 pt-[calc(env(safe-area-inset-top)+1rem)] pb-28 outline-none ring-0 focus:outline-none focus:ring-0 sm:px-6 lg:px-10 lg:py-8 lg:pb-28'
    : 'scrollbar-thin relative flex max-h-[86dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-cik-line bg-cik-bg-elevated p-5 pb-6 text-cik-text shadow-2xl outline-none ring-0 focus:outline-none focus:ring-0';

  const topThree = entries.slice(0, 3);
  const podiumOrder = topThree.length === 3 ? [topThree[1], topThree[0], topThree[2]] : topThree;

  return (
    <div
      role={isPage ? 'region' : 'dialog'}
      aria-modal={isPage ? undefined : true}
      aria-label={t.leaderboardTitle}
      data-testid="leaderboard-modal"
      data-presentation={presentation}
      className={shell}
    >
      <motion.div
        initial={reduced || isPage ? { opacity: 1, y: 0 } : { opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={reduced ? { duration: 0.15 } : motionSpring.sheetOpen}
        className={panel}
      >
        {!isPage && (
          <div className="absolute right-3 top-3">
            <IconButton label={t.sheetClose} data-testid="leaderboard-close-btn" onClick={onClose}>
              <X size={20} strokeWidth={2} aria-hidden="true" />
            </IconButton>
          </div>
        )}

        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="cik-title-3 text-cik-text">{t.leaderboardTitle}</h2>
            <p className="cik-footnote mt-1 inline-flex items-center gap-2 text-cik-text-2">
              <Radio
                size={16}
                strokeWidth={2}
                className={isLiveBackend ? 'text-cik-mint-text' : 'text-cik-butter-text'}
                aria-hidden="true"
              />
              <span>{isLiveBackend ? t.lbLiveBackend : t.leaderboardTitle}</span>
              <span className="cik-tabular inline-flex items-center gap-1 rounded-pill bg-cik-surface px-2 py-1">
                <Users size={16} strokeWidth={2} aria-hidden="true" />
                {entries.length}
              </span>
            </p>
          </div>
          <IconButton
            label={lang === 'tr' ? 'Sıralamayı yenile' : 'Refresh ranking'}
            data-testid="leaderboard-refresh-btn"
            disabled={isLoading || isRefreshing}
            onClick={() => void loadLeaderboard(true)}
          >
            <RefreshCw
              size={20}
              strokeWidth={2}
              className={isLoading || isRefreshing ? 'animate-spin' : ''}
              aria-hidden="true"
            />
          </IconButton>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-center">
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-cik-line bg-cik-surface-2 p-1.5 sm:grid-cols-4 lg:col-span-6">
            {(
              [
                { id: 'daily', label: t.lbTabDaily },
                { id: 'weekly', label: t.lbTabWeekly },
                { id: 'alltime', label: t.lbTabAllTime },
                { id: 'friends', label: lang === 'tr' ? 'Arkadaş Ligim' : 'Friend League' },
              ] as const
            ).map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    if (tab.id === activeTab) return;
                    if (tab.id !== 'friends') {
                      const cached = LEADERBOARD_SWR_CACHE.get(tab.id);
                      if (cached && cached.entries.length > 0) {
                        setEntries(cached.entries);
                        setIsLiveBackend(cached.isLiveBackend);
                        setIsLoading(false);
                      } else {
                        setEntries([]);
                        setIsLoading(true);
                      }
                    }
                    setHasError(false);
                    setActiveTab(tab.id);
                  }}
                  data-testid={`lb-tab-${tab.id}`}
                  className={`min-h-10 rounded-xl px-2.5 text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-cik-focus ${
                    isActive
                      ? 'bg-cik-cta text-cik-on-cta shadow-sm'
                      : 'text-cik-text-2 hover:bg-cik-surface hover:text-cik-text'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {activeTab !== 'friends' ? (
            <div className="rounded-2xl border border-cik-line bg-cik-surface p-4 shadow-sm lg:col-span-6">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <LeagueBadge tier={league.id} size={40} lang={lang} />
                  <div>
                    <p className="font-display text-sm font-bold text-cik-text">{league.label}</p>
                    <p className="text-xs text-cik-text-2">{tabMetricLabel}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={scrollToMyRank}
                  className="tabular-nums rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 transition-colors hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-200 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-cik-focus"
                >
                  #{myRank} · {activeTabScore.toLocaleString()} XP
                </button>
              </div>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-cik-surface-2">
                <motion.div
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: progressPct / 100 }}
                  transition={reduced ? { duration: 0.15 } : motionSpring.reveal}
                  style={{ originX: 0 }}
                  className="h-full w-full rounded-full bg-cik-cta"
                />
              </div>
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                <p className="tabular-nums text-xs text-cik-text-2">
                  {league.nextMinXp
                    ? `${t.nextLeagueLabel}: ${league.nextMinXp} XP (${Math.max(0, league.nextMinXp - userXp)} XP)`
                    : t.maxLeagueReached}
                </p>
                {myZoneBadge ? (
                  <span className={`cik-caption-2 rounded-xl px-2.5 py-0.5 ${myZoneBadge.cls}`}>
                    {myZoneBadge.label}
                  </span>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>

        {activeTab === 'friends' ? (
          <FriendLeaguePanel
            lang={lang}
            nickname={nickname}
            userWeeklyXp={weeklyXp > 0 ? weeklyXp : userXp}
            initialLeagueCode={initialLeagueCode}
            onClearInitialLeagueCode={onClearInitialLeagueCode}
          />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <p className="cik-footnote flex items-center gap-2 rounded-xl border border-emerald-200 bg-cik-mint px-3.5 py-2 text-cik-mint-text dark:border-emerald-800/40">
                <ArrowUpRight size={16} strokeWidth={2} aria-hidden="true" />
                {t.promotionZone}
              </p>
              <p className="cik-footnote flex items-center justify-start gap-2 rounded-xl border border-red-200 bg-cik-rose px-3.5 py-2 text-cik-rose-text dark:border-red-800/40 sm:justify-end">
                <ArrowDownRight size={16} strokeWidth={2} aria-hidden="true" />
                {t.relegationZone}
              </p>
            </div>

            {hasError && (
              <div
                data-testid="leaderboard-error-state"
                className="flex items-center justify-between gap-3 rounded-2xl border border-red-200 bg-cik-rose px-4 py-3 text-cik-rose-text dark:border-red-800/40"
              >
                <span className="cik-footnote inline-flex items-center gap-2">
                  <AlertCircle size={16} strokeWidth={2} aria-hidden="true" />
                  <span>
                    {lang === 'tr'
                      ? 'Bir şeyler ters gitti. Tekrar dene.'
                      : 'Something went wrong. Try again.'}
                  </span>
                </span>
                <Button onClick={() => void loadLeaderboard(false)}>
                  {lang === 'tr' ? 'Tekrar dene' : 'Try again'}
                </Button>
              </div>
            )}

            <div
              ref={listRef}
              data-testid="leaderboard-list"
              className={
                isPage
                  ? 'space-y-4 pb-24'
                  : 'scrollbar-thin min-h-0 flex-1 space-y-2 overflow-y-auto overflow-x-hidden px-1 pb-24'
              }
            >
              {isLoading ? (
                <div data-testid="leaderboard-loading" className="flex flex-col gap-2">
                  {[0, 1, 2, 3, 4].map((skeletonIdx) => (
                    <Skeleton key={skeletonIdx} className="h-14 w-full rounded-2xl" />
                  ))}
                </div>
              ) : entries.length === 0 ? (
                <div data-testid="leaderboard-empty-state">
                  <EmptyState
                    title={
                      lang === 'tr' ? 'Bu listede henüz skor yok.' : 'No scores on this list yet.'
                    }
                    body={
                      lang === 'tr'
                        ? 'Bir quiz ya da Scrolla maçı oyna, ilk satır senin olsun.'
                        : 'Play a quiz or a Scrolla match to take the first row.'
                    }
                    imageSrc={UI_ICON_PATHS.explorer}
                  />
                </div>
              ) : (
                <>
                  {/* Top 3 Podium Showcase (Desktop/Wide View) */}
                  {podiumOrder.length === 3 && (
                    <div className="grid grid-cols-3 items-end gap-3 pt-2">
                      {podiumOrder.map((pRow) => {
                        const isFirst = pRow.rank === 1;
                        const rankTone = isFirst
                          ? 'border-amber-300 bg-amber-50/70 dark:border-amber-500/40 dark:bg-amber-500/10 sm:py-5'
                          : pRow.rank === 2
                            ? 'border-indigo-200 bg-indigo-50/50 dark:border-indigo-500/30 dark:bg-indigo-500/10'
                            : 'border-cik-line bg-cik-surface';
                        return (
                          <div
                            key={`podium-${pRow.id}`}
                            className={`flex flex-col items-center rounded-2xl border p-3.5 text-center shadow-sm ${rankTone}`}
                          >
                            <div className="flex items-center gap-1 text-xs font-extrabold text-cik-text-2">
                              {isFirst ? (
                                <Crown size={15} className="text-amber-500" aria-hidden="true" />
                              ) : (
                                <Medal size={15} className="text-cik-cta" aria-hidden="true" />
                              )}
                              <span className="tabular-nums">#{pRow.rank}</span>
                            </div>
                            <span className="mt-1.5 text-2xl" aria-hidden="true">
                              {pRow.avatar}
                            </span>
                            <p
                              className="mt-1 line-clamp-2 w-full break-words text-xs font-bold leading-tight text-cik-text sm:text-sm"
                              title={pRow.name}
                            >
                              {pRow.name}
                            </p>
                            <p className="tabular-nums mt-1 text-xs font-extrabold text-cik-cta">
                              {pRow.score.toLocaleString()} XP
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Full Spacious Ranking Table */}
                  <div className="overflow-hidden rounded-2xl border border-cik-line bg-cik-surface shadow-sm">
                    <div className="hidden grid-cols-[56px_minmax(220px,1fr)_120px_76px_112px] items-center gap-3 border-b border-cik-line bg-cik-surface-2 px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-cik-text-2 md:grid">
                      <span>{lang === 'tr' ? 'Sıra' : 'Rank'}</span>
                      <span>{lang === 'tr' ? 'Oyuncu' : 'Player'}</span>
                      <span>{lang === 'tr' ? 'Durum' : 'Zone'}</span>
                      <span className="text-right">{lang === 'tr' ? 'Seri' : 'Streak'}</span>
                      <span className="text-right">XP</span>
                    </div>
                    <div className="divide-y divide-cik-line">
                      {entries.map((row, idx) => {
                        const prevRow = idx > 0 ? entries[idx - 1] : null;
                        const showPromotionCutoff =
                          prevRow?.zone === 'promotion' && row.zone !== 'promotion';
                        const showRelegationCutoff =
                          row.zone === 'relegation' && prevRow?.zone !== 'relegation';
                        const rowHighlight = row.isUser
                          ? 'bg-cik-cta/10'
                          : 'hover:bg-cik-surface-2/60';
                        const zonePill =
                          row.zone === 'promotion'
                            ? {
                                label: lang === 'tr' ? 'Yükselme' : 'Promote',
                                cls: 'bg-cik-mint text-cik-mint-text',
                              }
                            : row.zone === 'relegation'
                              ? {
                                  label: lang === 'tr' ? 'Düşme' : 'Risk',
                                  cls: 'bg-cik-rose text-cik-rose-text',
                                }
                              : {
                                  label: lang === 'tr' ? 'Güvenli' : 'Safe',
                                  cls: 'bg-cik-surface-2 text-cik-text-2',
                                };
                        return (
                          <React.Fragment key={row.id}>
                            {showPromotionCutoff && (
                              <div className="cik-caption-2 flex items-center gap-2 bg-cik-mint/60 px-4 py-1.5 text-cik-mint-text">
                                <span className="h-0.5 flex-1 bg-cik-mint-text/30" />
                                <span>{t.promotionZone}</span>
                                <span className="h-0.5 flex-1 bg-cik-mint-text/30" />
                              </div>
                            )}
                            {showRelegationCutoff && (
                              <div className="cik-caption-2 flex items-center gap-2 bg-cik-rose/60 px-4 py-1.5 text-cik-rose-text">
                                <span className="h-0.5 flex-1 bg-cik-rose-text/30" />
                                <span>{t.relegationZone}</span>
                                <span className="h-0.5 flex-1 bg-cik-rose-text/30" />
                              </div>
                            )}
                            <div
                              ref={row.isUser ? userRowRef : undefined}
                              data-zone={row.zone}
                              className={`flex items-center justify-between gap-3 px-4 py-3 transition-colors md:grid md:grid-cols-[56px_minmax(220px,1fr)_120px_76px_112px] ${rowHighlight}`}
                            >
                              <div className="flex items-center gap-2">
                                <span
                                  className={`h-6 w-1 shrink-0 rounded-full ${
                                    row.zone === 'promotion'
                                      ? 'bg-emerald-500'
                                      : row.zone === 'relegation'
                                        ? 'bg-red-500'
                                        : 'bg-cik-line'
                                  }`}
                                  aria-hidden="true"
                                />
                                <span className="tabular-nums w-8 text-center text-xs font-bold text-cik-text-2">
                                  {row.rank === 1 ? (
                                    <>
                                      <Crown
                                        size={16}
                                        strokeWidth={2}
                                        className="mx-auto text-amber-500"
                                        aria-hidden="true"
                                      />
                                      <span className="sr-only">#1</span>
                                    </>
                                  ) : row.rank === 2 || row.rank === 3 ? (
                                    <>
                                      <Medal
                                        size={16}
                                        strokeWidth={2}
                                        className="mx-auto text-cik-cta"
                                        aria-hidden="true"
                                      />
                                      <span className="sr-only">#{row.rank}</span>
                                    </>
                                  ) : (
                                    `#${row.rank}`
                                  )}
                                </span>
                              </div>

                              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                <span className="shrink-0 text-base" aria-hidden="true">
                                  {row.avatar}
                                </span>
                                <span
                                  className="break-words text-sm font-bold leading-snug text-cik-text"
                                  title={row.name}
                                >
                                  {row.name}
                                </span>
                                {row.isUser ? (
                                  <span className="shrink-0 rounded-xl bg-cik-cta px-2 py-0.5 text-[11px] font-bold text-cik-on-cta">
                                    {t.youTag}
                                  </span>
                                ) : null}
                              </div>

                              <div className="hidden md:flex">
                                <span
                                  className={`rounded-xl px-2.5 py-0.5 text-[11px] font-semibold ${zonePill.cls}`}
                                >
                                  {zonePill.label}
                                </span>
                              </div>

                              <div className="tabular-nums flex items-center justify-end gap-1 text-xs font-bold text-cik-butter-text">
                                <img
                                  src={UI_ICON_PATHS.streakFire}
                                  alt=""
                                  aria-hidden="true"
                                  width={15}
                                  height={15}
                                  className="h-3.5 w-3.5 object-contain"
                                />
                                <span>{row.streak}</span>
                              </div>

                              <div className="tabular-nums text-right">
                                <span className="inline-block rounded-xl bg-cik-surface-2 px-2.5 py-1 text-xs font-extrabold text-cik-text">
                                  {row.score.toLocaleString()} XP
                                </span>
                              </div>
                            </div>
                          </React.Fragment>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}

              <div
                className={`grid gap-4 ${!authEmail ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'}`}
              >
                <div
                  data-testid="leaderboard-invite-card"
                  className="rounded-2xl border border-cik-line bg-cik-surface p-5 text-center shadow-sm"
                >
                  <p className="font-display text-base font-bold text-cik-text">
                    {t.lbInviteTitle}
                  </p>
                  <p className="mt-1 text-xs text-cik-text-2">{t.lbInviteSubtitle}</p>
                  <Button
                    data-testid="leaderboard-invite-btn"
                    className="mt-4 w-full"
                    onClick={() => void handleInviteClick()}
                  >
                    {inviteCopied ? (
                      <Check size={18} strokeWidth={2} aria-hidden="true" />
                    ) : (
                      <Swords size={18} strokeWidth={2} aria-hidden="true" />
                    )}
                    <span>{inviteCopied ? t.copiedLink : t.lbInviteBtn}</span>
                  </Button>
                </div>

                {!authEmail && (
                  <div
                    data-testid="leaderboard-auth-cta"
                    className="flex flex-col justify-between gap-3 rounded-2xl border border-cik-line bg-cik-surface p-5 shadow-sm"
                  >
                    <div>
                      <p className="font-display text-base font-bold text-cik-text">
                        {lang === 'tr'
                          ? 'Skorunu cihazlar arasında sakla'
                          : 'Save your rank across devices'}
                      </p>
                      <p className="mt-1 text-xs text-cik-text-2">
                        {lang === 'tr'
                          ? 'E-posta bağlayarak seri ve lig sıralamanı koru.'
                          : 'Link your email to sync streak and league standing.'}
                      </p>
                    </div>
                    <Button
                      className="w-full"
                      onClick={() =>
                        window.dispatchEvent(
                          new CustomEvent('scrolly-open-auth', {
                            detail: { trigger: 'leaderboard' },
                          })
                        )
                      }
                    >
                      <Mail size={16} strokeWidth={2} aria-hidden="true" />
                      <span>{lang === 'tr' ? 'Hesabı bağla' : 'Connect account'}</span>
                    </Button>
                  </div>
                )}
              </div>
            </div>

            {/* Dedicated pinned user bar (sticky bottom in desktop page flow) */}
            {!isLoading && (!myEntry || !isUserRowVisible) && (
              <div
                data-testid="leaderboard-pinned-user-footer"
                onClick={scrollToMyRank}
                className={`${
                  isPage ? 'sticky bottom-4 z-20' : 'mt-2 shrink-0'
                } flex min-h-[56px] cursor-pointer items-center justify-between gap-2.5 rounded-2xl border-2 border-cik-cta bg-cik-surface/95 px-4 py-2.5 text-cik-text shadow-lg backdrop-blur-md`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span className="tabular-nums w-8 shrink-0 text-center text-xs font-extrabold text-cik-cta">
                    #{myRank}
                  </span>
                  <span className="shrink-0 text-base" aria-hidden="true">
                    {myEntry?.avatar || '🧭'}
                  </span>
                  <span
                    className="min-w-0 flex-1 truncate text-sm font-bold"
                    title={myEntry?.name || nickname}
                  >
                    {myEntry?.name || nickname}
                  </span>
                  <span className="shrink-0 rounded-xl bg-cik-cta px-2 py-0.5 text-[11px] font-bold text-cik-on-cta">
                    {t.youTag}
                  </span>
                </div>
                <div className="tabular-nums flex shrink-0 items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 font-bold text-cik-butter-text">
                    <img
                      src={UI_ICON_PATHS.streakFire}
                      alt=""
                      aria-hidden="true"
                      width={16}
                      height={16}
                      className="h-4 w-4 object-contain"
                    />
                    {myEntry?.streak ?? streakDays}
                  </span>
                  <span className="rounded-xl bg-cik-surface-2 px-2.5 py-1 font-extrabold text-cik-text">
                    {activeTabScore.toLocaleString()} XP
                  </span>
                </div>
              </div>
            )}
          </>
        )}
      </motion.div>
    </div>
  );
}
