'use client';

import React, { createContext, useContext } from 'react';
import type { CategoryFilter, CategorySuperGroupId } from '@/i18n/translations';
import type { FactCard } from '@/types/fact';
import type { VocabularyCard } from '@/types/vocabulary';

export type VocabLevelFilter = 'all' | 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';

export interface HomeNavigationActionsValue {
  selectCategory: (cat: CategoryFilter) => void;
  changeSuperGroup: (group: CategorySuperGroupId) => void;
  changeVocabLevel: (level: VocabLevelFilter) => void;
  openLanguageModal: () => void;
  openDetail: (fact: FactCard, resolvedGifUrl?: string | null) => void;
  openDuelFromCard: (fact: FactCard) => void;
  openStoryShare: (fact: FactCard) => void;
  openShareVocab: (card: VocabularyCard) => void;
  openQuizHub: () => void;
  openDailyTriple: () => void;
  retryVocab: () => void;
  selectRelatedFact: (fact: FactCard) => void;
}

const DEFAULT_NAV_ACTIONS: HomeNavigationActionsValue = {
  selectCategory: () => {},
  changeSuperGroup: () => {},
  changeVocabLevel: () => {},
  openLanguageModal: () => {},
  openDetail: () => {},
  openDuelFromCard: () => {},
  openStoryShare: () => {},
  openShareVocab: () => {},
  openQuizHub: () => {},
  openDailyTriple: () => {},
  retryVocab: () => {},
  selectRelatedFact: () => {},
};

const HomeNavigationActionsContext =
  createContext<HomeNavigationActionsValue>(DEFAULT_NAV_ACTIONS);

export function HomeNavigationProvider({
  value,
  children,
}: {
  value: HomeNavigationActionsValue;
  children: React.ReactNode;
}) {
  return (
    <HomeNavigationActionsContext.Provider value={value}>
      {children}
    </HomeNavigationActionsContext.Provider>
  );
}

export function useHomeNavigationActions(): HomeNavigationActionsValue {
  return useContext(HomeNavigationActionsContext);
}
