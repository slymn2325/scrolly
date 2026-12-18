'use client';

import { useEffect } from 'react';
import {
  ADS_ENABLED,
  ADSENSE_CLIENT_ID,
  hasAdConsent,
  isAdEligiblePathname,
  subscribeAdConsent,
} from '@/lib/adsense';

const ADSENSE_SRC = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(
  ADSENSE_CLIENT_ID
)}`;

function injectAdSense(): void {
  if (!ADS_ENABLED || document.getElementById('google-adsense-script')) return;
  if (!hasAdConsent() || !isAdEligiblePathname(window.location.pathname)) return;
  const script = document.createElement('script');
  script.id = 'google-adsense-script';
  script.async = true;
  script.crossOrigin = 'anonymous';
  script.src = ADSENSE_SRC;
  document.body.appendChild(script);
}

/** Loads AdSense only when enabled, consented, on eligible content routes, during idle time. */
export default function DeferredAdSense() {
  useEffect(() => {
    if (!ADS_ENABLED || typeof window === 'undefined') return;
    let idleId = 0;
    let timerId = 0;
    let scheduled = false;

    const schedule = () => {
      if (scheduled || !hasAdConsent() || !isAdEligiblePathname(window.location.pathname)) return;
      scheduled = true;
      if (typeof window.requestIdleCallback === 'function') {
        idleId = window.requestIdleCallback(() => injectAdSense(), { timeout: 2500 });
      } else {
        timerId = window.setTimeout(injectAdSense, 1);
      }
    };

    if (document.readyState === 'complete') schedule();
    else window.addEventListener('load', schedule, { once: true });
    const unsubscribeConsent = subscribeAdConsent(() => {
      schedule();
    });

    return () => {
      window.removeEventListener('load', schedule);
      unsubscribeConsent();
      if (idleId && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId);
      }
      if (timerId) window.clearTimeout(timerId);
    };
  }, []);
  return null;
}
