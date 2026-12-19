/**
 * Runtime-safe PII scrubbing and telemetry metadata allowlist utilities.
 * Free of Node-only APIs so browser, server, and edge runtimes can import it safely.
 */

export const DEVICE_ID_HEADER_NAME = 'X-Scrolly-Device-Id';

export const EMAIL_PATTERN = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
export const BEARER_PATTERN = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi;
export const OTP_KV_PATTERN =
  /\b(otp|code|passcode|verification[_-]?code|pin)\b(\s*[:=]\s*["']?)(\d{4,8})(["']?)/gi;

export const DEVICE_ID_KEY_PATTERN = /^(device[_-]?id|guest[_-]?id|x-scrolly-device-id)$/i;

export const SENSITIVE_KEY_PATTERN =
  /(cookie|authorization|password|passwd|secret|token|otp|passcode|session|email|phone|ip[_-]?address|x-forwarded-for|x-real-ip|x-api-key|cf-connecting-ip|true-client-ip|forwarded|x-vercel-forwarded-for|fly-client-ip|referer|referrer|device[_-]?id|guest[_-]?id|x-scrolly-device-id)/i;

export const ALLOWED_TELEMETRY_META_KEYS = [
  'accuracy',
  'accuracyPct',
  'accurate',
  'award_xp',
  'cardType',
  'category',
  'challengeCode',
  'choice',
  'correct',
  'correctCount',
  'creatorScore',
  'dailyGuess',
  'dailyTriple',
  'dwell_ms',
  'dwell_sec',
  'guess',
  'item_type',
  'mode',
  'page',
  'puzzleNumber',
  'score',
  'source',
  'srs_queued',
  'streak',
  'surface',
  'target',
  'total',
  'trigger',
  'verdict',
  'word',
  'xp',
  'xp_awarded',
] as const;

export type AllowedTelemetryMetaKey = (typeof ALLOWED_TELEMETRY_META_KEYS)[number];

export const ALLOWED_TELEMETRY_META_KEY_SET: ReadonlySet<string> = new Set<string>(
  ALLOWED_TELEMETRY_META_KEYS
);

export const DEFAULT_MAX_EVENT_META_BYTES = 2048;

const utf8Encoder = new TextEncoder();

/**
 * Deterministic, non-reversible FNV-1a 64-bit-like hash for anonymizing device IDs
 * in browser, server, and edge runtimes without pulling in Node-only crypto APIs.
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

export function scrubSensitiveString(value: string): string {
  return value
    .replace(EMAIL_PATTERN, '[REDACTED_EMAIL]')
    .replace(BEARER_PATTERN, '$1[REDACTED_TOKEN]')
    .replace(OTP_KV_PATTERN, '$1$2[REDACTED_OTP]$4');
}

export function scrubUnknown(value: unknown, depth = 0): unknown {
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

export function scrubQueryParamsObject(params: URLSearchParams): void {
  for (const [key, val] of Array.from(params.entries())) {
    if (DEVICE_ID_KEY_PATTERN.test(key)) {
      params.set(key, anonymizeDeviceId(val));
    } else if (SENSITIVE_KEY_PATTERN.test(key)) {
      params.set(key, '[REDACTED]');
    } else {
      params.set(key, scrubSensitiveString(val));
    }
  }
}

export function scrubUrlQueryParams(rawUrl: string): string {
  if (!rawUrl) return rawUrl;
  const hasAbsoluteScheme = /^https?:\/\//i.test(rawUrl);
  try {
    const parsed = hasAbsoluteScheme
      ? new URL(rawUrl)
      : new URL(rawUrl, 'https://placeholder.invalid');
    if (parsed.searchParams.size > 0) {
      scrubQueryParamsObject(parsed.searchParams);
    }
    const rebuilt = hasAbsoluteScheme
      ? parsed.toString()
      : `${parsed.pathname}${parsed.search}${parsed.hash}`;
    return scrubSensitiveString(rebuilt);
  } catch {
    return scrubSensitiveString(rawUrl);
  }
}

export function sanitizeTelemetryMeta(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const sanitized: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!ALLOWED_TELEMETRY_META_KEY_SET.has(key)) continue;
    if (val === undefined) continue;
    if (typeof val === 'number' && !Number.isFinite(val)) continue;
    sanitized[key] = scrubUnknown(val, 0);
  }
  return sanitized;
}

export function sanitizeAndBoundEventMeta(
  raw: unknown,
  maxBytes = DEFAULT_MAX_EVENT_META_BYTES
): { meta: Record<string, unknown>; metaJson: string } {
  const sanitized = sanitizeTelemetryMeta(raw);
  const serialized = JSON.stringify(sanitized);
  if (utf8Encoder.encode(serialized).byteLength <= maxBytes) {
    return { meta: sanitized, metaJson: serialized };
  }
  const truncated = { truncated: true };
  return { meta: truncated, metaJson: JSON.stringify(truncated) };
}

export function formatScrubbedErrorForLog(
  err: unknown,
  extra?: Record<string, unknown>
): Record<string, unknown> {
  const name = err instanceof Error ? scrubSensitiveString(err.name).slice(0, 80) : 'UnknownError';
  const rawMessage = err instanceof Error ? err.message : typeof err === 'string' ? err : 'Unexpected error';
  const message = scrubSensitiveString(rawMessage).slice(0, 240);

  let code: string | number | undefined;
  if (err && typeof err === 'object' && 'code' in err) {
    const rawCode = (err as { code?: unknown }).code;
    if (typeof rawCode === 'string') {
      code = scrubSensitiveString(rawCode).slice(0, 64);
    } else if (typeof rawCode === 'number' && Number.isFinite(rawCode)) {
      code = rawCode;
    }
  }

  const scrubbedExtra = extra ? (scrubUnknown(extra) as Record<string, unknown>) : {};
  return {
    ...scrubbedExtra,
    errorName: name,
    ...(code !== undefined ? { code } : {}),
    message,
  };
}
