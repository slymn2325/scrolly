import type { Breadcrumb, ErrorEvent, Event } from '@sentry/nextjs';
import {
  anonymizeDeviceId,
  scrubQueryParamsObject,
  scrubSensitiveString,
  scrubUnknown,
  scrubUrlQueryParams,
  SENSITIVE_KEY_PATTERN,
} from './piiScrub.ts';

export { anonymizeDeviceId, scrubSensitiveString, scrubUrlQueryParams };

export function resolveSentrySampleRate(raw: string | undefined, fallback = 0.1): number {
  if (!raw || !raw.trim()) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) return fallback;
  return parsed;
}

function scrubHeaders(headers: Record<string, string> | undefined): Record<string, string> | undefined {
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

function scrubQueryString(query: string | Record<string, string> | Array<[string, string]> | undefined) {
  if (!query) return query;
  if (typeof query === 'string') {
    try {
      const params = new URLSearchParams(query);
      scrubQueryParamsObject(params);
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
    const scrubbedData = scrubUnknown(next.data) as Record<string, unknown>;
    if (typeof scrubbedData.url === 'string') {
      scrubbedData.url = scrubUrlQueryParams(scrubbedData.url);
    }
    if (typeof scrubbedData.from === 'string') {
      scrubbedData.from = scrubUrlQueryParams(scrubbedData.from);
    }
    if (typeof scrubbedData.to === 'string') {
      scrubbedData.to = scrubUrlQueryParams(scrubbedData.to);
    }
    next.data = scrubbedData;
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
      url: typeof next.request.url === 'string' ? scrubUrlQueryParams(next.request.url) : next.request.url,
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
    const cleanedTags: Record<string, string | number | boolean | bigint | symbol | null | undefined> = {};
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

export function scrubSentryLog<T extends { message?: string; attributes?: Record<string, unknown> }>(
  log: T
): T {
  const next = { ...log };
  if (typeof next.message === 'string') {
    next.message = scrubSensitiveString(next.message);
  }
  if (next.attributes && typeof next.attributes === 'object') {
    next.attributes = scrubUnknown(next.attributes) as Record<string, unknown>;
  }
  return next;
}
