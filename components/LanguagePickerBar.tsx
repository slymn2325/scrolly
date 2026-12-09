'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Globe, GraduationCap, Sparkles } from 'lucide-react';
import { loadUiStrings } from '@/i18n/lazyLoader';
import { CLIENT_FETCH_TIMEOUTS, clientFetch } from '@/lib/clientFetch';
import {
  ENABLED_LANGUAGES,
  getDefaultTargetLang,
  getLanguageMeta,
  getLanguageNativeLabel,
  getSmartExamTagsForLang,
  normalizeEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import { readUiLanguageCookie, writeUiLanguageCookie } from '@/lib/locale';
import { getOrCreateDeviceId } from '@/lib/telemetry';
import { getUiChromeCopy, SHORT_EXAM_BADGE } from '@/lib/uiChromeCopy';

export type CefrLevelFilter = 'ALL' | 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';

export interface LanguagePairSelection {
  uiLang: EnabledLanguageCode;
  nativeLang: EnabledLanguageCode;
  targetLang: EnabledLanguageCode;
  cefrLevel: CefrLevelFilter;
}

export const LANGUAGE_PREFS_CHANGED_EVENT = 'scrolly-language-prefs-changed';

const UI_LANG_STORAGE_KEY = 'scrolly_ui_lang';
const LEGACY_LANG_STORAGE_KEY = 'scrolly_lang';
const NATIVE_LANG_STORAGE_KEY = 'scrolly_native_lang';
const TARGET_LANG_STORAGE_KEY = 'scrolly_target_lang';
const CEFR_STORAGE_KEY = 'scrolly_cefr_level';
const EXAM_TAG_STORAGE_KEY = 'scrolly_exam_tag';

const CEFR_LEVELS: readonly CefrLevelFilter[] = ['ALL', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

interface PickerCopy {
  uiLangLabel: string;
  targetHeading: string;
  targetSub: string;
  cefrLabel: string;
  allLevels: string;
  examPrefix: string;
  independentHint: string;
}

const PICKER_COPY: Record<EnabledLanguageCode, PickerCopy> = {
  tr: {
    uiLangLabel: 'Arayüz Dili',
    targetHeading: 'Öğrenmek İstediğin Dil (Language Lab)',
    targetSub: 'Site dilinden bağımsız öğrenme hedefi seç',
    cefrLabel: 'CEFR Seviyesi',
    allLevels: 'Tümü',
    examPrefix: 'Sınav Etiketi Filtresi',
    independentHint: 'Arayüz ve hedef dil birbirinden bağımsızdır',
  },
  en: {
    uiLangLabel: 'Interface Language',
    targetHeading: 'Target Language (Language Lab)',
    targetSub: 'Pick any target language independently from site UI',
    cefrLabel: 'CEFR Level',
    allLevels: 'All',
    examPrefix: 'Exam Tag Filter',
    independentHint: 'UI language and target language are independent',
  },
  es: {
    uiLangLabel: 'Idioma de la interfaz',
    targetHeading: '¿Qué idioma quieres aprender?',
    targetSub: 'Elige tu idioma objetivo independientemente de la interfaz',
    cefrLabel: 'Nivel MCER',
    allLevels: 'Todos',
    examPrefix: 'Filtro de Examen',
    independentHint: 'El idioma de interfaz y el objetivo son independientes',
  },
  de: {
    uiLangLabel: 'Oberflächensprache',
    targetHeading: 'Welche Sprache möchtest du lernen?',
    targetSub: 'Wähle deine Lernsprache unabhängig von der App-Sprache',
    cefrLabel: 'GER-Niveau',
    allLevels: 'Alle',
    examPrefix: 'Prüfungsfilter',
    independentHint: 'App-Sprache und Lernsprache sind unabhängig',
  },
  fr: {
    uiLangLabel: "Langue de l'interface",
    targetHeading: 'Quelle langue veux-tu apprendre ?',
    targetSub: "Choisis ta langue cible indépendamment de l'interface",
    cefrLabel: 'Niveau CECRL',
    allLevels: 'Tous',
    examPrefix: 'Filtre Examen',
    independentHint: "La langue de l'app et la langue cible sont indépendantes",
  },
  it: {
    uiLangLabel: "Lingua dell'interfaccia",
    targetHeading: 'Quale lingua vuoi imparare?',
    targetSub: "Scegli la lingua da studiare indipendentemente dall'interfaccia",
    cefrLabel: 'Livello QCER',
    allLevels: 'Tutti',
    examPrefix: 'Filtro Esame',
    independentHint: 'Lingua UI e lingua di studio sono indipendenti',
  },
  pt: {
    uiLangLabel: 'Idioma da interface',
    targetHeading: 'Qual idioma você quer aprender?',
    targetSub: 'Escolha seu idioma-alvo independentemente da interface',
    cefrLabel: 'Nível CEFR',
    allLevels: 'Todos',
    examPrefix: 'Filtro de Exame',
    independentHint: 'Idioma da interface e idioma-alvo são independentes',
  },
  ja: {
    uiLangLabel: '表示言語',
    targetHeading: 'どの言語を学びたいですか？',
    targetSub: '表示言語とは別に学習言語を自由に選べます',
    cefrLabel: 'CEFRレベル',
    allLevels: 'すべて',
    examPrefix: '試験タグ',
    independentHint: '表示言語と学習言語は独立しています',
  },
  ko: {
    uiLangLabel: '인터페이스 언어',
    targetHeading: '어떤 언어를 배우고 싶나요?',
    targetSub: '앱 언어와 별개로 학습할 언어를 선택하세요',
    cefrLabel: 'CEFR 레벨',
    allLevels: '전체',
    examPrefix: '시험 태그',
    independentHint: 'UI 언어와 학습 언어는 독립적입니다',
  },
  ar: {
    uiLangLabel: 'لغة الواجهة',
    targetHeading: 'ما اللغة التي تريد تعلّمها؟',
    targetSub: 'اختر لغة التعلّم بشكل مستقل عن لغة الواجهة',
    cefrLabel: 'مستوى CEFR',
    allLevels: 'الكل',
    examPrefix: 'تصفية الاختبار',
    independentHint: 'لغة الواجهة ولغة التعلّم مستقلتان',
  },
  ru: {
    uiLangLabel: 'Язык интерфейса',
    targetHeading: 'Какой язык вы хотите учить?',
    targetSub: 'Выберите изучаемый язык независимо от интерфейса',
    cefrLabel: 'Уровень CEFR',
    allLevels: 'Все',
    examPrefix: 'Фильтр экзаменов',
    independentHint: 'Язык интерфейса и изучаемый язык независимы',
  },
  zh: {
    uiLangLabel: '界面语言',
    targetHeading: '你想学习哪种语言？',
    targetSub: '可独立于界面语言自由选择目标语言',
    cefrLabel: 'CEFR 等级',
    allLevels: '全部',
    examPrefix: '考试标签筛选',
    independentHint: '界面语言与学习语言相互独立',
  },
};

export function normalizeCefrFilter(raw: string | null | undefined): CefrLevelFilter {
  const upper = (raw || '').trim().toUpperCase();
  if (
    upper === 'ALL' ||
    upper === 'A1' ||
    upper === 'A2' ||
    upper === 'B1' ||
    upper === 'B2' ||
    upper === 'C1' ||
    upper === 'C2'
  ) {
    return upper;
  }
  return 'ALL';
}

export function readStoredLanguagePreferences(
  fallbackUiLang?: string
): LanguagePairSelection {
  const defaultUi = normalizeEnabledLanguage(fallbackUiLang) ?? 'tr';
  if (typeof window === 'undefined') {
    return {
      uiLang: defaultUi,
      nativeLang: defaultUi,
      targetLang: getDefaultTargetLang(defaultUi),
      cefrLevel: 'ALL',
    };
  }

  let storedUi: EnabledLanguageCode | null = null;
  let storedTarget: EnabledLanguageCode | null = null;
  let storedCefr: CefrLevelFilter = 'ALL';

  try {
    storedUi =
      normalizeEnabledLanguage(window.localStorage.getItem(UI_LANG_STORAGE_KEY)) ??
      readUiLanguageCookie() ??
      normalizeEnabledLanguage(window.localStorage.getItem(LEGACY_LANG_STORAGE_KEY));
    storedTarget = normalizeEnabledLanguage(
      window.localStorage.getItem(TARGET_LANG_STORAGE_KEY)
    );
    storedCefr = normalizeCefrFilter(window.localStorage.getItem(CEFR_STORAGE_KEY));
  } catch {
    // Ignore storage access errors in restricted modes
  }

  const uiLang = storedUi ?? defaultUi;
  const nativeLang = uiLang;
  const rawTarget = storedTarget ?? getDefaultTargetLang(uiLang);
  const targetLang = rawTarget === uiLang ? getDefaultTargetLang(uiLang) : rawTarget;
  return {
    uiLang,
    nativeLang,
    targetLang,
    cefrLevel: storedCefr,
  };
}

export function writeStoredLanguagePreferences(
  prefs: LanguagePairSelection,
  options?: { syncProfile?: boolean }
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(UI_LANG_STORAGE_KEY, prefs.uiLang);
    window.localStorage.setItem(NATIVE_LANG_STORAGE_KEY, prefs.nativeLang);
    window.localStorage.setItem(TARGET_LANG_STORAGE_KEY, prefs.targetLang);
    window.localStorage.setItem(CEFR_STORAGE_KEY, prefs.cefrLevel);
    if (prefs.uiLang === 'tr' || prefs.uiLang === 'en') {
      window.localStorage.setItem(LEGACY_LANG_STORAGE_KEY, prefs.uiLang);
    }
  } catch {
    // Ignore storage quota errors
  }

  writeUiLanguageCookie(prefs.uiLang);
  void loadUiStrings(prefs.uiLang).catch(() => undefined);

  window.dispatchEvent(
    new CustomEvent<LanguagePairSelection>(LANGUAGE_PREFS_CHANGED_EVENT, {
      detail: prefs,
    })
  );
  if (prefs.uiLang === 'tr' || prefs.uiLang === 'en') {
    window.dispatchEvent(
      new CustomEvent('scrolly-lang-change', {
        detail: { lang: prefs.uiLang, ...prefs },
      })
    );
  }

  if (options?.syncProfile !== false) {
    const deviceId = getOrCreateDeviceId();
    if (deviceId && deviceId !== 'server') {
      void clientFetch('/api/profile', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        timeoutMs: CLIENT_FETCH_TIMEOUTS.telemetry,
        body: JSON.stringify({
          deviceId,
          uiLang: prefs.uiLang,
          nativeLang: prefs.nativeLang,
          activeTargetLang: prefs.targetLang,
          cefrLevel: prefs.cefrLevel,
        }),
      }).catch(() => undefined);
    }
  }
}

export interface LanguagePickerBarProps {
  uiLang?: EnabledLanguageCode | string;
  nativeLang?: EnabledLanguageCode | string;
  targetLang?: EnabledLanguageCode | string;
  cefrLevel?: string;
  variant?: 'bar' | 'compact' | 'sheet';
  className?: string;
  onChangeUiLang?: (lang: EnabledLanguageCode) => void;
  onChangeTargetLang?: (lang: EnabledLanguageCode) => void;
  onChangeCefr?: (cefr: CefrLevelFilter) => void;
  onChangePair?: (selection: LanguagePairSelection) => void;
}

export default function LanguagePickerBar({
  uiLang: propUiLang,
  nativeLang: propNativeLang,
  targetLang: propTargetLang,
  cefrLevel: propCefrLevel,
  variant = 'bar',
  className = '',
  onChangeUiLang,
  onChangeTargetLang,
  onChangeCefr,
  onChangePair,
}: LanguagePickerBarProps) {
  const [selection, setSelection] = useState<LanguagePairSelection>(() => {
    const stored = readStoredLanguagePreferences(propUiLang);
    const uiLang = normalizeEnabledLanguage(propUiLang) ?? stored.uiLang;
    const nativeLang = normalizeEnabledLanguage(propNativeLang) ?? stored.nativeLang ?? uiLang;
    const targetLang = normalizeEnabledLanguage(propTargetLang) ?? stored.targetLang;
    const cefrLevel = propCefrLevel ? normalizeCefrFilter(propCefrLevel) : stored.cefrLevel;
    return { uiLang, nativeLang, targetLang, cefrLevel };
  });
  const [selectedExamTag, setSelectedExamTag] = useState<string>('ALL');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const saved = window.localStorage.getItem(EXAM_TAG_STORAGE_KEY);
      if (saved) setSelectedExamTag(saved);
    } catch {
      // Ignore storage access errors
    }
  }, []);

  useEffect(() => {
    setSelection((prev) => {
      const nextUi = normalizeEnabledLanguage(propUiLang) ?? prev.uiLang;
      const nextNative = normalizeEnabledLanguage(propNativeLang) ?? prev.nativeLang;
      const nextTarget = normalizeEnabledLanguage(propTargetLang) ?? prev.targetLang;
      const nextCefr = propCefrLevel ? normalizeCefrFilter(propCefrLevel) : prev.cefrLevel;
      if (
        nextUi === prev.uiLang &&
        nextNative === prev.nativeLang &&
        nextTarget === prev.targetLang &&
        nextCefr === prev.cefrLevel
      ) {
        return prev;
      }
      return {
        uiLang: nextUi,
        nativeLang: nextNative,
        targetLang: nextTarget,
        cefrLevel: nextCefr,
      };
    });
  }, [propUiLang, propNativeLang, propTargetLang, propCefrLevel]);

  useEffect(() => {
    const onExternalChange = (event: Event) => {
      const detail = (event as CustomEvent<LanguagePairSelection>).detail;
      if (!detail) return;
      setSelection((prev) => {
        if (
          detail.uiLang === prev.uiLang &&
          detail.nativeLang === prev.nativeLang &&
          detail.targetLang === prev.targetLang &&
          detail.cefrLevel === prev.cefrLevel
        ) {
          return prev;
        }
        return detail;
      });
    };
    window.addEventListener(LANGUAGE_PREFS_CHANGED_EVENT, onExternalChange as EventListener);
    return () =>
      window.removeEventListener(LANGUAGE_PREFS_CHANGED_EVENT, onExternalChange as EventListener);
  }, []);

  const copy = PICKER_COPY[selection.uiLang] ?? PICKER_COPY.en;
  const chrome = getUiChromeCopy(selection.uiLang);
  const uiMeta = getLanguageMeta(selection.uiLang);
  const targetMeta = getLanguageMeta(selection.targetLang);
  const activeExamTags = useMemo(
    () => getSmartExamTagsForLang(selection.targetLang).slice(0, 6),
    [selection.targetLang]
  );

  const commitSelection = useCallback(
    (next: LanguagePairSelection, changed: 'ui' | 'target' | 'cefr') => {
      setSelection(next);
      writeStoredLanguagePreferences(next, { syncProfile: true });
      if (changed === 'ui') {
        void clientFetch(`/api/i18n/${encodeURIComponent(next.uiLang)}`, {
          timeoutMs: CLIENT_FETCH_TIMEOUTS.default,
        }).catch(() => undefined);
        onChangeUiLang?.(next.uiLang);
      } else if (changed === 'target') {
        onChangeTargetLang?.(next.targetLang);
      } else {
        onChangeCefr?.(next.cefrLevel);
      }
      onChangePair?.(next);
    },
    [onChangeCefr, onChangePair, onChangeTargetLang, onChangeUiLang]
  );

  const handleSelectUiLang = (code: EnabledLanguageCode) => {
    const nextTarget =
      selection.targetLang === code ? getDefaultTargetLang(code) : selection.targetLang;
    const next: LanguagePairSelection = {
      ...selection,
      uiLang: code,
      nativeLang: code,
      targetLang: nextTarget,
    };
    commitSelection(next, 'ui');
  };

  const handleSelectTargetLang = (code: EnabledLanguageCode) => {
    if (code === selection.uiLang) return;
    setSelectedExamTag('ALL');
    try {
      window.localStorage.setItem(EXAM_TAG_STORAGE_KEY, 'ALL');
    } catch {
      // Ignore
    }
    const next: LanguagePairSelection = {
      ...selection,
      nativeLang: selection.uiLang,
      targetLang: code,
    };
    commitSelection(next, 'target');
  };

  const handleSelectCefr = (cefr: CefrLevelFilter) => {
    const next: LanguagePairSelection = {
      ...selection,
      cefrLevel: cefr,
    };
    commitSelection(next, 'cefr');
  };

  const handleSelectExamTag = (tag: string) => {
    setSelectedExamTag(tag);
    try {
      window.localStorage.setItem(EXAM_TAG_STORAGE_KEY, tag);
    } catch {
      // Ignore
    }
    const normalized = tag.trim().toUpperCase();
    if (
      normalized === 'A1' ||
      normalized === 'A2' ||
      normalized === 'B1' ||
      normalized === 'B2' ||
      normalized === 'C1' ||
      normalized === 'C2'
    ) {
      handleSelectCefr(normalized);
    }
  };

  const isCompact = variant === 'compact';

  return (
    <section
      data-testid="language-picker-bar"
      data-ui-lang={selection.uiLang}
      data-target-lang={selection.targetLang}
      data-cefr={selection.cefrLevel}
      dir={uiMeta?.dir ?? 'ltr'}
      className={`space-y-4 text-cik-text ${className}`.trim()}
    >
      {/* Active pair summary + hint */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cik-line bg-cik-surface-2 px-3.5 py-2.5">
        <div className="inline-flex items-center gap-1.5 text-xs font-bold text-cik-text">
          <span className="rounded-md bg-cik-surface px-1.5 py-0.5 font-extrabold uppercase ring-1 ring-cik-line">
            {selection.uiLang.toUpperCase()}
          </span>
          <span aria-hidden="true" className="text-cik-cta">
            →
          </span>
          <span className="rounded-md bg-cik-surface px-1.5 py-0.5 font-extrabold uppercase ring-1 ring-cik-line">
            {selection.targetLang.toUpperCase()}
          </span>
          <span className="rounded-md bg-cik-cta/10 px-1.5 py-0.5 text-[11px] font-bold text-cik-cta">
            {selection.cefrLevel === 'ALL' ? copy.allLevels : selection.cefrLevel}
          </span>
          {selectedExamTag !== 'ALL' ? (
            <span className="rounded-md bg-cik-butter px-1.5 py-0.5 text-[11px] font-bold text-cik-butter-text">
              {selectedExamTag}
            </span>
          ) : null}
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-cik-text-2">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-cik-cta" aria-hidden="true" />
          <span>{copy.independentHint}</span>
        </span>
      </div>

      {/* 1. Site UI Language */}
      <div>
        <div className="mb-2 flex items-center gap-1.5">
          <Globe className="h-4 w-4 shrink-0 text-cik-cta" aria-hidden="true" />
          <span className="text-xs font-bold uppercase tracking-wider text-cik-text-2">
            {copy.uiLangLabel}
          </span>
        </div>
        <div
          role="group"
          aria-label={copy.uiLangLabel}
          className="grid grid-cols-2 gap-2 sm:grid-cols-3"
        >
          {ENABLED_LANGUAGES.map((langMeta) => {
            const code = langMeta.code as EnabledLanguageCode;
            const active = selection.uiLang === code;
            const nativeLabel = getLanguageNativeLabel(langMeta);
            return (
              <button
                key={`ui-${code}`}
                type="button"
                aria-pressed={active}
                data-testid={`picker-ui-lang-${code}`}
                onClick={(event) => {
                  event.stopPropagation();
                  handleSelectUiLang(code);
                }}
                className={`inline-flex h-11 items-center justify-between gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-cik-cta bg-cik-cta text-cik-on-cta shadow-sm'
                    : 'border-cik-line bg-cik-surface text-cik-text hover:bg-cik-surface-2'
                }`}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <span
                    className={`inline-flex h-6 w-7 shrink-0 items-center justify-center rounded-md text-[10px] font-extrabold tracking-wide ${
                      active
                        ? 'bg-cik-on-cta/15 text-cik-on-cta'
                        : 'bg-cik-surface-2 text-cik-text-2 ring-1 ring-cik-line'
                    }`}
                  >
                    {code.toUpperCase()}
                  </span>
                  <span
                    dir={langMeta.dir}
                    lang={langMeta.code}
                    className={
                      code === 'ar'
                        ? 'font-arabic truncate text-sm font-bold leading-normal'
                        : 'truncate leading-none'
                    }
                  >
                    {nativeLabel}
                  </span>
                </span>
                {active ? <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : null}
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Target Language Selector (Language Lab) */}
      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-cik-text">{copy.targetHeading}</h3>
            {!isCompact ? (
              <p className="text-xs text-cik-text-2">{copy.targetSub}</p>
            ) : null}
          </div>
          {targetMeta ? (
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-cik-line bg-cik-butter px-2.5 py-1 text-[11px] font-bold text-cik-butter-text">
              <GraduationCap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{activeExamTags.slice(0, 3).join(' · ')}</span>
            </div>
          ) : null}
        </div>

        <div
          role="group"
          aria-label={copy.targetHeading}
          className="grid grid-cols-2 gap-2 sm:grid-cols-3"
        >
          {ENABLED_LANGUAGES.map((langMeta) => {
            const code = langMeta.code as EnabledLanguageCode;
            const isSameAsSite = code === selection.uiLang;
            const active = !isSameAsSite && selection.targetLang === code;
            const examHint = SHORT_EXAM_BADGE[code];
            const nativeLabel = getLanguageNativeLabel(langMeta);
            return (
              <button
                key={`target-${code}`}
                type="button"
                disabled={isSameAsSite}
                aria-pressed={active}
                title={isSameAsSite ? chrome.sameLangHint : undefined}
                data-testid={`picker-target-lang-${code}`}
                onClick={(event) => {
                  event.stopPropagation();
                  handleSelectTargetLang(code);
                }}
                className={`flex h-12 items-center justify-between gap-1.5 rounded-xl border px-2.5 text-left transition-colors ${
                  isSameAsSite
                    ? 'cursor-not-allowed border-cik-line bg-cik-surface-2/60 opacity-45'
                    : active
                      ? 'border-cik-cta bg-cik-cta/10 text-cik-text ring-1 ring-cik-cta'
                      : 'border-cik-line bg-cik-surface text-cik-text hover:bg-cik-surface-2'
                }`}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="inline-flex h-6 w-7 shrink-0 items-center justify-center rounded-md bg-cik-surface-2 text-[10px] font-extrabold tracking-wide text-cik-text-2 ring-1 ring-cik-line">
                    {code.toUpperCase()}
                  </span>
                  <span
                    dir={langMeta.dir}
                    lang={langMeta.code}
                    className={
                      code === 'ar'
                        ? 'font-arabic truncate text-sm font-bold leading-normal'
                        : 'truncate text-xs font-bold leading-none'
                    }
                  >
                    {nativeLabel}
                  </span>
                </span>
                <span
                  className={`shrink-0 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                    active
                      ? 'bg-cik-cta text-cik-on-cta'
                      : 'bg-cik-surface-2 text-cik-text-2 ring-1 ring-cik-line'
                  }`}
                >
                  {examHint}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. CEFR Level Selector + Exam Tag Filter */}
      <div className="space-y-4 border-t border-cik-line pt-4">
        <div>
          <span className="mb-2 block text-xs font-bold uppercase tracking-wider text-cik-text-2">
            {copy.cefrLabel}
          </span>
          <div
            role="group"
            aria-label={copy.cefrLabel}
            className="scrollbar-thin flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-1"
          >
            {CEFR_LEVELS.map((lvl) => {
              const active = selection.cefrLevel === lvl;
              return (
                <button
                  key={`cefr-${lvl}`}
                  type="button"
                  aria-pressed={active}
                  data-testid={`picker-cefr-${lvl}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    handleSelectCefr(lvl);
                  }}
                  className={`min-h-9 shrink-0 whitespace-nowrap rounded-xl border px-3 py-1 text-xs font-bold transition-colors ${
                    active
                      ? 'border-cik-cta bg-cik-cta text-cik-on-cta shadow-sm'
                      : 'border-cik-line bg-cik-surface text-cik-text hover:bg-cik-surface-2'
                  }`}
                >
                  {lvl === 'ALL' ? copy.allLevels : lvl}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <span className="mb-2 block text-xs font-bold uppercase tracking-wider text-cik-text-2">
            {copy.examPrefix}
          </span>
          <div role="group" aria-label={copy.examPrefix} className="flex flex-wrap gap-1.5">
            <button
              type="button"
              aria-pressed={selectedExamTag === 'ALL'}
              data-testid="picker-exam-ALL"
              onClick={(event) => {
                event.stopPropagation();
                handleSelectExamTag('ALL');
              }}
              className={`min-h-9 rounded-xl border px-2.5 py-1 text-xs font-bold transition-colors ${
                selectedExamTag === 'ALL'
                  ? 'border-cik-cta bg-cik-cta/10 text-cik-cta'
                  : 'border-cik-line bg-cik-surface text-cik-text-2 hover:bg-cik-surface-2 hover:text-cik-text'
              }`}
            >
              {copy.allLevels}
            </button>
            {activeExamTags.map((tag) => {
              const active = selectedExamTag === tag;
              return (
                <button
                  key={`exam-${tag}`}
                  type="button"
                  aria-pressed={active}
                  data-testid={`picker-exam-${tag}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    handleSelectExamTag(tag);
                  }}
                  className={`min-h-9 rounded-xl border px-2.5 py-1 text-xs font-bold transition-colors ${
                    active
                      ? 'border-cik-cta bg-cik-cta/10 text-cik-cta'
                      : 'border-cik-line bg-cik-surface text-cik-text-2 hover:bg-cik-surface-2 hover:text-cik-text'
                  }`}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
