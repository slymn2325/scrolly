'use client';

import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  getCachedUiStrings,
  getSyncUiStrings,
  getUiDirection,
  loadUiStrings,
  seedUiStrings,
  type UiStrings,
} from '@/i18n/lazyLoader';
import { normalizeEnabledLanguage, type EnabledLanguageCode } from '@/lib/languages';

export interface I18nContextValue {
  lang: EnabledLanguageCode;
  dir: 'ltr' | 'rtl';
  isRtl: boolean;
  t: UiStrings;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export interface I18nProviderProps {
  lang: EnabledLanguageCode;
  /** Live controlled strings (e.g. managed by HomeClient). */
  strings?: UiStrings;
  /** Server-seeded initial strings for SSR hydration without flash. */
  initialStrings?: UiStrings;
  children: React.ReactNode;
}

export function I18nProvider({
  lang,
  strings,
  initialStrings,
  children,
}: I18nProviderProps) {
  const resolvedLang = normalizeEnabledLanguage(lang) ?? 'en';

  // Synchronously seed the lazyLoader cache on first render if SSR/controlled strings exist
  const seededStrings = useMemo(() => {
    if (strings) {
      return seedUiStrings(resolvedLang, strings);
    }
    if (initialStrings && !getCachedUiStrings(resolvedLang)) {
      return seedUiStrings(resolvedLang, initialStrings);
    }
    return undefined;
  }, [resolvedLang, strings, initialStrings]);

  const [loadedStrings, setLoadedStrings] = useState<UiStrings>(
    () => seededStrings ?? getSyncUiStrings(resolvedLang)
  );

  useEffect(() => {
    if (strings) {
      setLoadedStrings(strings);
      return;
    }
    const cached = getCachedUiStrings(resolvedLang);
    if (cached) {
      setLoadedStrings(cached);
      return;
    }
    let cancelled = false;
    void loadUiStrings(resolvedLang).then((next) => {
      if (!cancelled) {
        setLoadedStrings(next);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [resolvedLang, strings]);

  const activeStrings = strings ?? loadedStrings;
  const dir = getUiDirection(resolvedLang);

  const value = useMemo<I18nContextValue>(
    () => ({
      lang: resolvedLang,
      dir,
      isRtl: dir === 'rtl',
      t: activeStrings,
    }),
    [resolvedLang, dir, activeStrings]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(fallbackLang?: string): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (ctx) {
    return ctx;
  }
  const resolved = normalizeEnabledLanguage(fallbackLang) ?? 'en';
  const dir = getUiDirection(resolved);
  return {
    lang: resolved,
    dir,
    isRtl: dir === 'rtl',
    t: getSyncUiStrings(resolved),
  };
}

export function useUiStrings(fallbackLang?: string): UiStrings {
  const ctx = useContext(I18nContext);
  if (ctx) {
    return ctx.t;
  }
  return getSyncUiStrings(fallbackLang ?? 'en');
}
