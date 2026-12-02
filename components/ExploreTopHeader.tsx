'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CalendarCheck, Check, ChevronDown, ChevronLeft, ChevronRight, Globe } from 'lucide-react';
import CategoryIcon from '@/components/CategoryIcon';
import { getFlagEmojiForLang } from '@/components/LanguagePickerBar';
import NotificationsBell from '@/components/NotificationsBell';
import type { VocabLevelFilter } from '@/components/TikTokFeed';
import {
  getCategoriesBySuperGroup,
  getCategoryMeta,
  SUPER_GROUPS,
  type CategoryFilter,
  type CategorySuperGroupId,
  type Language,
} from '@/i18n/translations';
import { getLanguageMeta, type EnabledLanguageCode } from '@/lib/languages';

const VOCAB_LEVEL_OPTIONS: ReadonlyArray<{ id: VocabLevelFilter; labelTr: string; labelEn: string }> = [
  { id: 'all', labelTr: 'Tümü', labelEn: 'All' },
  { id: 'A1', labelTr: 'A1', labelEn: 'A1' },
  { id: 'A2', labelTr: 'A2', labelEn: 'A2' },
  { id: 'B1', labelTr: 'B1', labelEn: 'B1' },
  { id: 'B2', labelTr: 'B2', labelEn: 'B2' },
  { id: 'C1', labelTr: 'C1', labelEn: 'C1' },
  { id: 'C2', labelTr: 'C2', labelEn: 'C2' },
];

interface ExploreTopHeaderProps {
  lang: Language;
  uiLang: EnabledLanguageCode;
  nativeLang: EnabledLanguageCode;
  targetLang: EnabledLanguageCode;
  activeCategory: CategoryFilter;
  activeSuperGroup: CategorySuperGroupId;
  vocabLevelFilter: VocabLevelFilter;
  langModalOpen?: boolean;
  onSelectCategory: (cat: CategoryFilter) => void;
  onSelectSuperGroup: (group: CategorySuperGroupId) => void;
  onSelectVocabLevel: (lvl: VocabLevelFilter) => void;
  onOpenLanguageModal: () => void;
  onOpenDailyTriple?: () => void;
  onButtonPop: () => void;
}

export default function ExploreTopHeader({
  lang,
  uiLang,
  nativeLang,
  targetLang,
  activeCategory,
  activeSuperGroup,
  vocabLevelFilter,
  langModalOpen = false,
  onSelectCategory,
  onSelectSuperGroup,
  onSelectVocabLevel,
  onOpenLanguageModal,
  onOpenDailyTriple,
  onButtonPop,
}: ExploreTopHeaderProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerGroup, setDrawerGroup] = useState<CategorySuperGroupId>(activeSuperGroup);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const navScrollRef = useRef<HTMLElement>(null);
  const [chipOverflow, setChipOverflow] = useState<{ left: boolean; right: boolean }>({
    left: false,
    right: false,
  });

  const syncChipOverflow = useCallback(() => {
    const el = navScrollRef.current;
    if (!el) {
      setChipOverflow({ left: false, right: false });
      return;
    }
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const left = el.scrollLeft > 4;
    const right = maxScroll > 4 && el.scrollLeft < maxScroll - 4;
    setChipOverflow((prev) =>
      prev.left === left && prev.right === right ? prev : { left, right }
    );
  }, []);

  useEffect(() => {
    syncChipOverflow();
    const el = navScrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncChipOverflow);
    ro.observe(el);
    return () => ro.disconnect();
  }, [syncChipOverflow, activeCategory, uiLang, activeSuperGroup, vocabLevelFilter]);

  const scrollChipStrip = (direction: -1 | 1) => {
    const el = navScrollRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * 180, behavior: 'smooth' });
  };

  useEffect(() => {
    setDrawerGroup(activeSuperGroup);
  }, [activeSuperGroup]);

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

  const uiDir = getLanguageMeta(uiLang)?.dir ?? 'ltr';
  const activeCategoryMeta = getCategoryMeta(activeCategory);
  const activeGroupMeta = SUPER_GROUPS.find((g) => g.id === activeSuperGroup);
  const categoryLabel =
    activeCategory === 'all'
      ? activeSuperGroup !== 'all' && activeGroupMeta
        ? activeGroupMeta.label[uiLang] ?? activeGroupMeta.label[lang]
        : uiLang === 'tr'
          ? 'Kategori: Tümü'
          : 'Category: All'
      : activeCategoryMeta.label[uiLang] ?? activeCategoryMeta.label[lang];

  return (
    <header
      data-testid="explore-top-header"
      className="relative z-40 hidden h-14 w-full shrink-0 items-center justify-between gap-3 border-b border-cik-line bg-cik-surface/95 px-6 backdrop-blur-md lg:flex"
    >
      {/* Left: Category Dropdown + Super-Group / Vocab Level Pills */}
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <div ref={menuRef} className="relative z-50 shrink-0">
          <button
            ref={triggerRef}
            type="button"
            data-testid="desktop-choose-category-btn"
            aria-haspopup="menu"
            aria-expanded={drawerOpen}
            onClick={() => {
              onButtonPop();
              setDrawerOpen((prev) => !prev);
            }}
            className="inline-flex h-9 items-center gap-2 rounded-xl border border-cik-line bg-cik-surface-2 px-3 text-xs font-semibold text-cik-text transition-colors hover:border-cik-cta/50"
          >
            <CategoryIcon id={activeCategory} size={15} />
            <span className="max-w-[160px] truncate">{categoryLabel}</span>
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
              aria-label={uiLang === 'tr' ? 'Konu Seç' : 'Choose Topic'}
              data-testid="desktop-category-drawer"
              className="scrollbar-thin absolute left-0 top-full z-50 mt-2 max-h-[70vh] w-[340px] overflow-y-auto rounded-2xl border border-cik-line bg-cik-surface p-2.5 shadow-2xl"
            >
              <div
                role="tablist"
                aria-label={uiLang === 'tr' ? 'Kategori grupları' : 'Category groups'}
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
                      <span>{group.label[uiLang] ?? group.label[lang]}</span>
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
                        {cat.label[uiLang] ?? cat.label[lang]}
                      </span>
                      {isActive ? <Check size={15} strokeWidth={2.5} aria-hidden="true" /> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>

        <div className="h-5 w-px shrink-0 bg-cik-line" aria-hidden="true" />

        <div className="flex min-w-0 flex-1 items-center gap-1">
          {chipOverflow.left ? (
            <button
              type="button"
              data-testid="header-chips-scroll-left"
              aria-label={uiLang === 'tr' ? 'Sola kaydır' : 'Scroll left'}
              onClick={() => scrollChipStrip(-1)}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-cik-line bg-cik-surface text-cik-text-2 transition-colors hover:bg-cik-surface-2 hover:text-cik-text"
            >
              <ChevronLeft size={14} strokeWidth={2.2} aria-hidden="true" />
            </button>
          ) : null}

          {activeCategory === 'vocabulary' ? (
            <nav
              ref={navScrollRef}
              onScroll={syncChipOverflow}
              aria-label={uiLang === 'tr' ? 'Kelime seviye filtresi' : 'Vocabulary level filter'}
              className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto scroll-smooth"
            >
              {VOCAB_LEVEL_OPTIONS.map((opt) => {
                const active = vocabLevelFilter.toLowerCase() === opt.id.toLowerCase();
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    data-testid={`desktop-vocab-level-${opt.id}`}
                    onClick={() => {
                      onButtonPop();
                      onSelectVocabLevel(opt.id);
                    }}
                    className={`h-8 shrink-0 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                      active
                        ? 'border-cik-cta bg-cik-cta text-cik-on-cta shadow-sm'
                        : 'border-cik-line bg-cik-surface text-cik-text-2 hover:bg-cik-surface-2 hover:text-cik-text'
                    }`}
                  >
                    {uiLang === 'tr' ? opt.labelTr : opt.labelEn}
                  </button>
                );
              })}
            </nav>
          ) : (
            <nav
              ref={navScrollRef}
              onScroll={syncChipOverflow}
              dir={uiDir}
              aria-label={uiLang === 'tr' ? 'Kategori grupları' : 'Category super groups'}
              className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto scroll-smooth"
            >
              {SUPER_GROUPS.map((group) => {
                const selected = activeSuperGroup === group.id;
                return (
                  <button
                    key={group.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      onButtonPop();
                      onSelectSuperGroup(group.id);
                      if (activeCategory !== 'all') {
                        onSelectCategory('all');
                      }
                    }}
                    className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 text-xs font-semibold transition-colors ${
                      selected
                        ? 'border-cik-cta bg-cik-cta text-cik-on-cta shadow-sm'
                        : 'border-cik-line bg-cik-surface text-cik-text-2 hover:bg-cik-surface-2 hover:text-cik-text'
                    }`}
                  >
                    <span aria-hidden="true">{group.emoji}</span>
                    <span>{group.label[uiLang] ?? group.label[lang]}</span>
                  </button>
                );
              })}
            </nav>
          )}

          {chipOverflow.right ? (
            <button
              type="button"
              data-testid="header-chips-scroll-right"
              aria-label={uiLang === 'tr' ? 'Sağa kaydır' : 'Scroll right'}
              onClick={() => scrollChipStrip(1)}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-cik-line bg-cik-surface text-cik-text-2 transition-colors hover:bg-cik-surface-2 hover:text-cik-text"
            >
              <ChevronRight size={14} strokeWidth={2.2} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {/* Right: Daily Triple, Language Pair Modal Trigger, Notifications */}
      <div className="flex shrink-0 items-center gap-2">
        <Link
          href={uiLang === 'en' ? '/en?tab=quiz&mode=daily' : '/?tab=quiz&mode=daily'}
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
          <span>{uiLang === 'tr' ? "Günün 3'lü Tahmini" : 'Daily Triple'}</span>
        </Link>

        <button
          type="button"
          data-testid="lang-menu-btn"
          aria-expanded={langModalOpen}
          aria-label={uiLang === 'tr' ? 'Dil ve Öğrenme' : 'Language & Learning'}
          onClick={() => {
            onButtonPop();
            onOpenLanguageModal();
          }}
          className="relative z-10 inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-cik-line bg-cik-surface-2 px-3 text-xs font-bold text-cik-text transition-colors hover:border-cik-cta/50"
        >
          <Globe className="pointer-events-none h-3.5 w-3.5 shrink-0 text-cik-cta" aria-hidden="true" />
          <span aria-hidden="true" className="pointer-events-none">
            {getFlagEmojiForLang(nativeLang)}
          </span>
          <span className="pointer-events-none uppercase">{nativeLang}</span>
          <span aria-hidden="true" className="pointer-events-none text-cik-cta">
            →
          </span>
          <span aria-hidden="true" className="pointer-events-none">
            {getFlagEmojiForLang(targetLang)}
          </span>
          <span className="pointer-events-none uppercase">{targetLang}</span>
        </button>

        <NotificationsBell lang={lang} />
      </div>
    </header>
  );
}
