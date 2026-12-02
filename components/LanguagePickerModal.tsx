'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Globe, X } from 'lucide-react';
import LanguagePickerBar, {
  type CefrLevelFilter,
  type LanguagePairSelection,
} from '@/components/LanguagePickerBar';
import type { Language } from '@/i18n/translations';
import type { EnabledLanguageCode } from '@/lib/languages';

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
  nativeLang,
  targetLang,
  cefrLevel,
  onClose,
  onChangeLang,
  onChangeUiLang,
  onChangeLanguagePair,
}: LanguagePickerModalProps) {
  const [mounted, setMounted] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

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
        onClose();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      prevFocus?.focus();
    };
  }, [open, mounted, onClose]);

  if (!open || !mounted) return null;

  const title = uiLang === 'tr' ? 'Dil & Öğrenme Merkezi' : 'Language & Learning Lab';
  const subtitle =
    uiLang === 'tr'
      ? 'Arayüz dilini, hedef öğrenme dilini, CEFR seviyesini ve sınav odağını seç.'
      : 'Configure interface language, target learning language, CEFR level, and exam focus.';

  return createPortal(
    <div
      data-testid="language-modal-backdrop"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        data-testid="lang-menu"
        data-scroll-contain="true"
        onClick={(event) => event.stopPropagation()}
        className="scrollbar-thin relative max-h-[88dvh] w-full max-w-2xl overflow-y-auto overscroll-y-contain rounded-2xl border border-cik-line bg-cik-surface p-5 text-cik-text shadow-2xl outline-none sm:p-6"
      >
        <div className="flex items-start justify-between gap-4 border-b border-cik-line pb-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-cik-cta/10 text-cik-cta">
              <Globe className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-display text-lg font-extrabold text-cik-text">{title}</h2>
              <p className="text-xs text-cik-text-2">{subtitle}</p>
            </div>
          </div>

          <button
            type="button"
            data-testid="lang-modal-close-btn"
            aria-label={uiLang === 'tr' ? 'Kapat' : 'Close'}
            onClick={onClose}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-cik-line bg-cik-surface-2 text-cik-text transition-colors hover:border-cik-cta/50 hover:bg-cik-cta/10 hover:text-cik-cta"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 flex items-center gap-2 border-b border-cik-line pb-4">
          {(['tr', 'en'] as const).map((code) => {
            const selected = lang === code && uiLang === code;
            return (
              <button
                key={code}
                type="button"
                aria-pressed={selected}
                data-testid={code === 'tr' ? 'lang-btn-tr' : 'lang-btn-en'}
                onClick={() => {
                  onChangeLang(code);
                  onClose();
                }}
                className={`flex h-10 flex-1 items-center justify-center gap-2 rounded-xl border px-3 text-xs font-bold transition-colors ${
                  selected
                    ? 'border-cik-cta bg-cik-cta/10 text-cik-cta'
                    : 'border-cik-line bg-cik-surface-2 text-cik-text hover:bg-cik-bg'
                }`}
              >
                <span>{code === 'tr' ? '🇹🇷 Türkçe (TR)' : '🇺🇸 English (EN)'}</span>
                {selected ? <Check className="h-4 w-4 shrink-0" aria-hidden="true" /> : null}
              </button>
            );
          })}
        </div>

        <div className="mt-4">
          <LanguagePickerBar
            variant="bar"
            uiLang={uiLang}
            nativeLang={nativeLang}
            targetLang={targetLang}
            cefrLevel={cefrLevel}
            onChangeUiLang={onChangeUiLang}
            onChangePair={onChangeLanguagePair}
          />
        </div>
      </div>
    </div>,
    document.body
  );
}
