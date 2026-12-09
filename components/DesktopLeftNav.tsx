'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Flame, Mail, Moon, PanelLeftClose, PanelLeftOpen, Shield, Sparkles, Sun, WifiOff } from 'lucide-react';
import { getSyncUiStrings, type UiStrings } from '@/i18n/lazyLoader';
import { type Language } from '@/i18n/translations';
import {
  getLanguageMeta,
  normalizeEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import { getUiChromeCopy } from '@/lib/uiChromeCopy';
import { applyDocumentThemeSync } from '@/lib/theme';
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
  uiLang?: EnabledLanguageCode;
  uiStrings?: UiStrings;
  darkMode: boolean;
  showQuizDot: boolean;
  xp: number;
  streakDays: number;
  streakFreezes?: number;
  accountLabel?: string | null;
  accountEmail?: string | null;
  onSelectTab?: (tab: DockTabId) => void;
  onToggleDarkMode?: () => void;
  onBindEmail?: () => void;
  collapsible?: boolean;
  defaultCollapsed?: boolean;
}

const PRIMARY_TABS: Array<{
  id: DockTabId;
  labelKey: 'dockExplore' | 'dockQuiz' | 'dockLeaderboard' | 'dockDuel' | 'dockDiploma';
  icon: IconName;
  hrefTr: string;
  hrefEn: string;
}> = [
  { id: 'explore', labelKey: 'dockExplore', icon: 'explore', hrefTr: '/', hrefEn: '/en' },
  { id: 'quiz', labelKey: 'dockQuiz', icon: 'quiz', hrefTr: '/?tab=quiz', hrefEn: '/en?tab=quiz' },
  {
    id: 'leaderboard',
    labelKey: 'dockLeaderboard',
    icon: 'leaderboard',
    hrefTr: '/?tab=leaderboard',
    hrefEn: '/en?tab=leaderboard',
  },
  { id: 'duel', labelKey: 'dockDuel', icon: 'duel', hrefTr: '/?tab=duel', hrefEn: '/en?tab=duel' },
  { id: 'diploma', labelKey: 'dockDiploma', icon: 'profile', hrefTr: '/?tab=profile', hrefEn: '/en?tab=profile' },
];

export default function DesktopLeftNav({
  activeTab,
  activeRoute = 'home',
  lang,
  uiLang,
  uiStrings,
  darkMode,
  showQuizDot,
  xp,
  streakDays,
  streakFreezes = 0,
  accountLabel = null,
  accountEmail = null,
  onSelectTab,
  onToggleDarkMode,
  onBindEmail,
  collapsible = false,
  defaultCollapsed = false,
}: DesktopLeftNavProps) {
  const isOffline = useVerifiedOfflineStatus();
  const [domDark, setDomDark] = useState(darkMode);
  const [collapsed, setCollapsed] = useState<boolean>(Boolean(collapsible && defaultCollapsed));
  const isCollapsed = Boolean(collapsible && collapsed);
  const isGuest = !accountEmail;
  const effectiveDark = onToggleDarkMode ? darkMode : domDark;
  const activeUiLang = normalizeEnabledLanguage(uiLang) ?? lang;
  const uiDir = getLanguageMeta(activeUiLang)?.dir ?? 'ltr';
  const chrome = getUiChromeCopy(activeUiLang);
  const t = uiStrings ?? getSyncUiStrings(activeUiLang);
  const highlightedTab =
    activeRoute === 'home'
      ? activeTab === 'language'
        ? 'explore'
        : activeTab
      : activeRoute === 'daily'
        ? 'quiz'
        : null;
  const useEnglishHref = activeUiLang !== 'tr';
  const locale = activeUiLang;
  const displayAccountLabel = accountLabel
    ? localizeDisplayNickname(accountLabel, activeUiLang)
    : null;

  useEffect(() => {
    if (typeof document === 'undefined') return;
    setDomDark(document.documentElement.classList.contains('dark'));
  }, [darkMode]);

  useEffect(() => {
    setCollapsed(Boolean(collapsible && defaultCollapsed));
  }, [collapsible, defaultCollapsed]);

  const handleToggleTheme = () => {
    if (onToggleDarkMode) {
      onToggleDarkMode();
      setDomDark((prev) => !prev);
      return;
    }
    if (typeof document === 'undefined') return;
    const nextDark = !document.documentElement.classList.contains('dark');
    applyDocumentThemeSync(nextDark);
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
    `scrolly-tactile relative flex min-h-[44px] items-center ${
      isCollapsed ? 'justify-center px-0' : 'justify-start gap-3 px-3'
    } rounded-xl text-sm font-semibold transition-colors ${
      active
        ? 'border border-cik-cta/30 bg-cik-cta/10 text-cik-cta'
        : 'border border-transparent text-cik-text-2 hover:bg-cik-surface hover:text-cik-text'
    }`;

  const renderPrimaryItem = (item: (typeof PRIMARY_TABS)[number]) => {
    const active = highlightedTab === item.id;
    const label = t[item.labelKey];
    const content = (
      <>
        <span className="relative flex h-5 w-5 shrink-0 items-center justify-center">
          <Icon name={item.icon} size={20} tone={active ? 'active' : 'muted'} />
          {item.id === 'quiz' && showQuizDot ? (
            <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-cik-cta ring-2 ring-[var(--bg-subtle)]" />
          ) : null}
        </span>
        {!isCollapsed ? <span className="truncate">{label}</span> : null}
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
        href={useEnglishHref ? item.hrefEn : item.hrefTr}
        data-testid={`desktop-nav-${item.id}`}
        aria-current={active ? 'page' : undefined}
        title={label}
        className={navItemCls(active)}
      >
        {content}
      </Link>
    );
  };

  const studioActive = activeRoute === 'studio';

  const collapseLabel = isCollapsed
    ? activeUiLang === 'en'
      ? 'Expand navigation'
      : 'Menüyü genişlet'
    : activeUiLang === 'en'
      ? 'Collapse navigation'
      : 'Menüyü daralt';

  return (
    <aside
      data-testid="desktop-left-nav"
      data-collapsed={isCollapsed ? 'true' : 'false'}
      data-theme={effectiveDark ? 'dark' : 'light'}
      lang={locale}
      dir={uiDir}
      className={`no-scrollbar relative z-content hidden h-screen shrink-0 flex-col overflow-y-auto border-r border-cik-line bg-[var(--bg-subtle)] text-cik-text transition-[width] duration-200 lg:sticky lg:top-0 lg:flex lg:h-screen lg:self-start ${
        isCollapsed ? 'w-[68px] px-2 py-4' : 'w-64 px-3.5 py-5'
      }`}
    >
      {/* Top Brand + Compact Theme Switcher */}
      {isCollapsed ? (
        <div className="mb-4 flex flex-col items-center gap-2">
          <Link
            href={useEnglishHref ? '/en' : '/'}
            title="Scrolly"
            className="flex items-center justify-center rounded-xl p-1"
          >
            <BrandLogo size={32} id="desktop-nav-brand" />
          </Link>
          <button
            type="button"
            data-testid="sidebar-theme-toggle"
            onClick={handleToggleTheme}
            aria-label={effectiveDark ? chrome.switchToLight : chrome.switchToDark}
            title={effectiveDark ? chrome.lightModeLabel : chrome.darkModeLabel}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cik-line bg-cik-surface text-cik-text shadow-sm transition-colors hover:bg-cik-surface-2"
          >
            {effectiveDark ? (
              <Sun className="h-4 w-4 text-cik-butter-text" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4 text-cik-cta" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            data-testid="desktop-nav-collapse-toggle"
            onClick={() => setCollapsed(false)}
            aria-label={collapseLabel}
            title={collapseLabel}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-cik-line bg-cik-surface text-cik-text-2 transition-colors hover:bg-cik-surface-2 hover:text-cik-text"
          >
            <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <div className="mb-5 flex items-center justify-between gap-2 px-1.5">
          <Link href={useEnglishHref ? '/en' : '/'} className="flex min-w-0 items-center gap-2.5">
            <BrandLogo size={36} id="desktop-nav-brand" />
            <div className="min-w-0">
              <p className="font-display text-base font-extrabold tracking-tight text-cik-text">Scrolly</p>
              <p className="text-[11px] font-medium text-cik-text-2">{chrome.brandSub}</p>
            </div>
          </Link>
          <div className="flex shrink-0 items-center gap-1.5">
            {collapsible ? (
              <button
                type="button"
                data-testid="desktop-nav-collapse-toggle"
                onClick={() => setCollapsed(true)}
                aria-label={collapseLabel}
                title={collapseLabel}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cik-line bg-cik-surface text-cik-text-2 shadow-sm transition-colors hover:bg-cik-surface-2 hover:text-cik-text"
              >
                <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
            <button
              type="button"
              data-testid="sidebar-theme-toggle"
              onClick={handleToggleTheme}
              aria-label={effectiveDark ? chrome.switchToLight : chrome.switchToDark}
              title={effectiveDark ? chrome.lightModeLabel : chrome.darkModeLabel}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cik-line bg-cik-surface text-cik-text shadow-sm transition-colors hover:bg-cik-surface-2"
            >
              {effectiveDark ? (
                <Sun className="h-4 w-4 text-cik-butter-text" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4 text-cik-cta" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Ordered Navigation: Keşfet, Quiz, Sıralama, Scrolla, Profil, Hikâye Stüdyosu */}
      <nav className="flex flex-1 flex-col gap-1" aria-label={chrome.chooseTopic}>
        {PRIMARY_TABS.map((item) => renderPrimaryItem(item))}

        <Link
          href={useEnglishHref ? '/studio?lang=en' : '/studio'}
          data-testid="desktop-nav-create"
          aria-current={studioActive ? 'page' : undefined}
          title={chrome.creatorStudio}
          className={`mt-1 ${navItemCls(studioActive)} ${isCollapsed ? '' : 'justify-between'}`}
        >
          {isCollapsed ? (
            <Sparkles
              className="h-5 w-5 shrink-0 text-cik-cta"
              aria-hidden="true"
            />
          ) : (
            <>
              <span className="flex min-w-0 items-center gap-3">
                <Sparkles
                  className="h-5 w-5 shrink-0 text-cik-cta"
                  aria-hidden="true"
                />
                <span className="truncate">{chrome.creatorStudio}</span>
              </span>
              <span className="shrink-0 rounded-md bg-cik-cta/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-cik-cta">
                {chrome.newBadge}
              </span>
            </>
          )}
        </Link>
      </nav>

      {/* Bottom Compact Session Summary */}
      {isCollapsed ? (
        <div className="mt-auto flex flex-col items-center gap-2 border-t border-cik-line pt-3">
          {isOffline ? (
            <span
              data-testid="desktop-offline-badge"
              title={chrome.offlineLabel}
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-cik-mint-text/30 bg-cik-mint text-cik-mint-text"
            >
              <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            </span>
          ) : null}
          <div
            data-testid="desktop-session-box"
            title={`${streakDays} ${chrome.dayShort}${streakFreezes > 0 ? ` · ${streakFreezes} ${t.streakFreezesLabel}` : ''} · ${xp.toLocaleString(locale)} XP`}
            className="flex w-full flex-col items-center gap-1 rounded-xl border border-cik-line bg-cik-surface px-1 py-2 text-center shadow-sm"
          >
            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold tabular-nums text-cik-butter-text">
              <Flame className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{streakDays}</span>
            </span>
            {streakFreezes > 0 ? (
              <span
                data-testid="desktop-streak-freeze-pill"
                className="inline-flex items-center gap-0.5 rounded-full border border-cik-ice-border bg-cik-ice px-1 py-0.5 text-[10px] font-semibold tabular-nums text-cik-ice-text"
              >
                <Shield className="h-2.5 w-2.5 shrink-0 fill-current text-cik-ice-icon" aria-hidden="true" />
                <span>{streakFreezes}</span>
              </span>
            ) : null}
            <span className="rounded bg-cik-cta/10 px-1 py-0.5 text-[10px] font-extrabold tabular-nums text-cik-cta">
              {xp}
            </span>
          </div>
        </div>
      ) : (
        <div className="mt-auto space-y-2.5 border-t border-cik-line pt-4">
          {isOffline ? (
            <div
              data-testid="desktop-offline-badge"
              className="flex min-h-10 items-center gap-2 rounded-xl border border-cik-mint-text/30 bg-cik-mint px-3 text-xs font-semibold text-cik-mint-text"
            >
              <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{chrome.offlineLabel}</span>
            </div>
          ) : null}
          <div
            data-testid="desktop-session-box"
            className="rounded-2xl border border-cik-line bg-cik-surface p-3.5 shadow-sm"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold tabular-nums text-cik-butter-text">
                  <Flame className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {streakDays} {chrome.dayShort}
                  </span>
                </span>
                {streakFreezes > 0 ? (
                  <span
                    data-testid="desktop-streak-freeze-pill"
                    title={`${streakFreezes} ${t.streakFreezeTooltip}`}
                    className="inline-flex items-center gap-0.5 rounded-full border border-cik-ice-border bg-cik-ice px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-cik-ice-text"
                  >
                    <Shield className="h-3 w-3 shrink-0 fill-current text-cik-ice-icon" aria-hidden="true" />
                    <span>{streakFreezes}</span>
                  </span>
                ) : null}
              </div>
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
                : chrome.guestSession}
            </p>
            {isGuest && onBindEmail ? (
              <button
                type="button"
                data-testid="desktop-bind-email-btn"
                onClick={onBindEmail}
                className="mt-2.5 flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-cik-cta px-3 text-xs font-semibold text-cik-on-cta transition-colors hover:bg-accent-hover"
              >
                <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="leading-none">{chrome.saveProgress}</span>
              </button>
            ) : null}
          </div>

          <nav
            aria-label={activeUiLang === 'en' ? 'Legal & Info' : 'Yasal & Kurumsal'}
            data-testid="desktop-legal-links"
            className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-1 text-[11px] font-semibold text-cik-text-2"
          >
            <Link
              href={activeUiLang === 'en' ? '/about?lang=en' : '/hakkimizda'}
              className="hover:text-cik-cta hover:underline"
            >
              {activeUiLang === 'en' ? 'About' : 'Hakkımızda'}
            </Link>
            <Link
              href={activeUiLang === 'en' ? '/privacy?lang=en' : '/gizlilik-politikasi'}
              className="hover:text-cik-cta hover:underline"
            >
              {activeUiLang === 'en' ? 'Privacy' : 'Gizlilik'}
            </Link>
            <Link
              href={activeUiLang === 'en' ? '/terms?lang=en' : '/kullanim-kosullari'}
              className="hover:text-cik-cta hover:underline"
            >
              {activeUiLang === 'en' ? 'Terms' : 'Koşullar'}
            </Link>
            <Link
              href={activeUiLang === 'en' ? '/contact?lang=en' : '/iletisim'}
              className="hover:text-cik-cta hover:underline"
            >
              {activeUiLang === 'en' ? 'Contact' : 'İletişim'}
            </Link>
          </nav>
        </div>
      )}
    </aside>
  );
}
