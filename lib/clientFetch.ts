export const CLIENT_FETCH_TIMEOUTS = {
  duelPoll: 5_000,
  duelAction: 7_000,
  auth: 6_000,
  telemetry: 6_000,
  media: 10_000,
  default: 10_000,
  aiGenerate: 30_000,
} as const;

export type ClientFetchErrorKind = 'timeout' | 'aborted' | 'network';

export class ClientFetchError extends Error {
  readonly kind: ClientFetchErrorKind;
  readonly timeoutMs?: number;

  constructor(
    kind: ClientFetchErrorKind,
    message: string,
    options?: { cause?: unknown; timeoutMs?: number }
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'ClientFetchError';
    this.kind = kind;
    this.timeoutMs = options?.timeoutMs;
  }
}

export function isFetchTimeoutError(error: unknown): boolean {
  return error instanceof ClientFetchError && error.kind === 'timeout';
}

export function isFetchAbortError(error: unknown): boolean {
  if (error instanceof ClientFetchError) {
    return error.kind === 'aborted';
  }
  return error instanceof DOMException && error.name === 'AbortError';
}

export function classifyFetchError(error: unknown): ClientFetchErrorKind {
  if (error instanceof ClientFetchError) {
    return error.kind;
  }
  if (error instanceof DOMException && error.name === 'AbortError') {
    return 'aborted';
  }
  return 'network';
}

/**
 * Parses an HTTP Retry-After header (delta-seconds or HTTP-date) into milliseconds.
 * Returns null if the header is missing or invalid.
 */
export function parseRetryAfterMs(
  headerValue: string | null | undefined,
  nowMs: number = Date.now()
): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;

  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isFinite(seconds) || seconds < 0) return null;
    return Math.round(seconds * 1000);
  }

  const parsedDateMs = Date.parse(trimmed);
  if (!Number.isFinite(parsedDateMs)) return null;
  return Math.max(0, parsedDateMs - nowMs);
}

export interface ClientFetchInit extends RequestInit {
  /** Request timeout in milliseconds. Defaults to CLIENT_FETCH_TIMEOUTS.default (10s). */
  timeoutMs?: number;
}

/**
 * Shared client fetch wrapper that enforces an AbortController timeout and
 * chains an optional caller-provided AbortSignal.
 */
export async function clientFetch(
  input: RequestInfo | URL,
  init: ClientFetchInit = {}
): Promise<Response> {
  const { timeoutMs = CLIENT_FETCH_TIMEOUTS.default, signal: callerSignal, ...restInit } = init;
  const effectiveTimeoutMs =
    Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : CLIENT_FETCH_TIMEOUTS.default;

  const controller = new AbortController();
  let timedOut = false;

  const onCallerAbort = () => {
    controller.abort(callerSignal?.reason);
  };

  if (callerSignal) {
    if (callerSignal.aborted) {
      throw new ClientFetchError('aborted', 'Request was aborted before starting', {
        cause: callerSignal.reason,
      });
    }
    callerSignal.addEventListener('abort', onCallerAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(
      new ClientFetchError('timeout', `Request timed out after ${effectiveTimeoutMs}ms`, {
        timeoutMs: effectiveTimeoutMs,
      })
    );
  }, effectiveTimeoutMs);

  try {
    return await fetch(input, {
      ...restInit,
      signal: controller.signal,
    });
  } catch (error) {
    if (timedOut) {
      throw new ClientFetchError('timeout', `Request timed out after ${effectiveTimeoutMs}ms`, {
        cause: error,
        timeoutMs: effectiveTimeoutMs,
      });
    }
    if (callerSignal?.aborted) {
      throw new ClientFetchError('aborted', 'Request was aborted by caller', {
        cause: error,
      });
    }
    throw new ClientFetchError(
      'network',
      error instanceof Error ? error.message : 'Network request failed',
      { cause: error }
    );
  } finally {
    clearTimeout(timer);
    if (callerSignal) {
      callerSignal.removeEventListener('abort', onCallerAbort);
    }
  }
}
