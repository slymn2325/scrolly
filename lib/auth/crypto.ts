import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE_NAME = 'scrolly_session';
export const PENDING_MERGE_COOKIE_NAME = 'scrolly_pending_merge';
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days
export const OTP_TTL_SECONDS = 480; // 8 minutes
export const PENDING_MERGE_TTL_SECONDS = OTP_TTL_SECONDS; // 8 minutes (matches OTP flow window)
export const OTP_COOLDOWN_SECONDS = 60;
export const OTP_HOURLY_EMAIL_LIMIT = 5;
export const OTP_HOURLY_IP_LIMIT = 12;
export const OTP_MAX_ATTEMPTS = 5;

const EMAIL_FORMAT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

let weakPepperWarned = false;

export function getOtpPepper(): string {
  const secret =
    process.env.AUTH_SECRET?.trim() || process.env.SESSION_SECRET?.trim() || '';
  if (secret) {
    if (process.env.NODE_ENV === 'production' && secret.length < 32 && !weakPepperWarned) {
      weakPepperWarned = true;
      console.error(
        '[lib/auth/crypto] AUTH_SECRET/SESSION_SECRET is shorter than 32 characters in production.'
      );
    }
    return secret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'AUTH_SECRET (or SESSION_SECRET) must be set in production — refusing insecure OTP/session pepper.'
    );
  }
  return 'scrolly-dev-otp-pepper';
}

export function normalizeEmail(raw: unknown): string {
  return String(raw || '').trim().toLowerCase();
}

export function canonicalizeEmail(raw: unknown): string {
  const normalized = normalizeEmail(raw);
  if (!normalized.includes('@')) return normalized;
  const [localRaw, domainRaw] = normalized.split('@');
  const domain = domainRaw === 'googlemail.com' ? 'gmail.com' : domainRaw;
  let local = localRaw.split('+')[0] || localRaw;
  if (domain === 'gmail.com') {
    local = local.replace(/\./g, '');
  }
  return `${local}@${domain}`;
}

export function isValidEmailFormat(email: string): boolean {
  return email.length >= 5 && email.length <= 254 && EMAIL_FORMAT_REGEX.test(email);
}

export function generateOtpCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashOtpCode(email: string, code: string): string {
  return createHash('sha256')
    .update(`${getOtpPepper()}:otp:${email}:${code}`)
    .digest('hex');
}

export function hashSessionToken(rawToken: string): string {
  return createHash('sha256')
    .update(`${getOtpPepper()}:session:${rawToken}`)
    .digest('hex');
}

export function hashClientIp(ip: string): string {
  return createHash('sha256')
    .update(`${getOtpPepper()}:ip:${ip || 'unknown'}`)
    .digest('hex');
}

export function timingSafeHexMatch(expectedHex: string, actualHex: string): boolean {
  try {
    const a = Buffer.from(expectedHex, 'hex');
    const b = Buffer.from(actualHex, 'hex');
    if (a.length === 0 || a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function signSessionToken(rawToken: string): string {
  const sig = createHmac('sha256', getOtpPepper())
    .update(`session-cookie:${rawToken}`)
    .digest('base64url');
  return `${rawToken}.${sig}`;
}

export function unsignSessionToken(cookieValue: string): string | null {
  const raw = String(cookieValue || '').trim();
  const dot = raw.lastIndexOf('.');
  if (dot <= 0) return null;
  const token = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  if (!token || !sig) return null;
  const expected = createHmac('sha256', getOtpPepper())
    .update(`session-cookie:${token}`)
    .digest('base64url');
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }
  return token;
}

export function shouldUseSecureCookie(request?: Request): boolean {
  if (process.env.NODE_ENV !== 'production') return false;
  if (!request) return true;
  const forwardedProto = request.headers
    .get('x-forwarded-proto')
    ?.split(',')[0]
    ?.trim()
    .toLowerCase();
  if (forwardedProto !== 'https') {
    const hostHeader = (request.headers.get('host') || '').split(',')[0]?.trim().toLowerCase() || '';
    const hostWithoutPort = hostHeader.replace(/:\d+$/, '');
    if (hostWithoutPort === 'localhost' || hostWithoutPort === '127.0.0.1') {
      return false;
    }
    try {
      const parsed = new URL(request.url);
      if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
        return false;
      }
    } catch {
      // Fallback to secure in production
    }
  }
  return true;
}

export function readSessionCookieFromRequest(request: Request): string | null {
  const cookieHeader = request.headers.get('cookie');
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  const prefix = `${SESSION_COOKIE_NAME}=`;
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      let raw = trimmed.slice(prefix.length).trim();
      if (!raw) return null;
      try {
        raw = decodeURIComponent(raw);
      } catch {
        // keep raw
      }
      const unsigned = unsignSessionToken(raw);
      if (unsigned) return unsigned;
      if (process.env.NODE_ENV !== 'production' && !raw.includes('.')) {
        return raw;
      }
      return null;
    }
  }
  return null;
}

export function buildSignedSessionCookieValue(rawToken: string): string {
  return signSessionToken(rawToken);
}

export function signPendingMergeToken(rawToken: string): string {
  const sig = createHmac('sha256', getOtpPepper())
    .update(`pending-merge-cookie:${rawToken}`)
    .digest('base64url');
  return `${rawToken}.${sig}`;
}

export function unsignPendingMergeToken(cookieValue: string): string | null {
  const raw = String(cookieValue || '').trim();
  const dot = raw.lastIndexOf('.');
  if (dot <= 0) return null;
  const token = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  if (!token || !sig) return null;
  const expected = createHmac('sha256', getOtpPepper())
    .update(`pending-merge-cookie:${token}`)
    .digest('base64url');
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }
  return token;
}

export function buildSignedPendingMergeCookieValue(rawToken: string): string {
  return signPendingMergeToken(rawToken);
}

export function readPendingMergeCookieFromRequest(request: Request): string | null {
  const cookieHeader = request.headers.get('cookie');
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  const prefix = `${PENDING_MERGE_COOKIE_NAME}=`;
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      let raw = trimmed.slice(prefix.length).trim();
      if (!raw) return null;
      try {
        raw = decodeURIComponent(raw);
      } catch {
        // keep raw
      }
      return unsignPendingMergeToken(raw);
    }
  }
  return null;
}

export function hasPendingMergeCookieInRequest(request: Request): boolean {
  const cookieHeader = request.headers.get('cookie');
  if (!cookieHeader) return false;
  const prefix = `${PENDING_MERGE_COOKIE_NAME}=`;
  return cookieHeader.split(';').some((part) => {
    const trimmed = part.trim();
    return trimmed.startsWith(prefix) && trimmed.slice(prefix.length).trim().length > 0;
  });
}
