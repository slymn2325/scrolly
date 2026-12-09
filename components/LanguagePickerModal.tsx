'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Globe, X } from 'lucide-react';
import {
  writeStoredLanguagePreferences,
  type CefrLevelFilter,
  type LanguagePairSelection,
} from '@/components/LanguagePickerBar';
import type { Language } from '@/i18n/translations';
import {
  ENABLED_LANGUAGES,
  getDefaultTargetLang,
  getLanguageMeta,
  getLanguageNativeLabel,
  normalizeEnabledLanguage,
  type EnabledLanguageCode,
} from '@/lib/languages';
import { getUiChromeCopy, SHORT_EXAM_BADGE } from '@/lib/uiChromeCopy';

const CEFR_LEVELS: readonly CefrLevelFilter[] = ['ALL', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

interface LanguagePickerModalProps {
  open: boolean;
  lang: Language;
  uiLang: EnabledLanguageCode;
  nativeLang: EnabledLanguageCode;
  targetLang: EnabledLanguageCode;
  cefrLevel: CefrLevelFilter;
  onClose: () => void;
  onChangeLang: (nextLang: Language) => void;
  onChangeUiLang: (nextUi: EnabledLanguageCode) => void;
  onChangeLanguagePair: (next: LanguagePairSelection) => void;
}

export default function LanguagePickerModal({
  open,
  lang,
  uiLang,
  nativeLang: _nativeLang,
  targetLang,
  cefrLevel,
  onClose,
  onChangeLang: _onChangeLang,
  onChangeUiLang,
  onChangeLanguagePair,
}: LanguagePickerModalProps) {
  const [mounted, setMounted] = useState(false);
  const [activeTab, setActiveTab] = useState<'site' | 'learning'>('site');
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const activeUiLang = normalizeEnabledLanguage(uiLang) ?? lang;
  const effectiveTarget =
    targetLang === activeUiLang ? getDefaultTargetLang(activeUiLang) : targetLang;
  const chrome = getUiChromeCopy(activeUiLang);
  const uiDir = getLanguageMeta(activeUiLang)?.dir ?? 'ltr';

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open || !mounted) return;
    const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      prevFocus?.focus();
    };
  }, [open, mounted]);

  if (!open || !mounted) return null;

  const commitSiteLang = (code: EnabledLanguageCode) => {
    const nextTarget =
      effectiveTarget === code ? getDefaultTargetLang(code) : effectiveTarget;
    const nextPair: LanguagePairSelection = {
      uiLang: code,
      nativeLang: code,
      targetLang: nextTarget,
      cefrLevel,
    };
    writeStoredLanguagePreferences(nextPair, { syncProfile: true });
    onChangeUiLang(code);
    onChangeLanguagePair(nextPair);
  };

  const commitLearningLang = (code: EnabledLanguageCode) => {
    if (code === activeUiLang) return;
    const nextPair: LanguagePairSelection = {
      uiLang: activeUiLang,
      nativeLang: activeUiLang,
      targetLang: code,
      cefrLevel,
    };
    writeStoredLanguagePreferences(nextPair, { syncProfile: true });
    onChangeLanguagePair(nextPair);
  };

  const commitCefr = (lvl: CefrLevelFilter) => {
    const nextPair: LanguagePairSelection = {
      uiLang: activeUiLang,
      nativeLang: activeUiLang,
      targetLang: effectiveTarget,
      cefrLevel: lvl,
    };
    writeStoredLanguagePreferences(nextPair, { syncProfile: true });
    onChangeLanguagePair(nextPair);
  };

  return createPortal(
    <div
      data-testid="language-modal-backdrop"
      className="overscroll-contain fixed inset-0 z-[100] flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm sm:p-4"
      onClick={onClose}
      onWheel={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={chrome.langSettingsTitle}
        tabIndex={-1}
        dir={uiDir}
        data-testid="lang-menu"
        data-scroll-contain="true"
        onClick={(event) => event.stopPropagation()}
        onWheel={(event) => event.stopPropagation()}
        onTouchMove={(event) => event.stopPropagation()}
        className="overscroll-contain relative max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-2xl border border-cik-line bg-cik-surface p-4 text-cik-text shadow-2xl outline-none sm:p-6"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 pb-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cik-cta/10 text-cik-cta-text">
              <Globe className="h-4 w-4" aria-hidden="true" />
            </span>
            <h2 className="font-display truncate text-base font-extrabold text-cik-text sm:text-lg">
              {chrome.langSettingsTitle}
            </h2>
          </div>

          <button
            type="button"
            data-testid="lang-modal-close-btn"
            aria-label={chrome.closeLabel}
            onClick={onClose}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cik-line bg-cik-surface-2 text-cik-text transition-colors hover:border-cik-cta/50 hover:text-cik-cta-text"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* 2 Clean Segmented Tabs */}
        <div
          role="tablist"
          aria-label={chrome.langSettingsTitle}
          className="grid grid-cols-2 gap-1.5 rounded-xl border border-cik-line bg-cik-surface-2 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'site'}
            data-testid="lang-tab-site"
            onClick={() => setActiveTab('site')}
            className={`inline-flex h-9 items-center justify-center gap-2 rounded-lg px-3 text-xs font-bold transition-colors ${
              activeTab === 'site'
                ? 'bg-cik-surface text-cik-text shadow-sm ring-1 ring-cik-line'
                : 'text-cik-text-2 hover:text-cik-text'
            }`}
          >
            <span className="truncate">{chrome.tabSiteLang}</span>
            <span className="rounded-md bg-cik-cta/10 px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-cik-cta-text">
              {activeUiLang.toUpperCase()}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'learning'}
            data-testid="lang-tab-learning"
            onClick={() => setActiveTab('learning')}
            className={`inline-flex h-9 items-center justify-center gap-2 rounded-lg px-3 text-xs font-bold transition-colors ${
              activeTab === 'learning'
                ? 'bg-cik-surface text-cik-text shadow-sm ring-1 ring-cik-line'
                : 'text-cik-text-2 hover:text-cik-text'
            }`}
          >
            <span className="truncate">{chrome.tabLearningLang}</span>
            <span className="rounded-md bg-cik-cta/10 px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-cik-cta-text">
              {effectiveTarget.toUpperCase()}
            </span>
          </button>
        </div>

        {/* Tab Content */}
        <div className="mt-4">
          {activeTab === 'site' ? (
            <div
              role="group"
              aria-label={chrome.tabSiteLang}
              className="grid grid-cols-2 gap-2 sm:grid-cols-3"
            >
              {ENABLED_LANGUAGES.map((langMeta) => {
                const code = langMeta.code as EnabledLanguageCode;
                const active = activeUiLang === code;
                const nativeLabel = getLanguageNativeLabel(langMeta);
                return (
                  <button
                    key={`ui-${code}`}
                    type="button"
                    aria-pressed={active}
                    data-testid={`picker-ui-lang-${code}`}
                    onClick={() => commitSiteLang(code)}
                    className={`flex h-11 items-center justify-between gap-2 rounded-xl border px-2.5 text-left transition-colors ${
                      active
                        ? 'border-cik-cta bg-cik-cta text-cik-on-cta shadow-sm'
                        : 'border-cik-line bg-cik-surface-2 text-cik-text hover:bg-cik-surface'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className={`inline-flex h-6 w-7 shrink-0 items-center justify-center rounded-md text-[10px] font-extrabold tracking-wide ${
                          active
                            ? 'bg-cik-on-cta/15 text-cik-on-cta'
                            : 'bg-cik-surface text-cik-text-2 ring-1 ring-cik-line'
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
                            : 'truncate text-xs font-bold leading-none'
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
          ) : (
            <div className="space-y-4">
              <div
                role="group"
                aria-label={chrome.tabLearningLang}
                className="grid grid-cols-2 gap-2 sm:grid-cols-3"
              >
                {ENABLED_LANGUAGES.map((langMeta) => {
                  const code = langMeta.code as EnabledLanguageCode;
                  const isSameAsSite = code === activeUiLang;
                  const active = !isSameAsSite && effectiveTarget === code;
                  const nativeLabel = getLanguageNativeLabel(langMeta);
                  const examBadge = SHORT_EXAM_BADGE[code];
                  return (
                    <button
                      key={`target-${code}`}
                      type="button"
                      disabled={isSameAsSite}
                      aria-pressed={active}
                      title={isSameAsSite ? chrome.sameLangHint : undefined}
                      data-testid={`picker-target-lang-${code}`}
                      onClick={() => commitLearningLang(code)}
                      className={`flex h-12 items-center justify-between gap-1.5 rounded-xl border px-2.5 text-left transition-colors ${
                        isSameAsSite
                          ? 'cursor-not-allowed border-cik-line bg-cik-surface-2/60 opacity-45'
                          : active
                            ? 'border-cik-cta bg-cik-cta/10 text-cik-text ring-1 ring-cik-cta'
                            : 'border-cik-line bg-cik-surface-2 text-cik-text hover:bg-cik-surface'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="inline-flex h-6 w-7 shrink-0 items-center justify-center rounded-md bg-cik-surface text-[10px] font-extrabold tracking-wide text-cik-text-2 ring-1 ring-cik-line">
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
                        className={`hidden shrink-0 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10px] font-bold leading-none sm:inline-flex ${
                          active
                            ? 'bg-cik-cta text-cik-on-cta'
                            : 'bg-cik-surface text-cik-text-2 ring-1 ring-cik-line'
                        }`}
                      >
                        {examBadge}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div>
                <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-cik-text-2">
                  {chrome.cefrLevel}
                </span>
                <div
                  role="group"
                  aria-label={chrome.cefrLevel}
                  className="grid grid-cols-4 gap-1.5 sm:flex sm:flex-nowrap sm:items-center"
                >
                  {CEFR_LEVELS.map((lvl) => {
                    const active = cefrLevel === lvl;
                    return (
                      <button
                        key={`cefr-${lvl}`}
                        type="button"
                        aria-pressed={active}
                        data-testid={`picker-cefr-${lvl}`}
                        onClick={() => commitCefr(lvl)}
                        className={`inline-flex h-9 flex-1 items-center justify-center whitespace-nowrap rounded-xl border px-2 text-xs font-bold transition-colors ${
                          active
                            ? 'border-cik-cta bg-cik-cta text-cik-on-cta shadow-sm'
                            : 'border-cik-line bg-cik-surface-2 text-cik-text hover:bg-cik-surface'
                        }`}
                      >
                        {lvl === 'ALL' ? chrome.allLevels : lvl}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="mt-4 flex items-center justify-between gap-3 border-t border-cik-line pt-3.5">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-cik-text-2">
            <span className="rounded-md bg-cik-surface-2 px-1.5 py-0.5 font-extrabold uppercase text-cik-text ring-1 ring-cik-line">
              {activeUiLang.toUpperCase()}
            </span>
            <span aria-hidden="true" className="text-cik-cta-text">
              →
            </span>
            <span className="rounded-md bg-cik-surface-2 px-1.5 py-0.5 font-extrabold uppercase text-cik-text ring-1 ring-cik-line">
              {effectiveTarget.toUpperCase()}
            </span>
            <span className="text-cik-text-3">·</span>
            <span className="text-cik-cta-text">
              {cefrLevel === 'ALL' ? chrome.allLevels : cefrLevel}
            </span>
          </div>

          <button
            type="button"
            data-testid="lang-modal-apply-btn"
            onClick={onClose}
            className="inline-flex h-10 items-center justify-center rounded-xl bg-cik-cta px-5 text-xs font-bold text-cik-on-cta shadow-sm transition-colors hover:bg-cik-cta-pressed"
          >
            {chrome.applyBtn}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
