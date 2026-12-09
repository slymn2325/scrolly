import type { LookupAddress } from 'node:dns';
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import type { Readable } from 'node:stream';
import zlib from 'node:zlib';
import { isBlockedMediaHost } from '@/lib/mediaProxyPolicy';

export const DEFAULT_ALLOWED_CONTENT_TYPES = [
  'text/html',
  'text/plain',
  'application/xhtml+xml',
] as const;

export const DEFAULT_ACCEPT_HEADER =
  'text/html, text/plain;q=0.9, application/xhtml+xml;q=0.8';

export type DnsLookupAllFn = (
  hostname: string,
  options: { all: true }
) => Promise<LookupAddress[]>;

export interface ResolvedPublicHttpTarget {
  url: URL;
  hostname: string;
  addresses: LookupAddress[];
}

export interface FetchPublicTextOptions {
  maxBytes: number;
  maxRedirects?: number;
  timeoutMs: number;
  userAgent: string;
  accept?: string;
  allowedContentTypes?: readonly string[];
  invalidUrlErrorCode?: string;
  httpStatusErrorPrefix?: string;
  fetchFailedErrorCode?: string;
  dnsLookup?: DnsLookupAllFn;
}

export interface FetchPublicTextResult {
  finalUrl: string;
  hostLabel: string;
  status: number;
  contentType: string;
  body: string;
}

type PinnedLookupFn = NonNullable<http.RequestOptions['lookup']>;

function stripIpv6Brackets(hostname: string): string {
  const trimmed = hostname.trim();
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/**
 * Validates a URL and resolves its hostname once, ensuring every resolved IP
 * address is public according to `isBlockedMediaHost`.
 */
export async function resolvePublicHttpTarget(
  rawUrl: string,
  options: {
    invalidUrlErrorCode?: string;
    requireHttps?: boolean;
    dnsLookup?: DnsLookupAllFn;
  } = {}
): Promise<ResolvedPublicHttpTarget> {
  const invalidUrlErrorCode = options.invalidUrlErrorCode ?? 'invalid_url';
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(invalidUrlErrorCode);
  }

  if (options.requireHttps) {
    if (parsed.protocol !== 'https:') {
      throw new Error('unsupported_protocol');
    }
  } else if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('unsupported_protocol');
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new Error('credentials_not_allowed');
  }
  const allowedPorts = options.requireHttps ? ['', '443'] : ['', '80', '443'];
  if (!allowedPorts.includes(parsed.port)) {
    throw new Error('port_not_allowed');
  }
  if (isBlockedMediaHost(parsed.hostname)) {
    throw new Error('blocked_private_host');
  }

  const lookupHost = stripIpv6Brackets(parsed.hostname);
  const ipVersion = net.isIP(lookupHost);
  if (ipVersion === 4 || ipVersion === 6) {
    if (isBlockedMediaHost(lookupHost)) {
      throw new Error('blocked_private_ip');
    }
    return {
      url: parsed,
      hostname: lookupHost,
      addresses: [{ address: lookupHost, family: ipVersion }],
    };
  }

  const lookupFn: DnsLookupAllFn =
    options.dnsLookup ?? ((hostname, opts) => dns.lookup(hostname, opts));

  const lookupResults = await lookupFn(lookupHost, { all: true }).catch(() => null);
  if (!lookupResults || lookupResults.length === 0) {
    throw new Error('dns_resolution_failed');
  }

  const validatedAddresses: LookupAddress[] = [];
  for (const record of lookupResults) {
    if (
      !record ||
      typeof record.address !== 'string' ||
      (record.family !== 4 && record.family !== 6) ||
      isBlockedMediaHost(record.address)
    ) {
      throw new Error('blocked_private_ip');
    }
    validatedAddresses.push({ address: record.address, family: record.family });
  }

  return {
    url: parsed,
    hostname: lookupHost,
    addresses: validatedAddresses,
  };
}

/**
 * Creates a `node:http` / `node:https` custom `lookup` callback pinned strictly
 * to the pre-validated public IP addresses. Never performs a second DNS query.
 */
export function createPinnedLookup(
  expectedHostname: string,
  pinnedAddresses: readonly LookupAddress[]
): PinnedLookupFn {
  const normalizedExpected = stripIpv6Brackets(expectedHostname).toLowerCase();

  return ((
    hostname: string,
    optionsOrCallback: unknown,
    maybeCallback?: unknown
  ) => {
    const callback = (
      typeof optionsOrCallback === 'function' ? optionsOrCallback : maybeCallback
    ) as (
      err: NodeJS.ErrnoException | null,
      address?: string | LookupAddress[],
      family?: number
    ) => void;
    const options =
      typeof optionsOrCallback === 'object' && optionsOrCallback !== null
        ? (optionsOrCallback as { all?: boolean; family?: number })
        : typeof optionsOrCallback === 'number'
          ? { family: optionsOrCallback }
          : {};

    const normalizedRequested = stripIpv6Brackets(hostname).toLowerCase();
    if (normalizedRequested !== normalizedExpected || pinnedAddresses.length === 0) {
      process.nextTick(() => callback(new Error('blocked_private_ip')));
      return;
    }

    for (const addr of pinnedAddresses) {
      if (isBlockedMediaHost(addr.address)) {
        process.nextTick(() => callback(new Error('blocked_private_ip')));
        return;
      }
    }

    const requestedFamily =
      options.family === 4 || options.family === 6 ? options.family : 0;
    const matching =
      requestedFamily === 0
        ? pinnedAddresses
        : pinnedAddresses.filter((addr) => addr.family === requestedFamily);

    if (matching.length === 0) {
      process.nextTick(() => callback(new Error('dns_resolution_failed')));
      return;
    }

    if (options.all) {
      const cloned = matching.map((addr) => ({
        address: addr.address,
        family: addr.family,
      }));
      process.nextTick(() => callback(null, cloned));
      return;
    }

    const primary = matching[0];
    process.nextTick(() => callback(null, primary.address, primary.family));
  }) as PinnedLookupFn;
}

function createDecodedStream(
  response: http.IncomingMessage,
  maxRawBytes: number
): { stream: Readable; cleanup: () => void } {
  const encodingHeader = response.headers['content-encoding'];
  const encoding = (
    Array.isArray(encodingHeader) ? encodingHeader[0] : encodingHeader || ''
  )
    .split(',')[0]
    .trim()
    .toLowerCase();

  let rawBytes = 0;
  const onRawData = (chunk: Buffer) => {
    rawBytes += chunk.byteLength;
    if (rawBytes > maxRawBytes) {
      response.destroy();
    }
  };

  if (encoding === 'gzip' || encoding === 'x-gzip') {
    const gunzip = zlib.createGunzip();
    response.on('data', onRawData);
    response.pipe(gunzip);
    return {
      stream: gunzip,
      cleanup: () => {
        response.off('data', onRawData);
        response.unpipe(gunzip);
        gunzip.destroy();
        response.destroy();
      },
    };
  }

  if (encoding === 'deflate') {
    const inflate = zlib.createInflate();
    response.on('data', onRawData);
    response.pipe(inflate);
    return {
      stream: inflate,
      cleanup: () => {
        response.off('data', onRawData);
        response.unpipe(inflate);
        inflate.destroy();
        response.destroy();
      },
    };
  }

  if (encoding === 'br') {
    const brotli = zlib.createBrotliDecompress();
    response.on('data', onRawData);
    response.pipe(brotli);
    return {
      stream: brotli,
      cleanup: () => {
        response.off('data', onRawData);
        response.unpipe(brotli);
        brotli.destroy();
        response.destroy();
      },
    };
  }

  return {
    stream: response,
    cleanup: () => {
      response.destroy();
    },
  };
}

function readStreamTextBounded(
  response: http.IncomingMessage,
  maxBytes: number,
  signal: AbortSignal
): Promise<string> {
  return new Promise((resolve, reject) => {
    const maxRawBytes = Math.max(maxBytes * 2, 1024 * 1024);
    const { stream, cleanup } = createDecodedStream(response, maxRawBytes);
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    const finalize = (err?: Error) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      cleanup();
      if (err) {
        reject(err);
        return;
      }
      const combined = Buffer.concat(chunks, total);
      resolve(new TextDecoder('utf-8', { fatal: false }).decode(combined));
    };

    const onAbort = () => {
      const reason =
        signal.reason instanceof Error
          ? signal.reason
          : new Error('fetch_timeout');
      finalize(reason);
    };

    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });

    stream.on('data', (chunk: Buffer | string) => {
      if (settled) return;
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      if (buf.byteLength === 0) return;

      const remaining = maxBytes - total;
      if (remaining <= 0) {
        finalize();
        return;
      }
      if (buf.byteLength >= remaining) {
        chunks.push(buf.subarray(0, remaining));
        total += remaining;
        finalize();
        return;
      }
      chunks.push(buf);
      total += buf.byteLength;
    });

    stream.on('end', () => finalize());
    stream.on('close', () => finalize());
    stream.on('error', (err) => {
      if (settled) return;
      finalize(err instanceof Error ? err : new Error(String(err)));
    });
    response.on('error', (err) => {
      if (settled) return;
      finalize(err instanceof Error ? err : new Error(String(err)));
    });
  });
}

interface PinnedHopResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  response: http.IncomingMessage;
  destroy: () => void;
}

function requestPinnedHop(
  target: ResolvedPublicHttpTarget,
  params: {
    headers: Record<string, string>;
    signal: AbortSignal;
  }
): Promise<PinnedHopResponse> {
  return new Promise((resolve, reject) => {
    const isHttps = target.url.protocol === 'https:';
    const port = target.url.port
      ? Number.parseInt(target.url.port, 10)
      : isHttps
        ? 443
        : 80;
    const path = `${target.url.pathname || '/'}${target.url.search || ''}`;
    const pinnedLookup = createPinnedLookup(target.hostname, target.addresses);
    const isIpLiteral = net.isIP(target.hostname) !== 0;

    const requestOptions: https.RequestOptions = {
      protocol: target.url.protocol,
      hostname: target.hostname,
      port,
      method: 'GET',
      path,
      agent: false,
      lookup: pinnedLookup,
      signal: params.signal,
      headers: {
        ...params.headers,
        Host: target.url.host,
        Connection: 'close',
      },
      ...(isHttps && !isIpLiteral ? { servername: target.hostname } : {}),
    };

    let settled = false;
    const req = (isHttps ? https.request : http.request)(
      requestOptions,
      (res) => {
        if (settled) {
          res.destroy();
          return;
        }
        settled = true;
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers,
          response: res,
          destroy: () => {
            res.destroy();
            req.destroy();
          },
        });
      }
    );

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      req.destroy();
      reject(err);
    });

    req.end();
  });
}

/**
 * Fetches text content from a public HTTP/HTTPS URL with single-lookup DNS
 * validation, IP-pinned socket connections, manual redirect re-validation,
 * content-type enforcement, and bounded response reading.
 */
export async function fetchPublicText(
  rawUrl: string,
  options: FetchPublicTextOptions
): Promise<FetchPublicTextResult> {
  const maxRedirects = options.maxRedirects ?? 3;
  const invalidUrlErrorCode = options.invalidUrlErrorCode ?? 'invalid_url';
  const httpStatusErrorPrefix = options.httpStatusErrorPrefix ?? 'upstream_http_';
  const fetchFailedErrorCode = options.fetchFailedErrorCode ?? 'fetch_failed';
  const allowedContentTypes =
    options.allowedContentTypes ?? DEFAULT_ALLOWED_CONTENT_TYPES;

  let currentTarget = await resolvePublicHttpTarget(rawUrl, {
    invalidUrlErrorCode,
    dnsLookup: options.dnsLookup,
  });

  const deadline = Date.now() + options.timeoutMs;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw new Error('fetch_timeout');
    }

    const signal = AbortSignal.timeout(Math.min(options.timeoutMs, remainingMs));
    const hopRes = await requestPinnedHop(currentTarget, {
      signal,
      headers: {
        Accept: options.accept ?? DEFAULT_ACCEPT_HEADER,
        'Accept-Encoding': 'gzip, deflate, br',
        'User-Agent': options.userAgent,
      },
    });

    if (hopRes.status >= 300 && hopRes.status < 400) {
      const rawLocation = hopRes.headers.location;
      const location = Array.isArray(rawLocation) ? rawLocation[0] : rawLocation;
      hopRes.destroy();

      if (!location || hop === maxRedirects) {
        throw new Error('too_many_redirects');
      }

      let nextUrl: URL;
      try {
        nextUrl = new URL(location, currentTarget.url);
      } catch {
        throw new Error(invalidUrlErrorCode);
      }

      currentTarget = await resolvePublicHttpTarget(nextUrl.toString(), {
        invalidUrlErrorCode,
        dnsLookup: options.dnsLookup,
      });
      continue;
    }

    if (hopRes.status < 200 || hopRes.status >= 300) {
      hopRes.destroy();
      throw new Error(`${httpStatusErrorPrefix}${hopRes.status}`);
    }

    const rawContentType = hopRes.headers['content-type'];
    const contentType = (
      Array.isArray(rawContentType) ? rawContentType[0] : rawContentType || ''
    ).toLowerCase();

    if (
      contentType &&
      !allowedContentTypes.some((allowed) => contentType.includes(allowed))
    ) {
      hopRes.destroy();
      throw new Error('unsupported_content_type');
    }

    try {
      const body = await readStreamTextBounded(
        hopRes.response,
        options.maxBytes,
        signal
      );
      return {
        finalUrl: currentTarget.url.toString(),
        hostLabel: currentTarget.url.hostname.replace(/^www\./i, ''),
        status: hopRes.status,
        contentType,
        body,
      };
    } finally {
      hopRes.destroy();
    }
  }

  throw new Error(fetchFailedErrorCode);
}
