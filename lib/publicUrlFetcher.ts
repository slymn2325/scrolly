import dns from 'node:dns/promises';
import { decodeHtmlEntities, extractPlainTextFromHtml } from '@/lib/htmlText';
import { isBlockedMediaHost } from '@/lib/mediaProxyPolicy';
import { sanitizeDisplayText } from '@/lib/originPolicy';

export type DnsLookupAllFn = (
  hostname: string,
  options: { all: true }
) => Promise<Array<{ address: string }>>;

export interface PublicUrlFetchErrorCodes {
  invalidUrl: string;
  httpPrefix: string;
  insufficientText: string;
  fetchFailed: string;
}

export interface FetchPublicUrlOptions {
  timeoutMode: 'per_hop' | 'total_deadline';
  timeoutMs: number;
  maxRedirectHops?: number;
  maxDownloadBytes: number;
  maxTextChars?: number;
  maxTextBytes?: number;
  minTextLength: number;
  userAgent: string;
  errors: PublicUrlFetchErrorCodes;
  /** Optional overrides for deterministic unit testing. */
  fetchImpl?: typeof fetch;
  lookupImpl?: DnsLookupAllFn;
}

export interface PublicUrlFetchResult {
  finalUrl: string;
  hostLabel: string;
  pageTitle: string;
  text: string;
}

const DEFAULT_MAX_REDIRECT_HOPS = 3;
const MIN_DEADLINE_HOP_TIMEOUT_MS = 800;

export async function assertPublicHttpTarget(
  rawUrl: string,
  options?: {
    invalidUrlError?: string;
    requireHttps?: boolean;
    lookupImpl?: DnsLookupAllFn;
  }
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(options?.invalidUrlError ?? 'invalid_url');
  }

  if (options?.requireHttps) {
    if (parsed.protocol !== 'https:') {
      throw new Error('unsupported_protocol');
    }
  } else if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('unsupported_protocol');
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new Error('credentials_not_allowed');
  }
  const allowedPorts = options?.requireHttps ? ['', '443'] : ['', '80', '443'];
  if (!allowedPorts.includes(parsed.port)) {
    throw new Error('port_not_allowed');
  }
  if (isBlockedMediaHost(parsed.hostname)) {
    throw new Error('blocked_private_host');
  }

  // Resolve DNS records and block any private/loopback/link-local IP resolution (SSRF protection).
  const lookupResults = await (
    options?.lookupImpl
      ? options.lookupImpl(parsed.hostname, { all: true })
      : dns.lookup(parsed.hostname, { all: true })
  ).catch(() => null);
  if (!lookupResults || lookupResults.length === 0) {
    throw new Error('dns_resolution_failed');
  }
  for (const record of lookupResults) {
    if (isBlockedMediaHost(record.address)) {
      throw new Error('blocked_private_ip');
    }
  }

  return parsed;
}

export async function readResponseTextBounded(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) {
    return (await response.text()).slice(0, maxBytes);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value || value.byteLength === 0) continue;
    const remaining = maxBytes - total;
    if (remaining <= 0) {
      await reader.cancel().catch(() => {});
      break;
    }
    if (value.byteLength > remaining) {
      chunks.push(value.subarray(0, remaining));
      total += remaining;
      await reader.cancel().catch(() => {});
      break;
    }
    chunks.push(value);
    total += value.byteLength;
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(combined);
}

export function truncateUtf8ToBytes(text: string, maxBytes: number): string {
  const buf = Buffer.from(text, 'utf8');
  if (buf.byteLength <= maxBytes) return text;
  return buf.subarray(0, maxBytes).toString('utf8').replace(/\uFFFD+$/g, '').trim();
}

export async function fetchPublicUrlText(
  rawUrl: string,
  options: FetchPublicUrlOptions
): Promise<PublicUrlFetchResult> {
  const maxRedirectHops = options.maxRedirectHops ?? DEFAULT_MAX_REDIRECT_HOPS;
  const fetchFn = options.fetchImpl ?? fetch;
  const targetOpts = {
    invalidUrlError: options.errors.invalidUrl,
    lookupImpl: options.lookupImpl,
  };

  let currentUrl = await assertPublicHttpTarget(rawUrl, targetOpts);
  const deadline =
    options.timeoutMode === 'total_deadline' ? Date.now() + options.timeoutMs : null;

  for (let hop = 0; hop <= maxRedirectHops; hop += 1) {
    const hopTimeoutMs =
      deadline !== null
        ? Math.min(options.timeoutMs, Math.max(MIN_DEADLINE_HOP_TIMEOUT_MS, deadline - Date.now()))
        : options.timeoutMs;

    const response = await fetchFn(currentUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(hopTimeoutMs),
      headers: {
        Accept: 'text/html, text/plain;q=0.9, application/xhtml+xml;q=0.8',
        'User-Agent': options.userAgent,
      },
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location || hop === maxRedirectHops) {
        throw new Error('too_many_redirects');
      }
      const nextUrl = new URL(location, currentUrl);
      currentUrl = await assertPublicHttpTarget(nextUrl.toString(), targetOpts);
      continue;
    }

    if (!response.ok) {
      throw new Error(`${options.errors.httpPrefix}${response.status}`);
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (
      contentType &&
      !contentType.includes('text/html') &&
      !contentType.includes('text/plain') &&
      !contentType.includes('application/xhtml+xml')
    ) {
      throw new Error('unsupported_content_type');
    }

    const rawBody = await readResponseTextBounded(response, options.maxDownloadBytes);
    let pageTitle = '';
    let decodedText: string;
    if (contentType.includes('text/plain')) {
      decodedText = rawBody;
    } else {
      const extracted = extractPlainTextFromHtml(rawBody);
      pageTitle = sanitizeDisplayText(decodeHtmlEntities(extracted.rawTitle), 140);
      decodedText = decodeHtmlEntities(extracted.plainText);
    }

    const normalizedText = decodedText.replace(/\s+/g, ' ').trim();
    const byteBounded =
      options.maxTextBytes !== undefined
        ? truncateUtf8ToBytes(normalizedText, options.maxTextBytes)
        : normalizedText;
    const cleanText =
      options.maxTextChars !== undefined
        ? byteBounded.slice(0, options.maxTextChars)
        : byteBounded;

    if (cleanText.length < options.minTextLength) {
      throw new Error(options.errors.insufficientText);
    }

    return {
      finalUrl: currentUrl.toString(),
      hostLabel: currentUrl.hostname.replace(/^www\./i, ''),
      pageTitle,
      text: cleanText,
    };
  }

  throw new Error(options.errors.fetchFailed);
}
