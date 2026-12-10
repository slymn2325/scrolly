import assert from 'node:assert/strict';
import test from 'node:test';
import { startGuardedPolling } from '../utils/guardedPolling.ts';

interface ScheduledTimer {
  id: number;
  runAt: number;
  fn: () => void;
  cleared: boolean;
}

class FakeBrowserEnv {
  now = 0;
  private nextTimerId = 1;
  private timers: ScheduledTimer[] = [];
  private listeners = new Map<string, Set<() => void>>();
  visibilityState: 'visible' | 'hidden' = 'visible';

  private prevWindow: unknown;
  private prevDocument: unknown;

  install() {
    const g = globalThis as Record<string, unknown>;
    this.prevWindow = g.window;
    this.prevDocument = g.document;

    g.window = {
      setTimeout: (fn: () => void, ms = 0): number => {
        const id = this.nextTimerId++;
        this.timers.push({
          id,
          runAt: this.now + Math.max(0, ms),
          fn,
          cleared: false,
        });
        return id;
      },
      clearTimeout: (id: number) => {
        const timer = this.timers.find((t) => t.id === id);
        if (timer) timer.cleared = true;
      },
    };

    const doc = {
      addEventListener: (event: string, cb: () => void) => {
        let set = this.listeners.get(event);
        if (!set) {
          set = new Set();
          this.listeners.set(event, set);
        }
        set.add(cb);
      },
      removeEventListener: (event: string, cb: () => void) => {
        this.listeners.get(event)?.delete(cb);
      },
    };
    Object.defineProperty(doc, 'visibilityState', {
      get: () => this.visibilityState,
      configurable: true,
    });
    g.document = doc;
  }

  uninstall() {
    const g = globalThis as Record<string, unknown>;
    if (this.prevWindow === undefined) {
      delete g.window;
    } else {
      g.window = this.prevWindow;
    }
    if (this.prevDocument === undefined) {
      delete g.document;
    } else {
      g.document = this.prevDocument;
    }
  }

  listenerCount(event: string): number {
    return this.listeners.get(event)?.size ?? 0;
  }

  setVisibility(state: 'visible' | 'hidden') {
    this.visibilityState = state;
    const cbs = Array.from(this.listeners.get('visibilitychange') ?? []);
    for (const cb of cbs) cb();
  }

  async flushMicrotasks() {
    for (let i = 0; i < 6; i += 1) {
      await Promise.resolve();
    }
  }

  async advanceBy(ms: number) {
    const target = this.now + ms;
    while (true) {
      await this.flushMicrotasks();
      const pending = this.timers
        .filter((t) => !t.cleared && t.runAt <= target)
        .sort((a, b) => a.runAt - b.runAt || a.id - b.id);
      if (pending.length === 0) break;
      const next = pending[0];
      next.cleared = true;
      this.now = next.runAt;
      next.fn();
      await this.flushMicrotasks();
    }
    this.now = target;
    await this.flushMicrotasks();
  }
}

function delayedAbortable(
  env: FakeBrowserEnv,
  delayMs: number,
  signal: AbortSignal
): Promise<'completed' | 'aborted'> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve('aborted');
      return;
    }
    const g = globalThis as unknown as {
      window: {
        setTimeout: (fn: () => void, ms: number) => number;
        clearTimeout: (id: number) => void;
      };
    };
    const timer = g.window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve('completed');
    }, delayMs);
    const onAbort = () => {
      g.window.clearTimeout(timer);
      resolve('aborted');
    };
    signal.addEventListener('abort', onAbort, { once: true });
    void env;
  });
}

test('slow responses (2500ms on 850ms interval) keep max 1 concurrent request', async () => {
  const env = new FakeBrowserEnv();
  env.install();
  try {
    let inFlight = 0;
    let maxInFlight = 0;
    let totalStarted = 0;

    const stop = startGuardedPolling({
      intervalMs: 850,
      immediate: false,
      run: async (signal) => {
        totalStarted += 1;
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        try {
          await delayedAbortable(env, 2500, signal);
        } finally {
          inFlight -= 1;
        }
      },
    });

    // Advance 10 seconds: each cycle takes 850ms wait + 2500ms flight = 3350ms
    // Starts at t=850, t=4200, t=7550 => 3 requests total, never overlapping.
    await env.advanceBy(10_000);
    stop();

    assert.equal(maxInFlight, 1, 'expected at most 1 in-flight request at a time');
    assert.equal(totalStarted, 3, 'expected sequential non-overlapping ticks');
  } finally {
    env.uninstall();
  }
});

test('visibilitychange pauses hidden tabs, aborts in-flight requests, and catches up on visible', async () => {
  const env = new FakeBrowserEnv();
  env.install();
  try {
    let requests = 0;
    let abortedCount = 0;
    const signals: AbortSignal[] = [];

    const stop = startGuardedPolling({
      intervalMs: 850,
      immediate: true,
      run: async (signal) => {
        requests += 1;
        signals.push(signal);
        const outcome = await delayedAbortable(env, 500, signal);
        if (outcome === 'aborted') {
          abortedCount += 1;
        }
      },
    });

    await env.flushMicrotasks();
    assert.equal(requests, 1, 'immediate tick should start right away');
    assert.equal(signals[0].aborted, false);

    // Hide mid-flight at t=200ms -> should immediately abort in-flight request
    await env.advanceBy(200);
    env.setVisibility('hidden');
    await env.flushMicrotasks();

    assert.equal(signals[0].aborted, true, 'active AbortSignal should abort on hide');
    assert.equal(abortedCount, 1);

    // Stay hidden for a full 60 seconds -> 0 requests while hidden
    const countBeforeHidden = requests;
    await env.advanceBy(60_000);
    assert.equal(requests, countBeforeHidden, '0 requests should fire while tab is hidden');

    // Return to visible -> immediate catch-up tick
    env.setVisibility('visible');
    await env.flushMicrotasks();
    assert.equal(
      requests,
      countBeforeHidden + 1,
      'should trigger immediate catch-up tick on visible'
    );
    assert.equal(signals[signals.length - 1].aborted, false);

    stop();
  } finally {
    env.uninstall();
  }
});

test('rapid visibility flap aborts stale request and never overlaps with new tick', async () => {
  const env = new FakeBrowserEnv();
  env.install();
  try {
    const signals: AbortSignal[] = [];
    const deferred: { resolve?: () => void } = {};

    const stop = startGuardedPolling({
      intervalMs: 1000,
      immediate: true,
      run: async (signal) => {
        signals.push(signal);
        if (signals.length === 1) {
          // Simulate a slow promise that resolves only after visibility flaps back
          await new Promise<void>((resolve) => {
            deferred.resolve = resolve;
          });
          return;
        }
        await delayedAbortable(env, 100, signal);
      },
    });

    await env.flushMicrotasks();
    assert.equal(signals.length, 1);

    // Rapid hide -> visible before first promise settles
    env.setVisibility('hidden');
    assert.equal(signals[0].aborted, true);
    env.setVisibility('visible');
    await env.flushMicrotasks();

    assert.equal(signals.length, 2, 'visible flap should start fresh tick');
    assert.equal(signals[1].aborted, false);

    // Now settle the old aborted promise -> must not interfere with tick #2 or schedule extra timer
    deferred.resolve?.();
    await env.flushMicrotasks();

    // Advance 100ms (tick #2 finishes) + 1000ms (tick #3 starts) => total 3 ticks
    await env.advanceBy(1100);
    assert.equal(signals.length, 3);

    stop();
  } finally {
    env.uninstall();
  }
});

test('ShareResultModal terminal stop: 0 requests after opponentFinished becomes true', async () => {
  const env = new FakeBrowserEnv();
  env.install();
  try {
    let pollCount = 0;
    let opponentFinished = false;

    const stop = startGuardedPolling({
      intervalMs: 1500,
      immediate: true,
      run: async (signal) => {
        pollCount += 1;
        await delayedAbortable(env, 50, signal);
        // Opponent finishes on the 2nd response
        if (pollCount >= 2) {
          opponentFinished = true;
          return false;
        }
      },
    });

    // Tick 1 at t=0 (finishes t=50), Tick 2 at t=1550 (finishes t=1600 -> returns false)
    await env.advanceBy(2000);
    assert.equal(opponentFinished, true);
    assert.equal(pollCount, 2);

    // Advance 60 seconds post-finish -> 0 further requests (down from 40 req/min)
    await env.advanceBy(60_000);
    assert.equal(pollCount, 2, '0 requests should occur after opponent finishes');
    assert.equal(env.listenerCount('visibilitychange'), 0, 'visibility listener should be removed');

    stop();
  } finally {
    env.uninstall();
  }
});

test('unmount cleanup aborts active request, removes listener, and stops future ticks', async () => {
  const env = new FakeBrowserEnv();
  env.install();
  try {
    let calls = 0;
    let lastSignal: AbortSignal | null = null;

    const stop = startGuardedPolling({
      intervalMs: 850,
      immediate: true,
      run: async (signal) => {
        calls += 1;
        lastSignal = signal;
        await delayedAbortable(env, 400, signal);
      },
    });

    await env.flushMicrotasks();
    assert.equal(calls, 1);
    assert.equal(env.listenerCount('visibilitychange'), 1);

    stop();
    assert.equal(lastSignal!.aborted, true, 'cleanup should abort in-flight signal');
    assert.equal(
      env.listenerCount('visibilitychange'),
      0,
      'cleanup should remove visibility listener'
    );

    await env.advanceBy(10_000);
    env.setVisibility('hidden');
    env.setVisibility('visible');
    await env.advanceBy(10_000);
    assert.equal(calls, 1, 'no further ticks should run after stop()');
  } finally {
    env.uninstall();
  }
});

test('SSR safety: does not throw when window or document is undefined', () => {
  const g = globalThis as Record<string, unknown>;
  const prevWindow = g.window;
  const prevDocument = g.document;
  try {
    delete g.window;
    delete g.document;

    let ran = false;
    const stop = startGuardedPolling({
      intervalMs: 850,
      immediate: true,
      run: () => {
        ran = true;
      },
    });
    assert.equal(ran, false);
    assert.doesNotThrow(() => stop());
  } finally {
    if (prevWindow !== undefined) g.window = prevWindow;
    if (prevDocument !== undefined) g.document = prevDocument;
  }
});

test('60-second polling rate stays within API limits and drops to 0 in hidden tabs', async () => {
  const env = new FakeBrowserEnv();
  env.install();
  try {
    // 1) Hidden tab: DuelModal (850ms), ShareResultModal (1500ms), LeaderboardModal (12000ms) -> 0 req/min
    env.visibilityState = 'hidden';
    let hiddenDuel = 0;
    let hiddenShare = 0;
    let hiddenLeaderboard = 0;

    const stopHiddenDuel = startGuardedPolling({
      intervalMs: 850,
      immediate: false,
      run: () => {
        hiddenDuel += 1;
      },
    });
    const stopHiddenShare = startGuardedPolling({
      intervalMs: 1500,
      immediate: true,
      run: () => {
        hiddenShare += 1;
      },
    });
    const stopHiddenLeaderboard = startGuardedPolling({
      intervalMs: 12_000,
      immediate: false,
      run: () => {
        hiddenLeaderboard += 1;
      },
    });

    await env.advanceBy(60_000);
    stopHiddenDuel();
    stopHiddenShare();
    stopHiddenLeaderboard();

    assert.equal(hiddenDuel, 0);
    assert.equal(hiddenShare, 0);
    assert.equal(hiddenLeaderboard, 0);

    // 2) Visible tab: 3 duel clients on one IP with 200ms RTT stay below 180 req/min limit
    env.visibilityState = 'visible';
    let duelTotal = 0;
    const duelStops = [0, 1, 2].map(() =>
      startGuardedPolling({
        intervalMs: 850,
        immediate: false,
        run: async (signal) => {
          duelTotal += 1;
          await delayedAbortable(env, 200, signal);
        },
      })
    );

    // 3 leaderboard clients on one IP stay well below 90 req/min limit
    let leaderboardTotal = 0;
    const lbStops = [0, 1, 2].map(() =>
      startGuardedPolling({
        intervalMs: 12_000,
        immediate: false,
        run: async (signal) => {
          leaderboardTotal += 1;
          await delayedAbortable(env, 200, signal);
        },
      })
    );

    await env.advanceBy(60_000);
    for (const stop of [...duelStops, ...lbStops]) stop();

    assert.ok(
      duelTotal < 180,
      `expected 3 duel clients (${duelTotal} req/min) to stay below 180 req/min`
    );
    assert.ok(
      leaderboardTotal < 90,
      `expected 3 leaderboard clients (${leaderboardTotal} req/min) to stay below 90 req/min`
    );
  } finally {
    env.uninstall();
  }
});
