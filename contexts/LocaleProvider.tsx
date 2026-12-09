'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  LANGUAGE_PREFS_CHANGED_EVENT,
  readStoredLanguagePreferences,
  writeStoredLanguagePreferences,
  type CefrLevelFilter,
  type LanguagePairSelection,
} from '@/components/LanguagePickerBar';
import {
  alignTargetLangForUi,
  buildHomeLanguageHref,
  resolveBaseLang,
  resolveClientLocaleSelection,
} from '@/contexts/localeCore';
import {
  getSyncUiStrings,
  getUiDirection,
  loadUiStrings,
  type UiStrings,
} from '@/i18n/lazyLoader';
import type { Language } from '@/i18n/translations';
import { isValidFactTranslation } from '@/lib/factTranslationClient';
import {
  getDefaultTargetLang,
  normalizeEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import {
  readUiLanguageCookie,
  writeLanguageCookie,
  writeUiLanguageCookie,
} from '@/lib/locale';
import type { FactCard, LocalizedContent } from '@/types/fact';
import { vibrateTap } from '@/utils/haptics';
import { playPop } from '@/utils/soundEngine';
import { loadUserMemory } from '@/utils/userMemory';

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export interface LocaleStateValue {
  lang: Language;
  uiLang: EnabledLanguageCode;
  nativeLang: EnabledLanguageCode;
  targetLang: EnabledLanguageCode;
  cefrLevel: CefrLevelFilter;
  uiStrings: UiStrings;
  factTranslations: Record<string, Partial<LocalizedContent>>;
  translatingFactKeys: Record<string, boolean>;
  translateRetryTick: number;
  hasHydratedLocale: boolean;
}

export interface LocaleActionsValue {
  changeLang: (nextLang: Language, options?: { activeVocabCardId?: string | null }) => void;
  changeUiLang: (nextUi: EnabledLanguageCode, options?: { activeVocabCardId?: string | null }) => void;
  changeLanguagePair: (next: LanguagePairSelection, options?: { activeVocabCardId?: string | null }) => void;
  hydrateRemoteLanguagePrefs: (remote: {
    uiLang?: EnabledLanguageCode | null;
    nativeLang?: EnabledLanguageCode | null;
    activeTargetLang?: EnabledLanguageCode | null;
  }) => boolean;
  ensureFactsTranslated: (candidates: Array<FactCard | null | undefined>) => void;
  hasUserTouchedLangPrefs: () => boolean;
}

const DEFAULT_LOCALE_STATE: LocaleStateValue = {
  lang: 'tr',
  uiLang: 'tr',
  nativeLang: 'tr',
  targetLang: 'en',
  cefrLevel: 'ALL',
  uiStrings: getSyncUiStrings('tr'),
  factTranslations: {},
  translatingFactKeys: {},
  translateRetryTick: 0,
  hasHydratedLocale: false,
};

const DEFAULT_LOCALE_ACTIONS: LocaleActionsValue = {
  changeLang: () => {},
  changeUiLang: () => {},
  changeLanguagePair: () => {},
  hydrateRemoteLanguagePrefs: () => false,
  ensureFactsTranslated: () => {},
  hasUserTouchedLangPrefs: () => false,
};

const LocaleStateContext = createContext<LocaleStateValue>(DEFAULT_LOCALE_STATE);
const LocaleActionsContext = createContext<LocaleActionsValue>(DEFAULT_LOCALE_ACTIONS);

export interface LocaleProviderProps {
  initialLang?: 'tr' | 'en';
  initialUiLang?: EnabledLanguageCode;
  initialUiStrings?: UiStrings;
  children: React.ReactNode;
}

function playFeedbackSound(): void {
  try {
    playPop(loadUserMemory().soundEnabled);
  } catch {
    // Ignore storage/audio errors
  }
}

export function LocaleProvider({
  initialLang = 'tr',
  initialUiLang,
  initialUiStrings,
  children,
}: LocaleProviderProps) {
  const resolvedInitialUiLang: EnabledLanguageCode =
    normalizeEnabledLanguage(initialUiLang) ?? initialLang;

  const [uiLang, setUiLang] = useState<EnabledLanguageCode>(resolvedInitialUiLang);
  const uiLangRef = useRef<EnabledLanguageCode>(resolvedInitialUiLang);
  uiLangRef.current = uiLang;

  const [uiStrings, setUiStrings] = useState<UiStrings>(
    () => initialUiStrings ?? getSyncUiStrings(resolvedInitialUiLang)
  );
  const [nativeLang, setNativeLang] = useState<EnabledLanguageCode>(resolvedInitialUiLang);
  const [targetLang, setTargetLang] = useState<EnabledLanguageCode>(() =>
    getDefaultTargetLang(resolvedInitialUiLang)
  );
  const targetLangRef = useRef<EnabledLanguageCode>(targetLang);
  targetLangRef.current = targetLang;

  const [cefrLevel, setCefrLevel] = useState<CefrLevelFilter>('ALL');
  const [factTranslations, setFactTranslations] = useState<
    Record<string, Partial<LocalizedContent>>
  >({});
  const factTranslationsRef = useRef(factTranslations);
  factTranslationsRef.current = factTranslations;

  const [translatingFactKeys, setTranslatingFactKeys] = useState<Record<string, boolean>>({});
  const [translateRetryTick, setTranslateRetryTick] = useState(0);
  const [hasHydratedLocale, setHasHydratedLocale] = useState(false);

  const inFlightTranslateRef = useRef<Set<string>>(new Set());
  const failedTranslateUntilRef = useRef<Map<string, number>>(new Map());
  const translateRetryCountRef = useRef<Map<string, number>>(new Map());
  const translateCooldownUntilRef = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);
  const userTouchedLangPrefsRef = useRef<boolean>(false);

  const lang: Language = resolveBaseLang(uiLang);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadUiStringsForLang = useCallback(async (nextUi: EnabledLanguageCode) => {
    setUiStrings(getSyncUiStrings(nextUi));
    try {
      const res = await fetch(`/api/i18n/${encodeURIComponent(nextUi)}`, {
        cache: 'force-cache',
      });
      if (res.ok) {
        const json = (await res.json()) as {
          ok?: boolean;
          strings?: Partial<Record<string, string>>;
        };
        if (json.ok && json.strings) {
          const merged = await loadUiStrings(nextUi, json.strings);
          if (uiLangRef.current === nextUi && isMountedRef.current) {
            setUiStrings(merged);
          }
          return;
        }
      }
    } catch {
      // Fallback to local bundle dictionary
    }
    const localStrings = await loadUiStrings(nextUi).catch(() => getSyncUiStrings(nextUi));
    if (uiLangRef.current === nextUi && isMountedRef.current) {
      setUiStrings(localStrings);
    }
  }, []);

  const syncHomeLanguageUrl = useCallback(
    (nextUi: EnabledLanguageCode, activeVocabCardId?: string | null) => {
      if (typeof window === 'undefined') return;
      const nextHref = buildHomeLanguageHref(window.location.href, nextUi, {
        activeVocabCardId,
      });
      if (!nextHref) return;
      const currentHref = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (nextHref !== currentHref) {
        window.history.replaceState(window.history.state, '', nextHref);
      }
    },
    []
  );

  // Hydrate locale preferences synchronously before first paint on the client
  useIsomorphicLayoutEffect(() => {
    const loaded = loadUserMemory();
    const urlQueryLang =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('lang')
        : null;
    const storedPrefs = readStoredLanguagePreferences(resolvedInitialUiLang);
    const cookieUiLang = readUiLanguageCookie();

    const resolved = resolveClientLocaleSelection({
      initialLang,
      urlQueryLang,
      cookieUiLang,
      storedPrefs,
      memoryLang: loaded.lang,
    });

    uiLangRef.current = resolved.uiLang;
    targetLangRef.current = resolved.targetLang;
    setUiLang(resolved.uiLang);
    setUiStrings(getSyncUiStrings(resolved.uiLang));
    setNativeLang(resolved.nativeLang);
    setTargetLang(resolved.targetLang);
    setCefrLevel(resolved.cefrLevel);
    setHasHydratedLocale(true);

    if (typeof document !== 'undefined') {
      document.documentElement.lang = resolved.uiLang;
      document.documentElement.dir = getUiDirection(resolved.uiLang);
    }
  }, [initialLang, resolvedInitialUiLang]);

  // Fetch non-TR/EN UI string bundles after hydration
  useEffect(() => {
    if (!hasHydratedLocale) return;
    if (uiLang !== 'tr' && uiLang !== 'en') {
      void loadUiStringsForLang(uiLang);
    }
  }, [hasHydratedLocale, uiLang, loadUiStringsForLang]);

  // Listen to external LANGUAGE_PREFS_CHANGED_EVENT broadcasts
  useEffect(() => {
    const onExternalLangPrefs = (event: Event) => {
      const detail = (event as CustomEvent<LanguagePairSelection>).detail;
      if (!detail) return;
      userTouchedLangPrefsRef.current = true;
      const nextTarget = alignTargetLangForUi(detail.uiLang, detail.targetLang);
      uiLangRef.current = detail.uiLang;
      targetLangRef.current = nextTarget;
      setUiLang(detail.uiLang);
      setUiStrings(getSyncUiStrings(detail.uiLang));
      setNativeLang(detail.uiLang);
      setTargetLang(nextTarget);
      setCefrLevel(detail.cefrLevel);
      writeLanguageCookie(resolveBaseLang(detail.uiLang));

      if (typeof document !== 'undefined') {
        document.documentElement.lang = detail.uiLang;
        document.documentElement.dir = getUiDirection(detail.uiLang);
      }
      syncHomeLanguageUrl(detail.uiLang);
      void loadUiStringsForLang(detail.uiLang);
    };
    window.addEventListener(LANGUAGE_PREFS_CHANGED_EVENT, onExternalLangPrefs as EventListener);
    return () => {
      window.removeEventListener(
        LANGUAGE_PREFS_CHANGED_EVENT,
        onExternalLangPrefs as EventListener
      );
    };
  }, [loadUiStringsForLang, syncHomeLanguageUrl]);

  const changeLang = useCallback(
    (nextLang: Language, options?: { activeVocabCardId?: string | null }) => {
      userTouchedLangPrefsRef.current = true;
      vibrateTap(12);
      playFeedbackSound();
      uiLangRef.current = nextLang;
      writeLanguageCookie(nextLang);
      writeUiLanguageCookie(nextLang);
      setUiLang(nextLang);
      setUiStrings(getSyncUiStrings(nextLang));
      void loadUiStringsForLang(nextLang);
      if (typeof document !== 'undefined') {
        document.documentElement.lang = nextLang === 'en' ? 'en' : 'tr';
        document.documentElement.dir = 'ltr';
      }
      setNativeLang(nextLang);
      if (targetLangRef.current === nextLang) {
        const nextTarget = getDefaultTargetLang(nextLang);
        targetLangRef.current = nextTarget;
        setTargetLang(nextTarget);
      }
      syncHomeLanguageUrl(nextLang, options?.activeVocabCardId);
    },
    [loadUiStringsForLang, syncHomeLanguageUrl]
  );

  const changeUiLang = useCallback(
    (nextUi: EnabledLanguageCode, options?: { activeVocabCardId?: string | null }) => {
      if (nextUi === 'tr' || nextUi === 'en') {
        changeLang(nextUi, options);
        return;
      }
      userTouchedLangPrefsRef.current = true;
      vibrateTap(10);
      playFeedbackSound();
      uiLangRef.current = nextUi;
      writeUiLanguageCookie(nextUi);
      writeLanguageCookie(resolveBaseLang(nextUi));
      setUiLang(nextUi);
      setUiStrings(getSyncUiStrings(nextUi));
      if (typeof document !== 'undefined') {
        document.documentElement.lang = nextUi;
        document.documentElement.dir = getUiDirection(nextUi);
      }
      setNativeLang(nextUi);
      if (targetLangRef.current === nextUi) {
        const nextTarget = getDefaultTargetLang(nextUi);
        targetLangRef.current = nextTarget;
        setTargetLang(nextTarget);
      }
      void loadUiStringsForLang(nextUi);
      syncHomeLanguageUrl(nextUi, options?.activeVocabCardId);
    },
    [changeLang, loadUiStringsForLang, syncHomeLanguageUrl]
  );

  const changeLanguagePair = useCallback(
    (next: LanguagePairSelection, options?: { activeVocabCardId?: string | null }) => {
      userTouchedLangPrefsRef.current = true;
      const nextTarget = alignTargetLangForUi(next.uiLang, next.targetLang);
      targetLangRef.current = nextTarget;
      setNativeLang(next.uiLang);
      setTargetLang(nextTarget);
      setCefrLevel(next.cefrLevel);
      if (next.uiLang !== uiLangRef.current) {
        changeUiLang(next.uiLang, options);
      }
    },
    [changeUiLang]
  );

  const hydrateRemoteLanguagePrefs = useCallback(
    (remote: {
      uiLang?: EnabledLanguageCode | null;
      nativeLang?: EnabledLanguageCode | null;
      activeTargetLang?: EnabledLanguageCode | null;
    }): boolean => {
      if (userTouchedLangPrefsRef.current) return false;
      const nextRemoteUi = normalizeEnabledLanguage(remote.uiLang);
      const nextRemoteNative = normalizeEnabledLanguage(remote.nativeLang);
      const nextRemoteTarget = normalizeEnabledLanguage(remote.activeTargetLang);
      if (!nextRemoteUi && !nextRemoteNative && !nextRemoteTarget) return false;

      const currentPrefs = readStoredLanguagePreferences(uiLangRef.current);
      const mergedPrefs: LanguagePairSelection = {
        uiLang: nextRemoteUi ?? currentPrefs.uiLang,
        nativeLang: nextRemoteNative ?? nextRemoteUi ?? currentPrefs.nativeLang,
        targetLang: nextRemoteTarget ?? currentPrefs.targetLang,
        cefrLevel: currentPrefs.cefrLevel,
      };
      writeStoredLanguagePreferences(mergedPrefs, { syncProfile: false });
      uiLangRef.current = mergedPrefs.uiLang;
      targetLangRef.current = mergedPrefs.targetLang;
      setUiLang(mergedPrefs.uiLang);
      setUiStrings(getSyncUiStrings(mergedPrefs.uiLang));
      setNativeLang(mergedPrefs.nativeLang);
      setTargetLang(mergedPrefs.targetLang);
      if (typeof document !== 'undefined') {
        document.documentElement.lang = mergedPrefs.uiLang;
        document.documentElement.dir = getUiDirection(mergedPrefs.uiLang);
      }
      return true;
    },
    []
  );

  const ensureFactsTranslated = useCallback(
    (rawCandidates: Array<FactCard | null | undefined>) => {
      const requestLang = uiLangRef.current;
      if (requestLang === 'tr' || requestLang === 'en') return;

      const now = Date.now();
      if (now < translateCooldownUntilRef.current) return;

      const candidates: FactCard[] = [];
      for (const fact of rawCandidates) {
        if (!fact) continue;
        if (!candidates.some((item) => item.id === fact.id)) {
          candidates.push(fact);
        }
      }

      const missing = candidates
        .filter((fact) => {
          const key = `${fact.id}::${requestLang}`;
          if (isValidFactTranslation(fact.translations?.[requestLang])) return false;
          if (isValidFactTranslation(factTranslationsRef.current[key])) return false;
          if (inFlightTranslateRef.current.has(key)) return false;
          const retryAt = failedTranslateUntilRef.current.get(key) ?? 0;
          if (now < retryAt) return false;
          return true;
        })
        .slice(0, 3);

      if (missing.length === 0) return;

      const queuedKeys = missing.map((fact) => `${fact.id}::${requestLang}`);
      for (const key of queuedKeys) {
        inFlightTranslateRef.current.add(key);
      }
      setTranslatingFactKeys((prev) => {
        const next = { ...prev };
        for (const key of queuedKeys) {
          next[key] = true;
        }
        return next;
      });

      const translateSingle = async (targetFact: FactCard, cacheKey: string) => {
        try {
          const slug =
            targetFact.slug || targetFact.en.slug || targetFact.tr.slug || targetFact.id;
          const res = await fetch('/api/facts/translate', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ slug, targetLang: requestLang }),
          });
          if (res.status === 429 || res.status === 503) {
            const retryAfterHeader = Number(res.headers.get('Retry-After') || '30');
            const backoffMs =
              Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
                ? Math.min(60_000, Math.max(10_000, retryAfterHeader * 1000))
                : 30_000;
            translateCooldownUntilRef.current = Date.now() + backoffMs;
            return;
          }
          if (!res.ok) {
            const attempts = translateRetryCountRef.current.get(cacheKey) ?? 0;
            if (attempts < 1) {
              translateRetryCountRef.current.set(cacheKey, attempts + 1);
              failedTranslateUntilRef.current.set(cacheKey, Date.now() + 950);
              setTimeout(() => {
                if (isMountedRef.current) setTranslateRetryTick((t) => t + 1);
              }, 1000);
            } else {
              failedTranslateUntilRef.current.set(cacheKey, Date.now() + 15_000);
            }
            return;
          }
          const json = (await res.json()) as {
            ok?: boolean;
            translation?: Partial<LocalizedContent>;
          };
          if (json.ok && isValidFactTranslation(json.translation)) {
            failedTranslateUntilRef.current.delete(cacheKey);
            translateRetryCountRef.current.delete(cacheKey);
            if (isMountedRef.current) {
              setFactTranslations((prev) => ({
                ...prev,
                [cacheKey]: json.translation!,
              }));
            }
          } else {
            const attempts = translateRetryCountRef.current.get(cacheKey) ?? 0;
            if (attempts < 1) {
              translateRetryCountRef.current.set(cacheKey, attempts + 1);
              failedTranslateUntilRef.current.set(cacheKey, Date.now() + 950);
              setTimeout(() => {
                if (isMountedRef.current) setTranslateRetryTick((t) => t + 1);
              }, 1000);
            } else {
              failedTranslateUntilRef.current.set(cacheKey, Date.now() + 15_000);
            }
          }
        } catch {
          const attempts = translateRetryCountRef.current.get(cacheKey) ?? 0;
          if (attempts < 1) {
            translateRetryCountRef.current.set(cacheKey, attempts + 1);
            failedTranslateUntilRef.current.set(cacheKey, Date.now() + 950);
            setTimeout(() => {
              if (isMountedRef.current) setTranslateRetryTick((t) => t + 1);
            }, 1000);
          } else {
            failedTranslateUntilRef.current.set(cacheKey, Date.now() + 15_000);
          }
        } finally {
          inFlightTranslateRef.current.delete(cacheKey);
          if (isMountedRef.current) {
            setTranslatingFactKeys((prev) => {
              if (!prev[cacheKey]) return prev;
              const next = { ...prev };
              delete next[cacheKey];
              return next;
            });
          }
        }
      };

      missing.forEach((targetFact, idx) => {
        const cacheKey = `${targetFact.id}::${requestLang}`;
        if (idx === 0) {
          void translateSingle(targetFact, cacheKey);
        } else {
          setTimeout(() => {
            if (!isMountedRef.current || uiLangRef.current !== requestLang) {
              inFlightTranslateRef.current.delete(cacheKey);
              if (isMountedRef.current) {
                setTranslatingFactKeys((prev) => {
                  if (!prev[cacheKey]) return prev;
                  const next = { ...prev };
                  delete next[cacheKey];
                  return next;
                });
              }
              return;
            }
            void translateSingle(targetFact, cacheKey);
          }, idx * 150);
        }
      });
    },
    []
  );

  const hasUserTouchedLangPrefs = useCallback(() => userTouchedLangPrefsRef.current, []);

  const stateValue = useMemo<LocaleStateValue>(
    () => ({
      lang,
      uiLang,
      nativeLang,
      targetLang,
      cefrLevel,
      uiStrings,
      factTranslations,
      translatingFactKeys,
      translateRetryTick,
      hasHydratedLocale,
    }),
    [
      lang,
      uiLang,
      nativeLang,
      targetLang,
      cefrLevel,
      uiStrings,
      factTranslations,
      translatingFactKeys,
      translateRetryTick,
      hasHydratedLocale,
    ]
  );

  const actionsValue = useMemo<LocaleActionsValue>(
    () => ({
      changeLang,
      changeUiLang,
      changeLanguagePair,
      hydrateRemoteLanguagePrefs,
      ensureFactsTranslated,
      hasUserTouchedLangPrefs,
    }),
    [
      changeLang,
      changeUiLang,
      changeLanguagePair,
      hydrateRemoteLanguagePrefs,
      ensureFactsTranslated,
      hasUserTouchedLangPrefs,
    ]
  );

  return (
    <LocaleActionsContext.Provider value={actionsValue}>
      <LocaleStateContext.Provider value={stateValue}>
        {children}
      </LocaleStateContext.Provider>
    </LocaleActionsContext.Provider>
  );
}

export function useLocaleState(): LocaleStateValue {
  return useContext(LocaleStateContext);
}

export function useLocaleActions(): LocaleActionsValue {
  return useContext(LocaleActionsContext);
}
