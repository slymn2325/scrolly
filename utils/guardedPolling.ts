export interface GuardedPollingOptions {
  intervalMs: number;
  immediate?: boolean;
  run: (signal: AbortSignal) => Promise<boolean | void> | boolean | void;
}

/**
 * Starts a visibility-aware, non-overlapping polling loop using chained
 * `window.setTimeout`, `AbortController`, and `visibilitychange`.
 *
 * - Schedules the next tick only in `finally` after `run` settles (max 1 in-flight).
 * - Aborts the active request and pauses timers when `document.visibilityState === 'hidden'`.
 * - Fires one immediate catch-up tick when the document becomes visible again.
 * - Stops permanently if `run` resolves to `false` or when the returned cleanup is invoked.
 */
export function startGuardedPolling({
  intervalMs,
  immediate = false,
  run,
}: GuardedPollingOptions): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  const safeIntervalMs = Number.isFinite(intervalMs) ? Math.max(0, intervalMs) : 1000;
  const doc = typeof document !== 'undefined' ? document : null;

  let stopped = false;
  let timerId: number | null = null;
  let activeController: AbortController | null = null;

  const isHidden = (): boolean => doc?.visibilityState === 'hidden';

  const clearTimer = () => {
    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
  };

  const abortActive = () => {
    if (activeController) {
      const controller = activeController;
      activeController = null;
      controller.abort();
    }
  };

  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearTimer();
    abortActive();
    doc?.removeEventListener('visibilitychange', onVisibilityChange);
  };

  const scheduleNext = () => {
    if (stopped || isHidden()) return;
    clearTimer();
    timerId = window.setTimeout(() => {
      timerId = null;
      void executeTick();
    }, safeIntervalMs);
  };

  const executeTick = async () => {
    if (stopped || isHidden() || activeController !== null) return;
    clearTimer();

    const controller = new AbortController();
    activeController = controller;

    try {
      const result = await run(controller.signal);
      if (!stopped && !controller.signal.aborted && result === false) {
        stop();
      }
    } catch {
      // Keep the polling loop resilient on transient errors; stop() handles cancellation.
    } finally {
      if (activeController === controller) {
        activeController = null;
      }
      if (!stopped && !controller.signal.aborted && activeController === null && !isHidden()) {
        scheduleNext();
      }
    }
  };

  const onVisibilityChange = () => {
    if (stopped) return;
    if (isHidden()) {
      clearTimer();
      abortActive();
      return;
    }
    // Tab became visible again: trigger one immediate catch-up tick.
    clearTimer();
    void executeTick();
  };

  doc?.addEventListener('visibilitychange', onVisibilityChange);

  if (!isHidden()) {
    if (immediate) {
      void executeTick();
    } else {
      scheduleNext();
    }
  }

  return stop;
}
