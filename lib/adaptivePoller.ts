export type AdaptivePollOutcome =
  | {
      status: 'ok';
      /** Optional override for the next normal poll delay (ms). */
      nextIntervalMs?: number;
    }
  | {
      status: 'error';
    }
  | {
      status: 'rate_limited';
      /** Optional Retry-After delay in milliseconds parsed from HTTP 429 headers. */
      retryAfterMs?: number | null;
    }
  | {
      status: 'stop';
    };

export interface VisibilitySource {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener: (type: 'visibilitychange', listener: () => void) => void;
  removeEventListener: (type: 'visibilitychange', listener: () => void) => void;
}

export interface AdaptivePollerOptions {
  baseIntervalMs: number;
  maxIntervalMs?: number;
  backoffFactor?: number;
  /** Fractional jitter applied around backoff delays (default 0.2 = +/-20%). */
  jitterRatio?: number;
  /** Whether to run an initial poll immediately on start() when visible (default true). */
  runImmediately?: boolean;
  poll: (signal: AbortSignal) => Promise<AdaptivePollOutcome>;
  /** Optional injectable visibility source (defaults to global document when available). */
  visibilitySource?: VisibilitySource | null;
  /** Optional injectable RNG for deterministic testing (defaults to Math.random). */
  random?: () => number;
}

export interface AdaptivePoller {
  start: () => void;
  stop: () => void;
  /** Immediately triggers a fresh poll if not stopped and not already in flight. */
  triggerNow: () => void;
  readonly isRunning: boolean;
  readonly isInFlight: boolean;
  readonly consecutiveFailures: number;
}

export function computeBackoffDelayMs(params: {
  baseIntervalMs: number;
  maxIntervalMs: number;
  consecutiveFailures: number;
  backoffFactor: number;
  jitterRatio: number;
  retryAfterMs?: number | null;
  random: () => number;
}): number {
  const {
    baseIntervalMs,
    maxIntervalMs,
    consecutiveFailures,
    backoffFactor,
    jitterRatio,
    retryAfterMs,
    random,
  } = params;

  const exponent = Math.max(1, consecutiveFailures);
  const rawBackoff = Math.min(maxIntervalMs, baseIntervalMs * backoffFactor ** exponent);
  const clampedJitter = Math.max(0, Math.min(0.5, jitterRatio));
  const jitterMultiplier = 1 + (random() * 2 - 1) * clampedJitter;
  const jitteredBackoff = Math.max(
    baseIntervalMs,
    Math.min(maxIntervalMs, Math.round(rawBackoff * jitterMultiplier))
  );

  if (typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs) && retryAfterMs > 0) {
    return Math.max(jitteredBackoff, Math.round(retryAfterMs));
  }

  return jitteredBackoff;
}

/**
 * Creates a sequential, visibility-aware adaptive poller.
 * Guarantees at most one in-flight poll at any time, pauses while the document
 * is hidden, triggers one immediate refresh on tab return, and applies
 * exponential backoff with jitter + Retry-After support.
 */
export function createAdaptivePoller(options: AdaptivePollerOptions): AdaptivePoller {
  const baseIntervalMs = Math.max(250, options.baseIntervalMs);
  const maxIntervalMs = Math.max(baseIntervalMs, options.maxIntervalMs ?? 15_000);
  const backoffFactor = options.backoffFactor ?? 2;
  const jitterRatio = options.jitterRatio ?? 0.2;
  const runImmediately = options.runImmediately ?? true;
  const random = options.random ?? Math.random;
  const visibilitySource: VisibilitySource | null =
    options.visibilitySource !== undefined
      ? options.visibilitySource
      : typeof document !== 'undefined'
        ? document
        : null;

  let running = false;
  let inFlight = false;
  let consecutiveFailures = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let activeController: AbortController | null = null;

  const isHidden = (): boolean => visibilitySource?.visibilityState === 'hidden';

  const clearScheduledTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const scheduleNext = (delayMs: number) => {
    clearScheduledTimer();
    if (!running || isHidden()) return;
    const safeDelay = Math.max(50, Math.round(delayMs));
    timer = setTimeout(() => {
      timer = null;
      void executePoll();
    }, safeDelay);
  };

  const executePoll = async () => {
    if (!running || inFlight || isHidden()) return;

    clearScheduledTimer();
    inFlight = true;
    const controller = new AbortController();
    activeController = controller;

    let outcome: AdaptivePollOutcome;
    try {
      outcome = await options.poll(controller.signal);
    } catch {
      outcome = { status: 'error' };
    } finally {
      if (activeController === controller) {
        activeController = null;
      }
      inFlight = false;
    }

    if (!running || controller.signal.aborted) return;

    if (outcome.status === 'stop') {
      stop();
      return;
    }

    if (outcome.status === 'ok') {
      consecutiveFailures = 0;
      const nextDelay =
        typeof outcome.nextIntervalMs === 'number' &&
        Number.isFinite(outcome.nextIntervalMs) &&
        outcome.nextIntervalMs > 0
          ? outcome.nextIntervalMs
          : baseIntervalMs;
      scheduleNext(nextDelay);
      return;
    }

    consecutiveFailures += 1;
    const delayMs = computeBackoffDelayMs({
      baseIntervalMs,
      maxIntervalMs,
      consecutiveFailures,
      backoffFactor,
      jitterRatio,
      retryAfterMs: outcome.status === 'rate_limited' ? outcome.retryAfterMs : null,
      random,
    });
    scheduleNext(delayMs);
  };

  const handleVisibilityChange = () => {
    if (!running) return;
    if (isHidden()) {
      clearScheduledTimer();
      return;
    }
    // Tab became visible: run one immediate fresh poll if none is in flight.
    if (!inFlight) {
      clearScheduledTimer();
      void executePoll();
    }
  };

  const start = () => {
    if (running) return;
    running = true;
    consecutiveFailures = 0;
    visibilitySource?.addEventListener('visibilitychange', handleVisibilityChange);

    if (isHidden()) return;

    if (runImmediately) {
      void executePoll();
    } else {
      scheduleNext(baseIntervalMs);
    }
  };

  const stop = () => {
    if (!running && !activeController && timer === null) return;
    running = false;
    clearScheduledTimer();
    visibilitySource?.removeEventListener('visibilitychange', handleVisibilityChange);
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
  };

  const triggerNow = () => {
    if (!running) {
      start();
      if (!runImmediately && !isHidden() && !inFlight) {
        clearScheduledTimer();
        void executePoll();
      }
      return;
    }
    if (inFlight || isHidden()) return;
    clearScheduledTimer();
    void executePoll();
  };

  return {
    start,
    stop,
    triggerNow,
    get isRunning() {
      return running;
    },
    get isInFlight() {
      return inFlight;
    },
    get consecutiveFailures() {
      return consecutiveFailures;
    },
  };
}
