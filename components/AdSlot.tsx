'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { Language } from '@/i18n/translations';

export const ADS_ENABLED = process.env.NEXT_PUBLIC_ADS_ENABLED === 'true';

const DEFAULT_ADSENSE_CLIENT_ID = 'ca-pub-1368005726792126';
const CONSENT_STORAGE_KEY = 'scrolly_consent_v2';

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
 * CLS-0 AdSense container controlled by `NEXT_PUBLIC_ADS_ENABLED` (default `false`).
 * Reserves fixed vertical height and displays an explicit "Reklam" / "Advertisement" badge.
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

  const clientId =
    process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID?.trim() || DEFAULT_ADSENSE_CLIENT_ID;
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
    const readConsent = () => {
      try {
        setConsentGranted(window.localStorage.getItem(CONSENT_STORAGE_KEY) === 'granted');
      } catch {
        setConsentGranted(false);
      }
    };
    readConsent();

    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('storage', readConsent);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('storage', readConsent);
    };
  }, []);

  useEffect(() => {
    if (!ADS_ENABLED || !resolvedSlotId || !isOnline || !consentGranted) return;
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

    const pushKey = `${variant}:${clientId}:${resolvedSlotId}`;
    if (pushedKeyRef.current !== pushKey) {
      pushedKeyRef.current = pushKey;
      try {
        (window.adsbygoogle = window.adsbygoogle || []).push({});
      } catch {
        setAdStatus('failed');
      }
    }

    return () => observer.disconnect();
  }, [variant, clientId, resolvedSlotId, isOnline, consentGranted]);

  if (!ADS_ENABLED) {
    return null;
  }

  const isInFeed = variant === 'in-feed';
  const minContainerHeight = isInFeed ? 'min-h-[280px]' : 'min-h-[120px]';
  const insMinHeight = isInFeed ? '250px' : '90px';
  const adLabel = lang === 'tr' ? 'Reklam' : 'Advertisement';
  const placeholderHint =
    lang === 'tr' ? 'Sponsorlu içerik alanı' : 'Sponsored placement';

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

      {resolvedSlotId && isOnline && consentGranted && adStatus !== 'failed' ? (
        <ins
          ref={insRef}
          className="adsbygoogle block w-full overflow-hidden rounded-xl"
          style={{ display: 'block', width: '100%', minHeight: insMinHeight }}
          data-ad-client={clientId}
          data-ad-slot={resolvedSlotId}
          data-ad-format={isInFeed ? 'auto' : 'horizontal'}
          data-full-width-responsive="true"
        />
      ) : (
        <div
          aria-hidden="true"
          style={{ minHeight: insMinHeight }}
          className="flex w-full items-center justify-center rounded-xl border border-dashed border-cik-line bg-cik-surface-2 px-4 text-center text-xs font-semibold text-cik-text-3"
        >
          {placeholderHint}
        </div>
      )}
    </aside>
  );
}
