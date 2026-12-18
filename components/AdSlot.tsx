'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { Language } from '@/i18n/translations';
import {
  ADS_ENABLED,
  ADSENSE_CLIENT_ID,
  hasAdConsent,
  isAdEligiblePathname,
  subscribeAdConsent,
} from '@/lib/adsense';

export { ADS_ENABLED };

declare global {
  interface Window {
    adsbygoogle?: Array<Record<string, unknown>>;
  }
}

export interface AdSlotProps {
  variant: 'in-feed' | 'result-banner';
  lang?: Language;
  slotId?: string;
  className?: string;
}

/**
 * CLS-safe AdSense container controlled by `NEXT_PUBLIC_ADS_ENABLED` (default `false`),
 * user consent, route eligibility, and live slot fill state. Never renders fake ad placeholders.
 */
export default function AdSlot({
  variant,
  lang = 'tr',
  slotId,
  className = '',
}: AdSlotProps) {
  const insRef = useRef<HTMLModElement | null>(null);
  const pushedKeyRef = useRef<string | null>(null);
  const [adStatus, setAdStatus] = useState<'idle' | 'filled' | 'unfilled' | 'failed'>('idle');
  const [isOnline, setIsOnline] = useState(true);
  const [consentGranted, setConsentGranted] = useState(false);
  const [isEligiblePath, setIsEligiblePath] = useState(false);

  const resolvedSlotId =
    slotId?.trim() ||
    (variant === 'in-feed'
      ? process.env.NEXT_PUBLIC_ADSENSE_INFEED_SLOT_ID?.trim() ||
        process.env.NEXT_PUBLIC_ADSENSE_SLOT_ID?.trim()
      : process.env.NEXT_PUBLIC_ADSENSE_RESULT_SLOT_ID?.trim() ||
        process.env.NEXT_PUBLIC_ADSENSE_STICKY_SLOT_ID?.trim()) ||
    '';

  useEffect(() => {
    if (!ADS_ENABLED || typeof window === 'undefined') return;
    setIsOnline(navigator.onLine);
    setConsentGranted(hasAdConsent());
    setIsEligiblePath(isAdEligiblePathname(window.location.pathname));

    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    const unsubscribeConsent = subscribeAdConsent(setConsentGranted);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      unsubscribeConsent();
    };
  }, []);

  const canRenderSlot =
    ADS_ENABLED &&
    Boolean(resolvedSlotId) &&
    isOnline &&
    consentGranted &&
    isEligiblePath &&
    adStatus !== 'unfilled' &&
    adStatus !== 'failed';

  useEffect(() => {
    if (!canRenderSlot) return;
    const insEl = insRef.current;
    if (!insEl) return;

    const syncStatus = () => {
      const attr = insEl.getAttribute('data-ad-status');
      if (attr === 'filled') setAdStatus('filled');
      else if (attr === 'unfilled') setAdStatus('unfilled');
    };
    syncStatus();

    const observer = new MutationObserver(syncStatus);
    observer.observe(insEl, { attributes: true, attributeFilter: ['data-ad-status'] });

    const pushKey = `${variant}:${ADSENSE_CLIENT_ID}:${resolvedSlotId}`;
    if (pushedKeyRef.current !== pushKey) {
      pushedKeyRef.current = pushKey;
      try {
        (window.adsbygoogle = window.adsbygoogle || []).push({});
      } catch {
        setAdStatus('failed');
      }
    }

    return () => observer.disconnect();
  }, [canRenderSlot, variant, resolvedSlotId]);

  if (!canRenderSlot) {
    return null;
  }

  const isInFeed = variant === 'in-feed';
  const minContainerHeight = isInFeed ? 'min-h-[280px]' : 'min-h-[120px]';
  const insMinHeight = isInFeed ? '250px' : '90px';
  const adLabel = lang === 'tr' ? 'Reklam' : 'Advertisement';

  return (
    <aside
      role="complementary"
      aria-label={adLabel}
      data-testid={`ad-slot-${variant}`}
      data-ad-variant={variant}
      data-ad-status={adStatus}
      className={`w-full overflow-hidden rounded-2xl border border-cik-line bg-cik-surface p-3 shadow-e1 ${minContainerHeight} ${className}`}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="cik-caption-2 inline-flex items-center rounded-pill border border-cik-line bg-cik-surface-2 px-2.5 py-0.5 font-extrabold uppercase tracking-wider text-cik-text-2">
          {adLabel}
        </span>
        <span className="cik-caption-2 text-cik-text-3">Google AdSense</span>
      </div>

      <ins
        ref={insRef}
        className="adsbygoogle block w-full overflow-hidden rounded-xl"
        style={{ display: 'block', width: '100%', minHeight: insMinHeight }}
        data-ad-client={ADSENSE_CLIENT_ID}
        data-ad-slot={resolvedSlotId}
        data-ad-format={isInFeed ? 'auto' : 'horizontal'}
        data-full-width-responsive="true"
      />
    </aside>
  );
}
