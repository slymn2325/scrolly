'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { type Language, translations } from '@/i18n/translations';
import { motionTiming } from '@/lib/motion';

interface CookieBannerProps {
  lang: Language;
  visible: boolean;
  onAccept: () => void;
  onDecline?: () => void;
  onDismiss?: () => void;
}

/**
 * Non-shifting floating consent notice anchored below the top header bar on mobile/tablet
 * and docked to the bottom-right viewport corner on desktop (`lg` and wider) outside the
 * centered Explore feed card. Provides equal 1-click Accept and Decline actions alongside
 * the Privacy link.
 */
export default function CookieBanner({
  lang,
  visible,
  onAccept,
  onDecline,
  onDismiss: _onDismiss,
}: CookieBannerProps) {
  const t = translations[lang];
  const reduced = useReducedMotion() === true;
  const acceptLabel = lang === 'tr' ? 'Kabul et' : 'Accept';
  const declineLabel = lang === 'tr' ? 'Reddet' : 'Decline';

  useEffect(() => {
    if (!visible) {
      delete document.documentElement.dataset.cikCookie;
      return;
    }
    document.documentElement.dataset.cikCookie = 'open';
    return () => {
      delete document.documentElement.dataset.cikCookie;
    };
  }, [visible]);

  return (
    <AnimatePresence>
      {visible && (
        <div
          className="pointer-events-none fixed inset-x-3 top-[calc(max(env(safe-area-inset-top),12px)+48px)] z-dock lg:inset-x-auto lg:top-auto lg:bottom-6 lg:right-6"
        >
          <motion.aside
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
            transition={motionTiming.reducedFade}
            aria-label={lang === 'tr' ? 'Çerez bildirimi' : 'Cookie notice'}
            data-testid="cookie-banner"
            className="material-thick pointer-events-auto mx-auto flex w-full max-w-lg flex-col gap-2 rounded-cik-lg border border-cik-line px-3.5 py-2.5 shadow-e1 sm:flex-row sm:items-center sm:gap-2.5 sm:rounded-pill sm:px-3 sm:py-1.5 lg:mx-0 lg:w-[304px] lg:max-w-[calc(100vw-3rem)] lg:flex-col lg:items-stretch lg:gap-2.5 lg:rounded-cik-lg lg:p-3.5 lg:shadow-e3"
          >
            <p className="cik-caption-1 min-w-0 flex-1 text-cik-text sm:truncate sm:pl-1 lg:flex-none lg:overflow-visible lg:whitespace-normal lg:text-pretty lg:pl-0 lg:leading-snug">
              {t.cookieText}
            </p>
            <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-end lg:w-full lg:justify-between">
              <div className="flex shrink-0 items-center gap-2.5">
                <Link
                  href={lang === 'en' ? '/privacy?lang=en' : '/gizlilik-politikasi'}
                  data-testid="cookie-privacy-link"
                  className="cik-caption-1 shrink-0 px-1 text-cik-text-2 underline hover:text-cik-text"
                >
                  {lang === 'tr' ? 'Gizlilik' : 'Privacy'}
                </Link>
                <Link
                  href={lang === 'en' ? '/cookies?lang=en' : '/cerez-politikasi'}
                  data-testid="cookie-policy-link"
                  className="cik-caption-1 shrink-0 px-1 text-cik-text-2 underline hover:text-cik-text"
                >
                  {lang === 'tr' ? 'Çerezler' : 'Cookies'}
                </Link>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {onDecline && (
                  <button
                    type="button"
                    onClick={onDecline}
                    data-testid="cookie-decline-btn"
                    className="cik-caption-1 inline-flex h-8 shrink-0 items-center justify-center rounded-pill border border-cik-line bg-cik-surface px-3 font-semibold text-cik-text transition-colors hover:bg-cik-surface-2 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-cik-focus sm:h-9"
                  >
                    {declineLabel}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onAccept}
                  data-testid="cookie-accept-btn"
                  className="cik-caption-1 inline-flex h-8 shrink-0 items-center justify-center rounded-pill bg-cik-cta px-3 font-semibold text-cik-on-cta transition-opacity hover:opacity-95 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-cik-focus sm:h-9"
                >
                  {acceptLabel}
                </button>
              </div>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
