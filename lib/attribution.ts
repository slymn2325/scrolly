export const ATTRIBUTION_COOKIE_NAME = 'scrolly_attr';
export const ATTRIBUTION_STORAGE_KEY = 'scrolly_first_touch_attr_v1';
export const ATTRIBUTION_COOKIE_MAX_AGE = 60 * 60 * 24 * 30; // 30 days
export const ATTRIBUTION_MAX_COOKIE_BYTES = 512;

export interface FirstTouchAttribution {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_content?: string;
  utm_term?: string;
  landing_path?: string;
  referrer_host?: string;
  challenge?: string;
  duel?: string;
  league?: string;
  ref?: string;
}

export interface DbAttributionFields {
  acquisitionSource: string | null;
  acquisitionMedium: string | null;
  acquisitionCampaign: string | null;
  acquisitionRef: string | null;
  landingPath: string | null;
  referrerHost: string | null;
  firstTouchAttribution: FirstTouchAttribution | null;
}

const SELF_HOSTS = new Set<string>([
  'scrolly.live',
  'www.scrolly.live',
  'localhost',
  '127.0.0.1',
  '::1',
]);

const SAFE_CODE_RE = /^[A-Za-z0-9_-]{1,40}$/;

function stripControlChars(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    const ch = raw[i];
    if (code < 32 || code === 127 || ch === '<' || ch === '>') continue;
    out += ch;
  }
  return out;
}

function cleanText(raw: unknown, maxLen: number, lowercase = false): string | undefined {
  if (typeof raw !== 'string') return undefined;
  let value = stripControlChars(raw).trim();
  if (!value) return undefined;
  if (lowercase) value = value.toLowerCase();
  if (value.length > maxLen) value = value.slice(0, maxLen);
  return value || undefined;
}

function cleanCode(raw: unknown, maxLen = 40, uppercase = false): string | undefined {
  const base = cleanText(raw, maxLen, false);
  if (!base) return undefined;
  const candidate = uppercase ? base.toUpperCase() : base;
  if (!SAFE_CODE_RE.test(candidate)) return undefined;
  return candidate;
}

export function sanitizeLandingPath(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  let value = stripControlChars(raw).trim();
  if (!value) return undefined;
  const qIdx = value.indexOf('?');
  if (qIdx >= 0) value = value.slice(0, qIdx);
  const hIdx = value.indexOf('#');
  if (hIdx >= 0) value = value.slice(0, hIdx);
  if (!value.startsWith('/')) {
    if (/^https?:\/\//i.test(value)) {
      try {
        value = new URL(value).pathname;
      } catch {
        return undefined;
      }
    } else {
      value = `/${value}`;
    }
  }
  value = value.replace(/\/{2,}/g, '/').slice(0, 160);
  return value || '/';
}

/**
 * Extract only the hostname from a referrer URL so no path or query-string PII
 * is ever stored in the attribution cookie or PostgreSQL.
 */
export function sanitizeReferrerHost(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = stripControlChars(raw).trim();
  if (!trimmed) return undefined;

  let hostname = '';
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      hostname = new URL(trimmed).hostname.toLowerCase();
    } catch {
      return undefined;
    }
  } else {
    // Allow bare hostname input (e.g. from already-sanitized cookie/JSON)
    const stripped = trimmed.split(/[/?#]/)[0]?.split(':')[0]?.toLowerCase() ?? '';
    if (/^[a-z0-9.-]{1,120}$/.test(stripped) && stripped.includes('.')) {
      hostname = stripped;
    }
  }

  hostname = hostname.replace(/\.+$/, '').slice(0, 120);
  if (!hostname || SELF_HOSTS.has(hostname)) return undefined;
  return hostname;
}

export function sanitizeAttribution(raw: unknown): FirstTouchAttribution | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const out: FirstTouchAttribution = {};
  const utmSource = cleanText(obj.utm_source, 64, true);
  const utmMedium = cleanText(obj.utm_medium, 64, true);
  const utmCampaign = cleanText(obj.utm_campaign, 80, true);
  const utmContent = cleanText(obj.utm_content, 80, false);
  const utmTerm = cleanText(obj.utm_term, 80, false);
  const landingPath = sanitizeLandingPath(obj.landing_path);
  const referrerHost = sanitizeReferrerHost(obj.referrer_host);
  const challenge = cleanCode(obj.challenge, 16, true);
  const duel = cleanCode(obj.duel, 16, true);
  const league = cleanCode(obj.league, 32, true);
  const ref = cleanCode(obj.ref, 40, false);

  if (utmSource) out.utm_source = utmSource;
  if (utmMedium) out.utm_medium = utmMedium;
  if (utmCampaign) out.utm_campaign = utmCampaign;
  if (utmContent) out.utm_content = utmContent;
  if (utmTerm) out.utm_term = utmTerm;
  if (landingPath) out.landing_path = landingPath;
  if (referrerHost) out.referrer_host = referrerHost;
  if (challenge) out.challenge = challenge;
  if (duel) out.duel = duel;
  if (league) out.league = league;
  if (ref) out.ref = ref;

  return Object.keys(out).length > 0 ? out : null;
}

export function extractAttributionFromUrlAndHeaders(
  urlInput: URL | string,
  refererHeader?: string | null
): FirstTouchAttribution | null {
  let url: URL;
  try {
    url = typeof urlInput === 'string' ? new URL(urlInput, 'https://scrolly.live') : urlInput;
  } catch {
    return null;
  }

  const sp = url.searchParams;
  const pathname = url.pathname || '/';

  const challengePathMatch = /^\/(?:en\/)?challenge\/([A-Za-z0-9]{6,8})\/?$/i.exec(pathname);
  const duelPathMatch = /^\/(?:duello|en\/duel)\/([A-Za-z0-9_-]{4,16})\/?$/i.exec(pathname);
  const leaguePathMatch = /^\/(?:en\/)?(?:league|lig)\/([A-Za-z0-9_-]{4,32})\/?$/i.exec(pathname);

  const challenge =
    sp.get('challenge') ?? sp.get('c') ?? challengePathMatch?.[1] ?? undefined;
  const duel =
    sp.get('duel') ?? sp.get('room') ?? duelPathMatch?.[1] ?? undefined;
  const league =
    sp.get('league') ?? sp.get('lig') ?? leaguePathMatch?.[1] ?? undefined;
  const ref = sp.get('ref') ?? sp.get('invite') ?? undefined;

  return sanitizeAttribution({
    utm_source: sp.get('utm_source') ?? undefined,
    utm_medium: sp.get('utm_medium') ?? undefined,
    utm_campaign: sp.get('utm_campaign') ?? undefined,
    utm_content: sp.get('utm_content') ?? undefined,
    utm_term: sp.get('utm_term') ?? undefined,
    landing_path: pathname,
    referrer_host: refererHeader ?? undefined,
    challenge,
    duel,
    league,
    ref,
  });
}

function utf8ByteLength(str: string): number {
  return new TextEncoder().encode(str).length;
}

function encodeBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64Url(input: string): string | null {
  try {
    const padded = input.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    const binary = atob(padded + '='.repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

/**
 * Encode attribution into a compact, cookie-safe base64url value guaranteed to be <= 512 bytes.
 */
export function serializeAttributionCookie(attr: FirstTouchAttribution | null): string | null {
  const clean = sanitizeAttribution(attr);
  if (!clean) return null;

  const working: FirstTouchAttribution = { ...clean };
  const encode = (obj: FirstTouchAttribution): string => encodeBase64Url(JSON.stringify(obj));

  let encoded = encode(working);
  if (utf8ByteLength(encoded) <= ATTRIBUTION_MAX_COOKIE_BYTES) {
    return encoded;
  }

  // Progressively trim lower-priority fields to stay strictly within 512 bytes
  const trimOrder: Array<keyof FirstTouchAttribution> = [
    'utm_term',
    'utm_content',
    'ref',
    'utm_campaign',
    'referrer_host',
  ];
  for (const key of trimOrder) {
    if (working[key] !== undefined) {
      delete working[key];
      encoded = encode(working);
      if (utf8ByteLength(encoded) <= ATTRIBUTION_MAX_COOKIE_BYTES) {
        return encoded;
      }
    }
  }

  if (working.landing_path && working.landing_path.length > 48) {
    working.landing_path = working.landing_path.slice(0, 48);
    encoded = encode(working);
    if (utf8ByteLength(encoded) <= ATTRIBUTION_MAX_COOKIE_BYTES) {
      return encoded;
    }
  }

  // Last resort: keep only core source/medium/landing_path
  const minimal: FirstTouchAttribution = {};
  if (working.utm_source) minimal.utm_source = working.utm_source.slice(0, 32);
  if (working.utm_medium) minimal.utm_medium = working.utm_medium.slice(0, 32);
  if (working.landing_path) minimal.landing_path = working.landing_path.slice(0, 32);
  encoded = encode(minimal);
  return utf8ByteLength(encoded) <= ATTRIBUTION_MAX_COOKIE_BYTES ? encoded : null;
}

export function parseAttributionCookie(raw: string | null | undefined): FirstTouchAttribution | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || utf8ByteLength(trimmed) > ATTRIBUTION_MAX_COOKIE_BYTES * 2) return null;

  // Support compact base64url format (default) as well as percent-encoded JSON
  if (/^[A-Za-z0-9_-]+$/.test(trimmed)) {
    const decoded = decodeBase64Url(trimmed);
    if (decoded) {
      try {
        return sanitizeAttribution(JSON.parse(decoded));
      } catch {
        // Fall through
      }
    }
  }

  try {
    const decoded = decodeURIComponent(trimmed);
    const parsed = JSON.parse(decoded) as unknown;
    return sanitizeAttribution(parsed);
  } catch {
    return null;
  }
}

export function readAttributionCookieFromHeader(
  cookieHeader: string | null | undefined
): FirstTouchAttribution | null {
  if (!cookieHeader) return null;
  const prefix = `${ATTRIBUTION_COOKIE_NAME}=`;
  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return parseAttributionCookie(trimmed.slice(prefix.length));
    }
  }
  return null;
}

export function resolveRequestAttribution(
  request: Request,
  bodyAttribution?: unknown
): FirstTouchAttribution | null {
  const fromCookie = readAttributionCookieFromHeader(request.headers.get('cookie'));
  if (fromCookie) return fromCookie;
  return sanitizeAttribution(bodyAttribution);
}

export function toDbAttributionFields(
  attr: FirstTouchAttribution | null | undefined
): DbAttributionFields {
  const clean = sanitizeAttribution(attr);
  if (!clean) {
    return {
      acquisitionSource: null,
      acquisitionMedium: null,
      acquisitionCampaign: null,
      acquisitionRef: null,
      landingPath: null,
      referrerHost: null,
      firstTouchAttribution: null,
    };
  }

  const acquisitionSource =
    clean.utm_source ??
    (clean.challenge
      ? 'challenge'
      : clean.duel
        ? 'duel'
        : clean.league
          ? 'league'
          : clean.referrer_host
            ? clean.referrer_host
            : 'direct');

  const acquisitionMedium =
    clean.utm_medium ??
    (clean.challenge || clean.duel || clean.league
      ? 'viral'
      : clean.referrer_host
        ? 'referral'
        : 'none');

  const acquisitionCampaign = clean.utm_campaign ?? null;
  const acquisitionRef =
    clean.challenge ?? clean.duel ?? clean.league ?? clean.ref ?? null;

  return {
    acquisitionSource: acquisitionSource.slice(0, 64),
    acquisitionMedium: acquisitionMedium.slice(0, 64),
    acquisitionCampaign: acquisitionCampaign ? acquisitionCampaign.slice(0, 80) : null,
    acquisitionRef: acquisitionRef ? acquisitionRef.slice(0, 40) : null,
    landingPath: clean.landing_path ? clean.landing_path.slice(0, 160) : null,
    referrerHost: clean.referrer_host ? clean.referrer_host.slice(0, 120) : null,
    firstTouchAttribution: clean,
  };
}
