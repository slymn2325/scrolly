'use client';

import React, { useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { useI18n } from '@/i18n/I18nContext';
import {
  getCategoriesBySuperGroup,
  getCategoryLabel,
  SUPER_GROUPS,
  type CategoryFilter,
  type CategorySuperGroupId,
  type Language,
} from '@/i18n/translations';
import { normalizeEnabledLanguage, type EnabledLanguageCode } from '@/lib/languages';
import { vibrateTap } from '@/utils/haptics';

interface CategoryPickProps {
  lang: EnabledLanguageCode | Language;
  selected: CategoryFilter;
  onSelect: (category: CategoryFilter) => void;
}

export default function CategoryPick({ lang, selected, onSelect }: CategoryPickProps) {
  const [activeGroup, setActiveGroup] = useState<CategorySuperGroupId>('all');
  const { t: copy, lang: contextLang } = useI18n(lang);
  const uiLang: EnabledLanguageCode = normalizeEnabledLanguage(contextLang) ?? normalizeEnabledLanguage(lang) ?? 'en';

  const visibleCategories = useMemo(
    () => getCategoriesBySuperGroup(activeGroup),
    [activeGroup]
  );

  return (
    <div className="flex flex-col gap-3">
      <div
        className="flex flex-wrap gap-1.5"
        role="tablist"
        aria-label={copy.onboardingStep3Title}
      >
        {SUPER_GROUPS.map((group) => {
          const isGroupActive = group.id === activeGroup;
          const groupLabel = group.label[uiLang] ?? group.label.en;
          return (
            <button
              key={group.id}
              type="button"
              role="tab"
              aria-selected={isGroupActive}
              data-testid={`onboarding-supergroup-${group.id}`}
              onClick={() => {
                vibrateTap(6);
                setActiveGroup(group.id);
              }}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-pill px-3 py-1.5 text-xs font-bold transition-colors ${
                isGroupActive
                  ? 'bg-cik-cta text-cik-on-cta shadow-e1'
                  : 'bg-cik-surface-2 text-cik-text-2 hover:text-cik-text'
              }`}
            >
              <span aria-hidden="true">{group.emoji}</span>
              <span>{groupLabel}</span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-2" role="listbox" aria-label={copy.onboardingStep3Title}>
        {visibleCategories.map((category) => {
          const isSelected = category.id === selected;
          const label = getCategoryLabel(category.id, uiLang);
          return (
            <button
              key={category.id}
              type="button"
              role="option"
              aria-selected={isSelected}
              data-testid={`onboarding-category-${category.id}`}
              onClick={() => {
                vibrateTap(8);
                onSelect(category.id);
              }}
              className={`relative flex min-h-16 flex-col items-center justify-center gap-2 rounded-cik-lg px-2 py-2 text-center active:scale-[0.96] ${
                isSelected
                  ? 'bg-cik-berry text-cik-on-berry shadow-sticker'
                  : 'bg-cik-surface-2 text-cik-text shadow-e1'
              }`}
            >
              <img
                src={category.iconPath}
                alt=""
                width={40}
                height={40}
                className="h-10 w-10 object-contain"
              />
              <span className="cik-footnote line-clamp-2 w-full">{label}</span>
              {isSelected ? (
                <span className="absolute right-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-pill bg-cik-cta text-cik-on-cta">
                  <Check size={16} strokeWidth={2} aria-hidden="true" />
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
