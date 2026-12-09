'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

const OFFLINE_PROBE_PATH = '/robots.txt';
const PROBE_TIMEOUT_MS = 3500;
export const SCROLLY_CACHE_NAME = 'scrolly-v20261126';

export function isFactShardUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl, 'https://scrolly.local');
    return parsed.pathname.startsWith('/data/facts/') && parsed.pathname.endsWith('.json');
  } catch {
    return false;
  }
}

/**
 * Checks whether at least one `/data/facts/*.json` shard is cached in the
 * active Scrolly Cache Storage bucket before claiming offline card readiness.
 */
export async function hasCachedFactShards(
  cacheName: string = SCROLLY_CACHE_NAME,
  cacheStorage?: CacheStorage,
): Promise<boolean> {
  const storage =
    cacheStorage ?? (typeof window !== 'undefined' && 'caches' in window ? window.caches : undefined);
  if (!storage) return false;
  try {
    const hasBucket =
      typeof storage.has === 'function' ? await storage.has(cacheName) : true;
    if (!hasBucket) return false;
    const cache = await storage.open(cacheName);
    const requests = await cache.keys();
    return requests.some((req) => isFactShardUrl(req.url));
  } catch {
    return false;
  }
}

export async function probeServerReachability(signal?: AbortSignal): Promise<boolean> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return true;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    await fetch(`${OFFLINE_PROBE_PATH}?ping=${Date.now()}`, {
      method: 'HEAD',
      cache: 'no-store',
      signal: controller.signal,
    });
    return true;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export interface VerifiedOfflineController {
  isOffline: boolean;
  isChecking: boolean;
  retry: () => Promise<boolean>;
}

/**
 * Verifies real offline status so false-negative `navigator.onLine === false`
 * reports on virtual/Windows network adapters never flash false offline UI.
 * Exposes a manual `retry` callback for user-initiated reconnection checks.
 */
export function useVerifiedOfflineController(): VerifiedOfflineController {
  const [isOffline, setIsOffline] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const activeControllerRef = useRef<AbortController | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const verify = useCallback(
    async (forceProbe = false): Promise<boolean> => {
      if (typeof window === 'undefined') return true;
      clearRetryTimer();

      if (!forceProbe && typeof navigator !== 'undefined' && navigator.onLine !== false) {
        activeControllerRef.current?.abort();
        if (mountedRef.current) {
          setIsOffline(false);
          setIsChecking(false);
        }
        return true;
      }

      activeControllerRef.current?.abort();
      const controller = new AbortController();
      activeControllerRef.current = controller;
      if (mountedRef.current) setIsChecking(true);

      const reachable = await probeServerReachability(controller.signal);
      if (!mountedRef.current || controller.signal.aborted) return reachable;

      setIsChecking(false);
      if (reachable) {
        setIsOffline(false);
      } else {
        setIsOffline(true);
        retryTimerRef.current = window.setTimeout(() => {
          void verify(false);
        }, 10000);
      }
      return reachable;
    },
    [clearRetryTimer],
  );

  useEffect(() => {
    mountedRef.current = true;
    if (typeof window === 'undefined') return;

    const handleCheck = () => {
      void verify(false);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void verify(false);
      }
    };

    void verify(false);
    window.addEventListener('online', handleCheck);
    window.addEventListener('offline', handleCheck);
    window.addEventListener('focus', handleCheck);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      mountedRef.current = false;
      clearRetryTimer();
      activeControllerRef.current?.abort();
      window.removeEventListener('online', handleCheck);
      window.removeEventListener('offline', handleCheck);
      window.removeEventListener('focus', handleCheck);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [clearRetryTimer, verify]);

  const retry = useCallback(() => verify(true), [verify]);

  return { isOffline, isChecking, retry };
}

/**
 * Verifies real offline status so false-negative `navigator.onLine === false`
 * reports on virtual/Windows network adapters never flash false offline UI.
 */
export function useVerifiedOfflineStatus(): boolean {
  return useVerifiedOfflineController().isOffline;
}
