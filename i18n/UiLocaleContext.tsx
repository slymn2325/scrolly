'use client';

import React, { createContext, useContext, useMemo } from 'react';
import { getSyncUiStrings, getUiDirection, type UiStrings } from '@/i18n/lazyLoader';
import type { EnabledLanguageCode } from '@/lib/languages';

export interface UiLocaleContextValue {
  uiLang: EnabledLanguageCode;
  uiStrings: UiStrings;
  dir: 'ltr' | 'rtl';
}

const DEFAULT_UI_LOCALE: UiLocaleContextValue = {
  uiLang: 'en',
  uiStrings: getSyncUiStrings('en'),
  dir: 'ltr',
};

const UiLocaleContext = createContext<UiLocaleContextValue>(DEFAULT_UI_LOCALE);

export interface UiLocaleProviderProps {
  uiLang: EnabledLanguageCode;
  uiStrings: UiStrings;
  dir?: 'ltr' | 'rtl';
  children: React.ReactNode;
}

export function UiLocaleProvider({
  uiLang,
  uiStrings,
  dir,
  children,
}: UiLocaleProviderProps) {
  const resolvedDir = dir ?? getUiDirection(uiLang);
  const value = useMemo<UiLocaleContextValue>(
    () => ({ uiLang, uiStrings, dir: resolvedDir }),
    [uiLang, uiStrings, resolvedDir]
  );

  return <UiLocaleContext.Provider value={value}>{children}</UiLocaleContext.Provider>;
}

export function useUiLocale(): UiLocaleContextValue {
  return useContext(UiLocaleContext);
}
