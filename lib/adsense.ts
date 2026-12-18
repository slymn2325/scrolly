export const ADSENSE_CLIENT_ID =
  process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID?.trim() || 'ca-pub-1368005726792126';

export const ADS_ENABLED = process.env.NEXT_PUBLIC_ADS_ENABLED === 'true';

export const CONSENT_STORAGE_KEY = 'scrolly_consent_v2';
export const CONSENT_UPDATED_EVENT = 'scrolly-consent-updated';

const DISALLOWED_EXACT_PATHS = new Set([
  '/embed',
  '/studio',
  '/create',
  '/duello',
  '/en/duel',
  '/challenge',
  '/gunluk',
  '/en/daily',
  '/api',
  '/about',
  '/privacy',
  '/cookies',
  '/terms',
  '/contact',
  '/publishers',
  '/hakkimizda',
  '/gizlilik-politikasi',
  '/cerez-politikasi',
  '/kullanim-kosullari',
  '/iletisim',
]);

const DISALLOWED_PREFIXES = [
  '/embed/',
  '/studio/',
  '/create/',
  '/duello/',
  '/en/duel/',
  '/challenge/',
  '/gunluk/',
  '/en/daily/',
  '/api/',
] as const;

/**
 * Returns false on utility, creator, embed, duel, challenge, legal, and API routes
 * so AdSense scripts and units only load on substantive editorial content pages.
 */
export function isAdEligiblePathname(rawPathname: string | null | undefined): boolean {
  if (!rawPathname) return false;
  const withoutHash = rawPathname.split('#')[0] || '';
  const withoutQuery = withoutHash.split('?')[0] || '';
  const trimmed = withoutQuery.trim().toLowerCase();
  if (!trimmed || !trimmed.startsWith('/')) return false;
  const normalized = trimmed.length > 1 ? trimmed.replace(/\/+$/, '') : '/';

  if (DISALLOWED_EXACT_PATHS.has(normalized)) {
    return false;
  }
  return !DISALLOWED_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

export function hasAdConsent(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(CONSENT_STORAGE_KEY) === 'granted';
  } catch {
    return false;
  }
}

export function subscribeAdConsent(listener: (granted: boolean) => void): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  const notify = () => {
    listener(hasAdConsent());
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === CONSENT_STORAGE_KEY) {
      notify();
    }
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(CONSENT_UPDATED_EVENT, notify);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(CONSENT_UPDATED_EVENT, notify);
  };
}
