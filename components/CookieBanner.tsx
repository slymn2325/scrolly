'use client';

import React, { useEffect, useLayoutEffect, useState } from 'react';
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
 * One-line strip sitting on the dock. Accept grants consent through the
 * existing callback. Settings only reveals the already-wired decline action.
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
  const [showChoices, setShowChoices] = useState(false);
  const [dockBottomPx, setDockBottomPx] = useState<number | null>(null);
  const acceptLabel = lang === 'tr' ? 'Kabul et' : 'Accept';
  const settingsLabel = lang === 'tr' ? 'Ayarlar' : 'Settings';
  const declineLabel = lang === 'tr' ? 'Reddet' : 'Decline';

  useEffect(() => {
    if (!visible) {
      setShowChoices(false);
      delete document.documentElement.dataset.cikCookie;
      return;
    }
    document.documentElement.dataset.cikCookie = 'open';
    return () => {
      delete document.documentElement.dataset.cikCookie;
    };
  }, [visible]);

  useLayoutEffect(() => {
    if (!visible) return;
    let frame = 0;
    const place = () => {
      frame = 0;
      const view = window.innerHeight;
      const dock = document.querySelector('[data-testid="ios-floating-dock"]');
      const dockRect = dock?.getBoundingClientRect();
      const hasVisibleDock = Boolean(dockRect && dockRect.height > 0 && dockRect.top > 0);
      const next = hasVisibleDock
        ? Math.max(16, Math.round(view - (dockRect!.top - 8)))
        : null;
      setDockBottomPx((prev) => (prev === next ? prev : next));
    };
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(place);
    };
    place();
    const feed = document.querySelector('[data-testid="tiktok-feed-container"]');
    feed?.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      feed?.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [visible]);

  return (
    <AnimatePresence>
      {visible && (
        <div
          className="pointer-events-none fixed inset-x-0 bottom-5 z-dock px-4 lg:inset-x-auto lg:bottom-6 lg:right-6 lg:px-0"
          style={dockBottomPx !== null ? { bottom: `${dockBottomPx}px` } : undefined}
        >
          <motion.aside
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
            transition={motionTiming.reducedFade}
            aria-label={lang === 'tr' ? 'Çerez bildirimi' : 'Cookie notice'}
            data-testid="cookie-banner"
            className="material-thick pointer-events-auto mx-auto flex min-h-11 w-full max-w-lg flex-wrap items-center gap-2 rounded-pill px-3 py-1.5 shadow-e1 sm:flex-nowrap lg:mx-0 lg:w-[304px] lg:max-w-[calc(100vw-3rem)] lg:flex-col lg:items-stretch lg:gap-2.5 lg:rounded-cik-lg lg:p-3.5 lg:shadow-e3"
          >
            <p className="cik-caption-1 min-w-0 flex-1 truncate pl-1 text-cik-text lg:flex-none lg:overflow-visible lg:whitespace-normal lg:text-pretty lg:pl-0 lg:leading-snug">
              {t.cookieText}
            </p>
            <div className="flex shrink-0 items-center gap-1.5 lg:w-full lg:justify-between">
              <Link
                href={lang === 'en' ? '/privacy?lang=en' : '/privacy'}
                data-testid="cookie-privacy-link"
                className="cik-caption-1 inline-flex h-11 shrink-0 items-center px-1.5 text-cik-text-2 underline lg:px-1"
              >
                {lang === 'tr' ? 'Gizlilik' : 'Privacy'}
              </Link>
              <div className="flex shrink-0 items-center gap-1.5">
                {showChoices && onDecline ? (
                  <button
                    type="button"
                    onClick={onDecline}
                    data-testid="cookie-decline-btn"
                    className="cik-caption-1 inline-flex h-11 shrink-0 items-center rounded-pill px-3 text-cik-cta"
                  >
                    {declineLabel}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowChoices(true)}
                    data-testid="cookie-settings-btn"
                    className="cik-caption-1 inline-flex h-11 shrink-0 items-center rounded-pill px-3 text-cik-cta"
                  >
                    {settingsLabel}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onAccept}
                  data-testid="cookie-accept-btn"
                  className="cik-caption-1 inline-flex h-11 shrink-0 items-center rounded-pill bg-cik-cta px-3.5 text-cik-on-cta"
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
