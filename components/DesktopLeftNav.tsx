'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarCheck, Flame, Mail, Moon, Sparkles, Sun, WifiOff } from 'lucide-react';
import { type Language } from '@/i18n/translations';
import type { DockTabId } from '@/utils/fluentAssets';
import BrandLogo from '@/components/BrandLogo';
import Icon from '@/components/cikartma/Icon';
import type { IconName } from '@/lib/iconMap';
import { useVerifiedOfflineStatus } from '@/utils/networkStatus';
import { loadUserMemory, localizeDisplayNickname, saveUserMemory } from '@/utils/userMemory';

export interface DesktopLeftNavProps {
  activeTab: DockTabId;
  activeRoute?: 'home' | 'daily' | 'studio';
  lang: Language;
  darkMode: boolean;
  showQuizDot: boolean;
  xp: number;
  streakDays: number;
  accountLabel?: string | null;
  accountEmail?: string | null;
  onSelectTab?: (tab: DockTabId) => void;
  onToggleDarkMode?: () => void;
  onBindEmail?: () => void;
}

const PRIMARY_TABS: Array<{
  id: DockTabId;
  tr: string;
  en: string;
  icon: IconName;
  hrefTr: string;
  hrefEn: string;
}> = [
  { id: 'explore', tr: 'Keşfet', en: 'Explore', icon: 'explore', hrefTr: '/', hrefEn: '/en' },
  { id: 'quiz', tr: 'Quiz', en: 'Quiz', icon: 'quiz', hrefTr: '/?tab=quiz', hrefEn: '/en?tab=quiz' },
  {
    id: 'leaderboard',
    tr: 'Sıralama',
    en: 'Leaderboard',
    icon: 'leaderboard',
    hrefTr: '/?tab=leaderboard',
    hrefEn: '/en?tab=leaderboard',
  },
  { id: 'duel', tr: 'Scrolla', en: 'Scrolla', icon: 'duel', hrefTr: '/?tab=duel', hrefEn: '/en?tab=duel' },
  { id: 'diploma', tr: 'Profil', en: 'Profile', icon: 'profile', hrefTr: '/?tab=profile', hrefEn: '/en?tab=profile' },
];

export default function DesktopLeftNav({
  activeTab,
  activeRoute = 'home',
  lang,
  darkMode,
  showQuizDot,
  xp,
  streakDays,
  accountLabel = null,
  accountEmail = null,
  onSelectTab,
  onToggleDarkMode,
  onBindEmail,
}: DesktopLeftNavProps) {
  const isOffline = useVerifiedOfflineStatus();
  const [domDark, setDomDark] = useState(darkMode);
  const isGuest = !accountEmail;
  const effectiveDark = onToggleDarkMode ? darkMode : domDark;
  const highlightedTab =
    activeRoute === 'home' ? (activeTab === 'language' ? 'explore' : activeTab) : null;
  const locale = lang === 'en' ? 'en' : 'tr';
  const displayAccountLabel = accountLabel ? localizeDisplayNickname(accountLabel, lang) : null;

  useEffect(() => {
    if (typeof document === 'undefined') return;
    setDomDark(document.documentElement.classList.contains('dark'));
  }, [darkMode]);

  const handleToggleTheme = () => {
    if (onToggleDarkMode) {
      onToggleDarkMode();
      setDomDark((prev) => !prev);
      return;
    }
    if (typeof document === 'undefined') return;
    const nextDark = !document.documentElement.classList.contains('dark');
    document.documentElement.classList.toggle('dark', nextDark);
    setDomDark(nextDark);
    try {
      const mem = loadUserMemory();
      saveUserMemory({
        ...mem,
        darkMode: nextDark,
        themeCustomized: true,
        appearance: nextDark ? 'dark' : 'light',
      });
    } catch {
      // Ignore storage failures
    }
  };

  const navItemCls = (active: boolean) =>
    `scrolly-tactile relative flex min-h-[44px] items-center justify-start gap-3 rounded-xl px-3 text-sm font-semibold transition-colors ${
      active
        ? 'border border-cik-cta/30 bg-cik-cta/10 text-cik-cta'
        : 'border border-transparent text-cik-text-2 hover:bg-cik-surface hover:text-cik-text'
    }`;

  const renderPrimaryItem = (item: (typeof PRIMARY_TABS)[number]) => {
    const active = highlightedTab === item.id;
    const label = lang === 'tr' ? item.tr : item.en;
    const content = (
      <>
        <span className="relative flex h-5 w-5 shrink-0 items-center justify-center">
          <Icon name={item.icon} size={20} tone={active ? 'active' : 'muted'} />
          {item.id === 'quiz' && showQuizDot ? (
            <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-cik-cta ring-2 ring-[var(--bg-subtle)]" />
          ) : null}
        </span>
        <span className="truncate">{label}</span>
      </>
    );

    if (onSelectTab) {
      return (
        <button
          key={item.id}
          type="button"
          data-testid={`desktop-nav-${item.id}`}
          aria-current={active ? 'page' : undefined}
          title={label}
          onClick={() => onSelectTab(item.id)}
          className={navItemCls(active)}
        >
          {content}
        </button>
      );
    }

    return (
      <Link
        key={item.id}
        href={lang === 'en' ? item.hrefEn : item.hrefTr}
        data-testid={`desktop-nav-${item.id}`}
        aria-current={active ? 'page' : undefined}
        title={label}
        className={navItemCls(active)}
      >
        {content}
      </Link>
    );
  };

  const dailyActive = activeRoute === 'daily';
  const studioActive = activeRoute === 'studio';

  return (
    <aside
      data-testid="desktop-left-nav"
      data-theme={effectiveDark ? 'dark' : 'light'}
      lang={locale}
      className="no-scrollbar relative z-content hidden h-screen w-64 shrink-0 flex-col overflow-y-auto border-r border-cik-line bg-[var(--bg-subtle)] px-3.5 py-5 text-cik-text lg:sticky lg:top-0 lg:flex lg:h-screen lg:self-start"
    >
      {/* Top Brand + Compact Theme Switcher */}
      <div className="mb-5 flex items-center justify-between gap-2 px-1.5">
        <Link href={lang === 'en' ? '/en' : '/'} className="flex min-w-0 items-center gap-2.5">
          <BrandLogo size={36} id="desktop-nav-brand" />
          <div className="min-w-0">
            <p className="font-display text-base font-extrabold tracking-tight text-cik-text">Scrolly</p>
            <p className="text-[11px] font-medium text-cik-text-2">
              {lang === 'tr' ? 'Bilim & Dil' : 'Science & Lang'}
            </p>
          </div>
        </Link>
        <button
          type="button"
          data-testid="sidebar-theme-toggle"
          onClick={handleToggleTheme}
          aria-label={
            effectiveDark
              ? lang === 'tr'
                ? 'Açık temaya geç'
                : 'Switch to light theme'
              : lang === 'tr'
                ? 'Koyu temaya geç'
                : 'Switch to dark theme'
          }
          title={
            effectiveDark
              ? lang === 'tr'
                ? 'Açık Tema'
                : 'Light Mode'
              : lang === 'tr'
                ? 'Koyu Tema'
                : 'Dark Mode'
          }
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cik-line bg-cik-surface text-cik-text shadow-sm transition-colors hover:bg-cik-surface-2"
        >
          {effectiveDark ? (
            <Sun className="h-4 w-4 text-cik-butter-text" aria-hidden="true" />
          ) : (
            <Moon className="h-4 w-4 text-cik-cta" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Ordered Navigation: Keşfet, Günün 3'lüsü, Quiz, Sıralama, Scrolla, Profil, Hikâye Stüdyosu */}
      <nav className="flex flex-1 flex-col gap-1" aria-label={lang === 'tr' ? 'Ana menü' : 'Main'}>
        {renderPrimaryItem(PRIMARY_TABS[0])}

        <Link
          href={lang === 'en' ? '/daily?lang=en' : '/daily'}
          data-testid="desktop-nav-daily"
          aria-current={dailyActive ? 'page' : undefined}
          title={lang === 'tr' ? "Günün 3'lüsü" : 'Daily Triple'}
          className={navItemCls(dailyActive)}
        >
          <span className="relative flex h-5 w-5 shrink-0 items-center justify-center">
            <CalendarCheck
              size={20}
              strokeWidth={2}
              className={dailyActive ? 'text-cik-cta' : 'text-cik-text-2'}
              aria-hidden="true"
            />
          </span>
          <span className="truncate">{lang === 'tr' ? "Günün 3'lüsü" : 'Daily Triple'}</span>
        </Link>

        {PRIMARY_TABS.slice(1).map((item) => renderPrimaryItem(item))}

        <Link
          href={lang === 'en' ? '/studio?lang=en' : '/studio'}
          data-testid="desktop-nav-create"
          aria-current={studioActive ? 'page' : undefined}
          title={lang === 'tr' ? 'Hikâye Stüdyosu' : 'Creator Studio'}
          className={`mt-1 ${navItemCls(studioActive)} justify-between`}
        >
          <span className="flex min-w-0 items-center gap-3">
            <Sparkles
              className="h-5 w-5 shrink-0 text-cik-cta"
              aria-hidden="true"
            />
            <span className="truncate">
              {lang === 'tr' ? 'Hikâye Stüdyosu' : 'Creator Studio'}
            </span>
          </span>
          <span className="shrink-0 rounded-md bg-cik-cta/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-cik-cta">
            {lang === 'tr' ? 'YENİ' : 'NEW'}
          </span>
        </Link>
      </nav>

      {/* Bottom Compact Session Summary */}
      <div className="mt-auto space-y-2.5 border-t border-cik-line pt-4">
        {isOffline ? (
          <div
            data-testid="desktop-offline-badge"
            className="flex min-h-10 items-center gap-2 rounded-xl border border-emerald-200 bg-cik-mint px-3 text-xs font-semibold text-cik-mint-text dark:border-emerald-800"
          >
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{lang === 'tr' ? 'Çevrimdışısın' : "You're offline"}</span>
          </div>
        ) : null}
        <div
          data-testid="desktop-session-box"
          className="rounded-2xl border border-cik-line bg-cik-surface p-3.5 shadow-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold tabular-nums text-cik-butter-text">
              <Flame className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {streakDays} {lang === 'tr' ? 'gün' : 'd'}
              </span>
            </span>
            <span className="rounded-lg bg-cik-cta/10 px-2 py-0.5 text-xs font-bold tabular-nums text-cik-cta">
              {xp.toLocaleString(locale)} XP
            </span>
          </div>
          <p
            data-testid="desktop-account-status"
            className="mt-2 truncate text-xs font-medium text-cik-text-2"
            title={accountEmail || displayAccountLabel || undefined}
          >
            {accountEmail || displayAccountLabel
              ? displayAccountLabel || accountEmail
              : lang === 'tr'
                ? 'Misafir oturum'
                : 'Guest session'}
          </p>
          {isGuest && onBindEmail ? (
            <button
              type="button"
              data-testid="desktop-bind-email-btn"
              onClick={onBindEmail}
              className="mt-2.5 flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-cik-cta px-3 text-xs font-semibold text-cik-on-cta transition-colors hover:bg-accent-hover"
            >
              <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="leading-none">{lang === 'tr' ? 'İlerlemeyi kaydet' : 'Save progress'}</span>
            </button>
          ) : null}
        </div>
      </div>
    </aside>
  );
}
