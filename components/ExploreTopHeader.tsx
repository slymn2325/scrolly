'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CalendarCheck, Check, ChevronDown, Globe } from 'lucide-react';
import CategoryIcon from '@/components/CategoryIcon';
import NotificationsBell from '@/components/NotificationsBell';
import TopicPromptChip from '@/components/onboarding/TopicPromptChip';
import { getSyncUiStrings, type UiStrings } from '@/i18n/lazyLoader';
import {
  getCategoriesBySuperGroup,
  getCategoryMeta,
  SUPER_GROUPS,
  type CategoryFilter,
  type CategorySuperGroupId,
  type Language,
} from '@/i18n/translations';
import {
  getLanguageMeta,
  normalizeEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import { getUiChromeCopy } from '@/lib/uiChromeCopy';

interface ExploreTopHeaderProps {
  lang: Language;
  uiLang: EnabledLanguageCode;
  uiStrings?: UiStrings;
  targetLang: EnabledLanguageCode;
  activeCategory: CategoryFilter;
  activeSuperGroup: CategorySuperGroupId;
  langModalOpen?: boolean;
  showTopicPromptChip?: boolean;
  onCategoryDrawerOpenChange?: (open: boolean) => void;
  onCategoryPickerOpened?: () => void;
  onSelectCategory: (cat: CategoryFilter) => void;
  onSelectSuperGroup: (group: CategorySuperGroupId) => void;
  onOpenLanguageModal: () => void;
  onOpenDailyTriple?: () => void;
  onButtonPop: () => void;
}

export default function ExploreTopHeader({
  lang,
  uiLang,
  uiStrings,
  targetLang,
  activeCategory,
  activeSuperGroup,
  langModalOpen = false,
  showTopicPromptChip = false,
  onCategoryDrawerOpenChange,
  onCategoryPickerOpened,
  onSelectCategory,
  onSelectSuperGroup,
  onOpenLanguageModal,
  onOpenDailyTriple,
  onButtonPop,
}: ExploreTopHeaderProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerGroup, setDrawerGroup] = useState<CategorySuperGroupId>(activeSuperGroup);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setDrawerGroup(activeSuperGroup);
  }, [activeSuperGroup]);

  useEffect(() => {
    onCategoryDrawerOpenChange?.(drawerOpen);
    return () => {
      if (drawerOpen) onCategoryDrawerOpenChange?.(false);
    };
  }, [drawerOpen, onCategoryDrawerOpenChange]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setDrawerOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && event.target instanceof Node && menuRef.current.contains(event.target)) {
        return;
      }
      setDrawerOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [drawerOpen]);

  const activeUiLang = normalizeEnabledLanguage(uiLang) ?? lang;
  const chrome = getUiChromeCopy(activeUiLang);
  const uiDir = getLanguageMeta(activeUiLang)?.dir ?? 'ltr';
  const activeCategoryMeta = getCategoryMeta(activeCategory);
  const activeGroupMeta = SUPER_GROUPS.find((g) => g.id === activeSuperGroup);
  const categoryLabel =
    activeCategory === 'all'
      ? activeSuperGroup !== 'all' && activeGroupMeta
        ? activeGroupMeta.label[activeUiLang] ?? activeGroupMeta.label[lang]
        : chrome.categoryAll
      : activeCategoryMeta.label[activeUiLang] ?? activeCategoryMeta.label[lang];

  return (
    <header
      data-testid="explore-top-header"
      dir={uiDir}
      className="relative z-40 hidden h-14 w-full shrink-0 items-center justify-between gap-4 border-b border-cik-line bg-cik-surface px-6 lg:flex"
    >
      {/* Left: Single Category Picker */}
      <div ref={menuRef} className="relative z-50 shrink-0">
        <button
          ref={triggerRef}
          type="button"
          data-testid="desktop-choose-category-btn"
          aria-haspopup="menu"
          aria-expanded={drawerOpen}
          onClick={() => {
            onButtonPop();
            setDrawerOpen((prev) => {
              const next = !prev;
              if (next) onCategoryPickerOpened?.();
              return next;
            });
          }}
          className="inline-flex h-9 items-center gap-2 rounded-xl border border-cik-line bg-cik-surface-2 px-3 text-xs font-semibold text-cik-text hover:border-cik-cta/50"
        >
          <CategoryIcon id={activeCategory} size={15} />
          <span className="max-w-[180px] truncate">{categoryLabel}</span>
          <ChevronDown
            size={14}
            strokeWidth={2.2}
            aria-hidden="true"
            className={`shrink-0 text-cik-text-2 transition-transform duration-150 ${
              drawerOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {drawerOpen ? (
          <div
            role="menu"
            aria-label={chrome.chooseTopic}
            data-testid="desktop-category-drawer"
            data-scroll-contain="true"
            onWheel={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
            className="scrollbar-thin overscroll-contain absolute left-0 top-full z-50 mt-2 max-h-[70vh] w-[340px] overflow-y-auto rounded-2xl border border-cik-line bg-cik-surface p-2.5 shadow-2xl"
          >
            <div
              role="tablist"
              aria-label={chrome.categoryGroups}
              className="mb-2 flex flex-wrap items-center gap-1 border-b border-cik-line pb-2"
            >
              {SUPER_GROUPS.map((group) => {
                const selected = drawerGroup === group.id;
                return (
                  <button
                    key={`desktop-drawer-group-${group.id}`}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => {
                      onButtonPop();
                      setDrawerGroup(group.id);
                    }}
                    className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      selected
                        ? 'border-cik-cta bg-cik-cta text-cik-on-cta'
                        : 'border-cik-line bg-cik-surface-2 text-cik-text-2 hover:text-cik-text'
                    }`}
                  >
                    <span aria-hidden="true">{group.emoji}</span>
                    <span>{group.label[activeUiLang] ?? group.label[lang]}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col gap-0.5">
              {getCategoriesBySuperGroup(drawerGroup).map((cat) => {
                const isActive = activeCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={isActive}
                    onClick={() => {
                      onButtonPop();
                      if (cat.id === 'all') {
                        onSelectSuperGroup('all');
                      } else {
                        const owner = SUPER_GROUPS.find(
                          (g) => g.id !== 'all' && g.categories.includes(cat.id)
                        );
                        if (owner) onSelectSuperGroup(owner.id);
                      }
                      onSelectCategory(cat.id);
                      setDrawerOpen(false);
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm font-medium transition-colors ${
                      isActive
                        ? 'bg-cik-cta/10 text-cik-cta'
                        : 'text-cik-text hover:bg-cik-surface-2'
                    }`}
                  >
                    <CategoryIcon id={cat.id} size={17} />
                    <span className="min-w-0 flex-1 truncate">
                      {cat.label[activeUiLang] ?? cat.label[lang]}
                    </span>
                    {isActive ? <Check size={15} strokeWidth={2.5} aria-hidden="true" /> : null}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        <div className="pointer-events-none absolute left-0 top-full mt-2">
          <TopicPromptChip
            testId="desktop-topic-prompt-chip"
            visible={Boolean(showTopicPromptChip && !drawerOpen && activeCategory !== 'vocabulary')}
            label={(uiStrings ?? getSyncUiStrings(activeUiLang)).onboardingPickTopicsChip}
            onOpenTopics={() => {
              onButtonPop();
              onCategoryPickerOpened?.();
              setDrawerOpen(true);
            }}
          />
        </div>
      </div>

      {/* Right: Daily Triple, Single-Line Code Badge Language Button, Notifications */}
      <div className="flex shrink-0 items-center gap-2">
        <Link
          href={activeUiLang === 'en' ? '/en?tab=quiz&mode=daily' : '/?tab=quiz&mode=daily'}
          prefetch
          data-testid="desktop-hud-daily-link"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            onButtonPop();
            e.stopPropagation();
            if (
              onOpenDailyTriple &&
              !e.metaKey &&
              !e.ctrlKey &&
              !e.shiftKey &&
              !e.altKey &&
              e.button === 0
            ) {
              e.preventDefault();
              onOpenDailyTriple();
            }
          }}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-cik-line bg-cik-butter px-3 text-xs font-bold text-cik-butter-text transition-opacity hover:opacity-90"
        >
          <CalendarCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{chrome.dailyTriple}</span>
        </Link>

        <button
          type="button"
          data-testid="lang-menu-btn"
          aria-expanded={langModalOpen}
          aria-label={chrome.langAndLearningAria}
          onClick={() => {
            onButtonPop();
            onOpenLanguageModal();
          }}
          className="relative z-10 inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-cik-line bg-cik-surface-2 px-3 text-xs font-bold text-cik-text transition-colors hover:border-cik-cta/50"
        >
          <Globe className="pointer-events-none h-3.5 w-3.5 shrink-0 text-cik-cta" aria-hidden="true" />
          <span className="pointer-events-none rounded-md bg-cik-surface px-1.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-cik-text ring-1 ring-cik-line">
            {activeUiLang.toUpperCase()}
          </span>
          <span aria-hidden="true" className="pointer-events-none text-cik-cta">
            →
          </span>
          <span className="pointer-events-none rounded-md bg-cik-surface px-1.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-cik-text ring-1 ring-cik-line">
            {targetLang.toUpperCase()}
          </span>
        </button>

        <NotificationsBell lang={lang} uiLang={activeUiLang} />
      </div>
    </header>
  );
}
