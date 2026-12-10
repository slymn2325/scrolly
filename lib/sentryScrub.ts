import type { Breadcrumb, ErrorEvent, Event } from '@sentry/nextjs';

const EMAIL_PATTERN = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const BEARER_PATTERN = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi;
const OTP_KV_PATTERN =
  /\b(otp|code|passcode|verification[_-]?code|pin)\b(\s*[:=]\s*["']?)(\d{4,8})(["']?)/gi;
const SENSITIVE_KEY_PATTERN =
  /(cookie|authorization|password|passwd|secret|token|otp|passcode|session|email|phone|ip[_-]?address|x-forwarded-for|x-real-ip|x-api-key)/i;

/**
 * Deterministic, non-reversible FNV-1a 64-bit-like hash for anonymizing device IDs
 * in both browser and server runtimes without pulling in Node-only crypto APIs.
 */
export function anonymizeDeviceId(rawDeviceId: string | null | undefined): string {
  const trimmed = typeof rawDeviceId === 'string' ? rawDeviceId.trim() : '';
  if (!trimmed || trimmed === 'server' || trimmed === 'local-device') {
    return 'anon_unknown';
  }

  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `anon_${part1}${part2}`;
}

export function resolveSentrySampleRate(raw: string | undefined, fallback = 0.1): number {
  if (!raw || !raw.trim()) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) return fallback;
  return parsed;
}

export function scrubSensitiveString(value: string): string {
  return value
    .replace(EMAIL_PATTERN, '[REDACTED_EMAIL]')
    .replace(BEARER_PATTERN, '$1[REDACTED_TOKEN]')
    .replace(OTP_KV_PATTERN, '$1$2[REDACTED_OTP]$4');
}

function scrubUnknown(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || value === undefined) return value;

  if (typeof value === 'string') {
    return scrubSensitiveString(value);
  }

  if (Array.isArray(value)) {
    return value.map((item) => scrubUnknown(item, depth + 1));
  }

  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sanitized: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(record)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        sanitized[key] = '[REDACTED]';
      } else {
        sanitized[key] = scrubUnknown(val, depth + 1);
      }
    }
    return sanitized;
  }

  return value;
}

function scrubHeaders(
  headers: Record<string, string> | undefined
): Record<string, string> | undefined {
  if (!headers) return headers;
  const cleaned: Record<string, string> = {};
  for (const [key, val] of Object.entries(headers)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      cleaned[key] = '[REDACTED]';
    } else if (typeof val === 'string') {
      cleaned[key] = scrubSensitiveString(val);
    }
  }
  return cleaned;
}

function scrubQueryString(
  query: string | Record<string, string> | Array<[string, string]> | undefined
) {
  if (!query) return query;
  if (typeof query === 'string') {
    try {
      const params = new URLSearchParams(query);
      for (const [key, val] of Array.from(params.entries())) {
        if (SENSITIVE_KEY_PATTERN.test(key)) {
          params.set(key, '[REDACTED]');
        } else {
          params.set(key, scrubSensitiveString(val));
        }
      }
      return params.toString();
    } catch {
      return scrubSensitiveString(query);
    }
  }
  return scrubUnknown(query) as typeof query;
}

export function scrubSentryBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  const next: Breadcrumb = { ...breadcrumb };
  if (typeof next.message === 'string') {
    next.message = scrubSensitiveString(next.message);
  }
  if (next.data && typeof next.data === 'object') {
    next.data = scrubUnknown(next.data) as Record<string, unknown>;
  }
  return next;
}

export function scrubSentryEvent<T extends Event | ErrorEvent>(event: T): T {
  const next: T = { ...event };

  if (typeof next.message === 'string') {
    next.message = scrubSensitiveString(next.message);
  }

  if (next.user) {
    const safeId =
      typeof next.user.id === 'string' && next.user.id.startsWith('anon_')
        ? next.user.id
        : typeof next.user.id === 'string'
          ? anonymizeDeviceId(next.user.id)
          : undefined;
    next.user = safeId ? { id: safeId } : undefined;
  }

  if (next.request) {
    next.request = {
      ...next.request,
      cookies: undefined,
      headers: scrubHeaders(next.request.headers),
      query_string: scrubQueryString(next.request.query_string),
      data: next.request.data ? scrubUnknown(next.request.data) : undefined,
      url:
        typeof next.request.url === 'string'
          ? scrubSensitiveString(next.request.url)
          : next.request.url,
    };
  }

  if (next.exception?.values) {
    next.exception = {
      ...next.exception,
      values: next.exception.values.map((ex) => ({
        ...ex,
        value: typeof ex.value === 'string' ? scrubSensitiveString(ex.value) : ex.value,
      })),
    };
  }

  if (next.extra) {
    next.extra = scrubUnknown(next.extra) as Record<string, unknown>;
  }

  if (next.contexts) {
    next.contexts = scrubUnknown(next.contexts) as typeof next.contexts;
  }

  if (next.tags) {
    const cleanedTags: Record<
      string,
      string | number | boolean | bigint | symbol | null | undefined
    > = {};
    for (const [key, val] of Object.entries(next.tags)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        cleanedTags[key] = '[REDACTED]';
      } else if (typeof val === 'string') {
        cleanedTags[key] = scrubSensitiveString(val);
      } else {
        cleanedTags[key] = val;
      }
    }
    next.tags = cleanedTags;
  }

  if (Array.isArray(next.breadcrumbs)) {
    next.breadcrumbs = next.breadcrumbs
      .map((crumb) => scrubSentryBreadcrumb(crumb))
      .filter((crumb): crumb is Breadcrumb => crumb !== null);
  }

  return next;
}

export function scrubSentryLog<
  T extends { message?: string; attributes?: Record<string, unknown> },
>(log: T): T {
  const next = { ...log };
  if (typeof next.message === 'string') {
    next.message = scrubSensitiveString(next.message);
  }
  if (next.attributes && typeof next.attributes === 'object') {
    next.attributes = scrubUnknown(next.attributes) as Record<string, unknown>;
  }
  return next;
}
