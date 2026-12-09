export class RequestTimeoutError extends Error {
  readonly code = 'request_timeout';

  constructor(message = 'request_timeout') {
    super(message);
    this.name = 'RequestTimeoutError';
  }
}

export function isTimeoutError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof RequestTimeoutError) return true;
  if (typeof err === 'object') {
    const rec = err as { name?: unknown; code?: unknown; message?: unknown };
    if (rec.code === 'request_timeout') return true;
    if (rec.name === 'TimeoutError' || rec.name === 'AbortError' || rec.name === 'RequestTimeoutError') {
      return true;
    }
    if (
      typeof rec.message === 'string' &&
      /request_timeout|timeout|timed out|aborted|stream_idle_timeout/i.test(rec.message)
    ) {
      return true;
    }
  }
  return false;
}

export interface AttemptSignalHandle {
  signal: AbortSignal;
  timeoutMs: number;
  cleanup: () => void;
}

export interface RequestBudgetOptions {
  now?: () => number;
  parentSignal?: AbortSignal;
}

export class RequestBudget {
  readonly totalMs: number;
  readonly startedAtMs: number;
  readonly deadlineAtMs: number;
  private readonly now: () => number;
  private readonly parentSignal?: AbortSignal;

  constructor(totalMs: number, options?: RequestBudgetOptions) {
    this.now = options?.now ?? Date.now;
    this.parentSignal = options?.parentSignal;
    this.totalMs = Math.max(0, Math.floor(totalMs));
    this.startedAtMs = this.now();
    this.deadlineAtMs = this.startedAtMs + this.totalMs;
  }

  elapsedMs(): number {
    return Math.max(0, this.now() - this.startedAtMs);
  }

  remainingMs(): number {
    if (this.parentSignal?.aborted) return 0;
    return Math.max(0, this.deadlineAtMs - this.now());
  }

  isExpired(minReserveMs = 0): boolean {
    if (this.parentSignal?.aborted) return true;
    return this.remainingMs() <= Math.max(0, minReserveMs);
  }

  hasAtLeast(minMs: number): boolean {
    if (this.parentSignal?.aborted) return false;
    return this.remainingMs() >= Math.max(0, minMs);
  }

  clampTimeoutMs(maxAttemptMs: number, minReserveMs = 0): number {
    const available = Math.max(0, this.remainingMs() - Math.max(0, minReserveMs));
    if (available <= 0) return 0;
    return Math.max(0, Math.min(Math.floor(maxAttemptMs), available));
  }

  createSubBudget(maxMs: number, minReserveMs = 0): RequestBudget {
    const clamped = this.clampTimeoutMs(maxMs, minReserveMs);
    return new RequestBudget(clamped, {
      now: this.now,
      parentSignal: this.parentSignal,
    });
  }

  createAttemptSignal(
    maxAttemptMs: number,
    minReserveMs = 0,
    timeoutReason = 'request_timeout'
  ): AttemptSignalHandle {
    const controller = new AbortController();
    const timeoutMs = this.clampTimeoutMs(maxAttemptMs, minReserveMs);

    if (this.parentSignal?.aborted) {
      controller.abort(this.parentSignal.reason ?? new RequestTimeoutError(timeoutReason));
      return { signal: controller.signal, timeoutMs: 0, cleanup: () => {} };
    }

    if (timeoutMs <= 0) {
      controller.abort(new RequestTimeoutError(timeoutReason));
      return { signal: controller.signal, timeoutMs: 0, cleanup: () => {} };
    }

    const onParentAbort = () => {
      controller.abort(this.parentSignal?.reason ?? new RequestTimeoutError(timeoutReason));
    };

    if (this.parentSignal) {
      this.parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }

    const timer = setTimeout(() => {
      controller.abort(new RequestTimeoutError(timeoutReason));
    }, timeoutMs);

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      clearTimeout(timer);
      if (this.parentSignal) {
        this.parentSignal.removeEventListener('abort', onParentAbort);
      }
    };

    return {
      signal: controller.signal,
      timeoutMs,
      cleanup,
    };
  }
}

export function createRequestBudget(
  totalMs: number,
  options?: RequestBudgetOptions
): RequestBudget {
  return new RequestBudget(totalMs, options);
}

/**
 * Runs an async worker across `items` with bounded concurrency while preserving output order.
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const safeConcurrency = Math.max(1, Math.min(items.length, Math.floor(concurrency)));
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  const runWorker = async () => {
    while (true) {
      const currentIndex = nextIndex;
      if (currentIndex >= items.length) return;
      nextIndex += 1;
      results[currentIndex] = await worker(items[currentIndex], currentIndex);
    }
  };

  await Promise.all(Array.from({ length: safeConcurrency }, () => runWorker()));
  return results;
}

/**
 * Races a promise against a bounded timeout, returning `undefined` on timeout and clearing the timer.
 */
export async function raceWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number
): Promise<{ timedOut: false; value: T } | { timedOut: true }> {
  if (timeoutMs <= 0) {
    promise.catch(() => {});
    return { timedOut: true };
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      promise.then((value) => ({ timedOut: false as const, value })),
      new Promise<{ timedOut: true }>((resolve) => {
        timer = setTimeout(() => resolve({ timedOut: true }), timeoutMs);
      }),
    ]);
    if (result.timedOut) {
      promise.catch(() => {});
    }
    return result;
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
