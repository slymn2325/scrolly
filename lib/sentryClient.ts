'use client';

import * as Sentry from '@sentry/nextjs';
import { anonymizeDeviceId } from '@/lib/sentryScrub';

const DEVICE_ID_STORAGE_KEY = 'scrolly_device_id';

function readStoredDeviceIdSafe(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

function detectClientLanguage(explicitLang?: string): string {
  if (explicitLang && explicitLang.trim()) {
    return explicitLang.trim().toLowerCase();
  }
  if (typeof window !== 'undefined') {
    const pathname = window.location.pathname || '/';
    if (pathname === '/en' || pathname.startsWith('/en/')) {
      return 'en';
    }
  }
  if (typeof document !== 'undefined' && document.documentElement?.lang) {
    return document.documentElement.lang.trim().toLowerCase() || 'tr';
  }
  return 'tr';
}

export function captureClientException(
  error: unknown,
  options: {
    boundary: string;
    lang?: string;
    route?: string;
    digest?: string;
  }
): void {
  try {
    const route =
      options.route ??
      (typeof window !== 'undefined' ? window.location.pathname || '/' : 'unknown');
    const language = detectClientLanguage(options.lang);
    const anonDeviceId = anonymizeDeviceId(readStoredDeviceIdSafe());
    const normalizedError =
      error instanceof Error ? error : new Error(String(error || 'Unknown client error'));

    Sentry.withScope((scope) => {
      scope.setTag('route', route);
      scope.setTag('language', language);
      scope.setTag('device_id', anonDeviceId);
      scope.setTag('error_boundary', options.boundary);
      scope.setUser({ id: anonDeviceId });
      if (options.digest) {
        scope.setExtra('errorDigest', options.digest);
      }
      Sentry.captureException(normalizedError);
    });
  } catch {
    // Never let telemetry reporting crash an error boundary
  }
}
