'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { WifiOff, X } from 'lucide-react';
import { type Language, translations } from '@/i18n/translations';
import { motionTiming } from '@/lib/motion';
import {
  hasCachedFactShards,
  SCROLLY_CACHE_NAME,
  useVerifiedOfflineController,
} from '@/utils/networkStatus';

interface OfflineManagerProps {
  lang: Language;
}

const PREFETCH_FACT_SHARDS = [
  '/data/facts/space.json',
  '/data/facts/nature.json',
  '/data/facts/human_body.json',
  '/data/facts/history.json',
  '/data/facts/science.json',
  '/data/facts/records.json',
  '/data/facts/statistics.json',
  '/data/facts/facts.json',
];

export default function OfflineManager({ lang }: OfflineManagerProps) {
  const { isOffline, isChecking, retry } = useVerifiedOfflineController();
  const [dismissed, setDismissed] = useState(false);
  const [hasCachedShards, setHasCachedShards] = useState<boolean>(false);
  const reduced = useReducedMotion() === true;
  const t = translations[lang];

  const refreshCacheReadiness = useCallback(async () => {
    const cached = await hasCachedFactShards(SCROLLY_CACHE_NAME);
    setHasCachedShards(cached);
    return cached;
  }, []);

  useEffect(() => {
    setDismissed(false);
    if (isOffline) {
      void refreshCacheReadiness();
    }
  }, [isOffline, refreshCacheReadiness]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    if ('caches' in window) {
      caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((k) => k !== SCROLLY_CACHE_NAME)
              .map((oldKey) => caches.delete(oldKey)),
          ),
        )
        .catch(() => {});
    }

    let handleControllerChange: (() => void) | null = null;
    if ('serviceWorker' in navigator) {
      const hadController = Boolean(navigator.serviceWorker.controller);
      let isRefreshing = false;
      const reloadGuardKey = 'scrolly_sw_reloaded_v20261126';

      handleControllerChange = () => {
        if (!hadController || isRefreshing) return;
        isRefreshing = true;
        try {
          if (window.sessionStorage.getItem(reloadGuardKey) === '1') {
            return;
          }
          window.sessionStorage.setItem(reloadGuardKey, '1');
        } catch {
          // Ignore sessionStorage restrictions
        }
        window.location.reload();
      };

      navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);

      navigator.serviceWorker
        .register('/sw.js')
        .then((reg) => {
          reg.update().catch(() => {});
        })
        .catch(() => {
          // Ignore registration errors in unsupported contexts
        });
    }

    const isStandalonePwa =
      (typeof window.matchMedia === 'function' &&
        window.matchMedia('(display-mode: standalone)').matches) ||
      (window.navigator as { standalone?: boolean }).standalone === true;

    const prefetchAll = () => {
      if (!isStandalonePwa) return;
      PREFETCH_FACT_SHARDS.forEach((url) => {
        fetch(url, { priority: 'low' } as RequestInit).catch(() => {});
      });
    };

    const winWithIdle = window as Window & {
      requestIdleCallback?: (cb: () => void) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    let idleId: number | undefined;
    let fallbackTimer: ReturnType<typeof setTimeout> | undefined;

    if (isStandalonePwa) {
      if (typeof winWithIdle.requestIdleCallback === 'function') {
        idleId = winWithIdle.requestIdleCallback(prefetchAll);
      } else {
        fallbackTimer = setTimeout(prefetchAll, 1500);
      }
    }

    return () => {
      if (handleControllerChange && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      }
      if (idleId !== undefined && typeof winWithIdle.cancelIdleCallback === 'function') {
        winWithIdle.cancelIdleCallback(idleId);
      }
      if (fallbackTimer) {
        clearTimeout(fallbackTimer);
      }
    };
  }, []);

  const handleRetry = useCallback(async () => {
    const reachable = await retry();
    if (!reachable) {
      await refreshCacheReadiness();
    }
  }, [retry, refreshCacheReadiness]);

  const statusText = hasCachedShards ? t.offlineReadyBanner : t.offlineLimitedBanner;

  return (
    <AnimatePresence>
      {isOffline && !dismissed ? (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+64px)] z-toast mx-auto flex w-full max-w-md justify-center px-4 lg:top-4"
        >
          <motion.div
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={motionTiming.reducedFade}
            data-testid="offline-mode-banner"
            data-cache-ready={hasCachedShards ? 'true' : 'false'}
            className="pointer-events-auto"
          >
            <div className="material-thick inline-flex items-center gap-2.5 rounded-pill border border-cik-line bg-cik-surface/90 py-1.5 pl-3.5 pr-2 text-cik-text shadow-e2 backdrop-blur-md">
              <WifiOff
                className="h-3.5 w-3.5 shrink-0 text-amber-500"
                strokeWidth={2.2}
                aria-hidden="true"
              />
              <span
                data-testid="offline-banner-text"
                className="cik-caption-1 font-medium text-cik-text-2"
              >
                {statusText}
              </span>
              <span aria-hidden="true" className="h-3 w-px shrink-0 bg-cik-line" />
              <button
                type="button"
                onClick={() => void handleRetry()}
                disabled={isChecking}
                data-testid="offline-banner-retry-btn"
                className="cik-caption-1 inline-flex min-h-8 items-center rounded-pill px-1.5 font-semibold text-cik-cta transition-colors hover:opacity-80 disabled:opacity-50"
              >
                {t.offlineRetryBtn}
              </button>
              <button
                type="button"
                onClick={() => setDismissed(true)}
                aria-label={t.offlineDismissLabel}
                data-testid="offline-banner-close-btn"
                className="inline-flex h-8 w-8 items-center justify-center rounded-pill text-cik-text-3 transition-colors hover:bg-cik-surface-2 hover:text-cik-text"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
