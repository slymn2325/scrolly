'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, PlusSquare, Share, Smartphone, Sparkles } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useModalSurface } from '@/components/cikartma/useModalSurface';
import { translations, type Language } from '@/i18n/translations';
import { motionTiming } from '@/lib/motion';

interface PwaInstallGuideModalProps {
  open: boolean;
  lang: Language;
  darkMode?: boolean;
  onClose: () => void;
  onButtonPop: () => void;
}

/**
 * Full-page 3-step visual guide explaining how to install Scrolly onto the user's home screen
 * on iOS Safari and browsers without a native `beforeinstallprompt` sheet.
 */
export default function PwaInstallGuideModal({
  open,
  lang,
  darkMode: _darkMode = true,
  onClose,
  onButtonPop,
}: PwaInstallGuideModalProps) {
  const reduced = useReducedMotion() === true;
  const [mounted, setMounted] = useState(false);
  const handleClose = () => {
    onButtonPop();
    onClose();
  };

  useEffect(() => {
    setMounted(true);
  }, []);

  const { panelRef, layerRef } = useModalSurface(mounted && open, onClose);

  const t = translations[lang];
  const steps = [
    {
      num: '1',
      icon: Share,
      text: t.pwaGuideStep1,
    },
    {
      num: '2',
      icon: PlusSquare,
      text: t.pwaGuideStep2,
    },
    {
      num: '3',
      icon: Sparkles,
      text: t.pwaGuideStep3,
    },
  ];

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div ref={layerRef} role="presentation" data-cik-layer="pwa-guide-modal">
        <motion.div
          ref={panelRef}
          key="pwa-install-guide-page"
          data-testid="pwa-install-guide-modal"
          data-presentation="page"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
          tabIndex={-1}
          initial={reduced ? { opacity: 0 } : { opacity: 0, x: 8 }}
          animate={{ opacity: 1, x: 0 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, x: 8 }}
          transition={motionTiming.reducedFade}
          className="fixed inset-0 z-[95] flex h-full w-full flex-col overflow-hidden bg-cik-bg text-cik-text outline-none"
        >
          <div
            className="mx-auto flex w-full max-w-2xl shrink-0 items-center justify-between gap-3 border-b border-cik-line bg-cik-bg px-4 pb-3"
            style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 16px)' }}
          >
            <button
              type="button"
              onClick={handleClose}
              aria-label={t.pwaDismissLabel}
              className="cik-footnote inline-flex h-11 items-center gap-2 rounded-xl border border-cik-line bg-cik-surface px-4 text-cik-text shadow-sm hover:bg-cik-surface-2"
            >
              <ArrowLeft size={16} strokeWidth={2} aria-hidden="true" className="shrink-0" />
              <span>{lang === 'tr' ? 'Profile Dön' : 'Back to Profile'}</span>
            </button>

            <div className="cik-caption-1 inline-flex h-8 items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300">
              <Smartphone size={16} strokeWidth={2} aria-hidden="true" />
              <span>{lang === 'tr' ? 'Tam Ekran PWA' : 'App Mode'}</span>
            </div>
          </div>

          <div className="no-scrollbar mx-auto w-full max-w-2xl flex-1 overflow-y-auto px-4 py-6">
            <div className="flex items-center gap-4 rounded-2xl border border-cik-line bg-cik-surface p-5 shadow-sm">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
                <Smartphone size={24} strokeWidth={2} aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 id="pwa-guide-title" className="cik-title-3 text-cik-text">
                  {t.pwaGuideTitle}
                </h2>
                <p className="cik-subhead mt-1 text-cik-text-2">{t.pwaPromptSubtitle}</p>
              </div>
            </div>

            <ol className="mt-4 flex flex-col gap-3">
              {steps.map(({ num, icon: StepIcon, text }) => (
                <li
                  key={num}
                  className="flex min-h-[52px] items-center gap-3 rounded-2xl border border-cik-line bg-cik-surface px-4 py-3 shadow-sm"
                >
                  <span className="cik-caption-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-50 font-bold text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200 tabular-nums">
                    {num}
                  </span>
                  <StepIcon size={20} strokeWidth={2} aria-hidden="true" className="shrink-0 text-cik-cta" />
                  <span className="cik-subhead text-cik-text">{text}</span>
                </li>
              ))}
            </ol>

            <div className="mt-4 flex items-center gap-3 rounded-2xl border border-amber-200 bg-cik-butter px-4 py-3 text-cik-butter-text dark:border-amber-800/40">
              <Sparkles size={20} strokeWidth={2} aria-hidden="true" className="shrink-0" />
              <p className="cik-footnote">
                {lang === 'tr'
                  ? 'Ana ekrana eklenince Scrolly tam ekran ve hazır önbellekle açılır.'
                  : 'Once it is on your Home Screen, Scrolly opens full screen from its cache.'}
              </p>
            </div>
          </div>

          <div
            className="mx-auto w-full max-w-2xl shrink-0 border-t border-cik-line bg-cik-bg px-4 pt-3"
            style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)' }}
          >
            <button
              type="button"
              onClick={handleClose}
              data-testid="pwa-install-guide-close"
              className="cik-headline flex h-11 w-full items-center justify-center rounded-xl bg-cik-cta text-cik-on-cta hover:bg-cik-cta-pressed"
            >
              {t.pwaGuideCloseBtn}
            </button>
          </div>
        </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}
