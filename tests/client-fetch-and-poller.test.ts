import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  CLIENT_FETCH_TIMEOUTS,
  ClientFetchError,
  clientFetch,
  isFetchAbortError,
  isFetchTimeoutError,
  parseRetryAfterMs,
} from '../lib/clientFetch.ts';
import {
  computeBackoffDelayMs,
  createAdaptivePoller,
  type VisibilitySource,
} from '../lib/adaptivePoller.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function createMockVisibilitySource(initial: DocumentVisibilityState = 'visible'): {
  source: VisibilitySource;
  setState: (next: DocumentVisibilityState) => void;
} {
  let state: DocumentVisibilityState = initial;
  const listeners = new Set<() => void>();
  return {
    source: {
      get visibilityState() {
        return state;
      },
      addEventListener(_type, listener) {
        listeners.add(listener);
      },
      removeEventListener(_type, listener) {
        listeners.delete(listener);
      },
    },
    setState(next) {
      state = next;
      for (const listener of [...listeners]) {
        listener();
      }
    },
  };
}

test('clientFetch aborts after timeoutMs and classifies as timeout error', async () => {
  const originalFetch = globalThis.fetch;
  let capturedSignal: AbortSignal | undefined;

  globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) => {
    capturedSignal = init?.signal ?? undefined;
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        reject(new DOMException('Aborted', 'AbortError'));
      });
    });
  }) as typeof fetch;

  try {
    await assert.rejects(
      () => clientFetch('/api/test-slow', { timeoutMs: 40 }),
      (err: unknown) => {
        assert.ok(err instanceof ClientFetchError);
        assert.equal(isFetchTimeoutError(err), true);
        assert.equal(isFetchAbortError(err), false);
        assert.equal(err.kind, 'timeout');
        assert.equal(err.timeoutMs, 40);
        return true;
      }
    );
    assert.equal(capturedSignal?.aborted, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('clientFetch chains caller AbortSignal and classifies caller abort separately from timeout', async () => {
  const originalFetch = globalThis.fetch;
  const caller = new AbortController();

  globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) => {
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        reject(new DOMException('Aborted', 'AbortError'));
      });
    });
  }) as typeof fetch;

  try {
    const promise = clientFetch('/api/test-abort', {
      timeoutMs: 5_000,
      signal: caller.signal,
    });
    setTimeout(() => caller.abort(), 20);
    await assert.rejects(
      () => promise,
      (err: unknown) => {
        assert.ok(err instanceof ClientFetchError);
        assert.equal(isFetchAbortError(err), true);
        assert.equal(isFetchTimeoutError(err), false);
        assert.equal(err.kind, 'aborted');
        return true;
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('parseRetryAfterMs handles delta-seconds and HTTP-date headers', () => {
  assert.equal(parseRetryAfterMs('5'), 5_000);
  assert.equal(parseRetryAfterMs(' 12.5 '), 12_500);
  assert.equal(parseRetryAfterMs('0'), 0);
  assert.equal(parseRetryAfterMs(null), null);
  assert.equal(parseRetryAfterMs('invalid'), null);

  const now = Date.UTC(2026, 5, 1, 12, 0, 0);
  const futureDate = new Date(now + 15_000).toUTCString();
  assert.equal(parseRetryAfterMs(futureDate, now), 15_000);
});

test('CLIENT_FETCH_TIMEOUTS stays within realistic workflow budgets', () => {
  assert.ok(CLIENT_FETCH_TIMEOUTS.duelPoll >= 4_000 && CLIENT_FETCH_TIMEOUTS.duelPoll <= 8_000);
  assert.ok(CLIENT_FETCH_TIMEOUTS.auth >= 4_000 && CLIENT_FETCH_TIMEOUTS.auth <= 8_000);
  assert.ok(
    CLIENT_FETCH_TIMEOUTS.aiGenerate >= 25_000 && CLIENT_FETCH_TIMEOUTS.aiGenerate <= 35_000
  );
});

test('computeBackoffDelayMs grows exponentially and honors Retry-After floor', () => {
  const first = computeBackoffDelayMs({
    baseIntervalMs: 1_000,
    maxIntervalMs: 15_000,
    consecutiveFailures: 1,
    backoffFactor: 2,
    jitterRatio: 0,
    random: () => 0.5,
  });
  const second = computeBackoffDelayMs({
    baseIntervalMs: 1_000,
    maxIntervalMs: 15_000,
    consecutiveFailures: 2,
    backoffFactor: 2,
    jitterRatio: 0,
    random: () => 0.5,
  });
  const third = computeBackoffDelayMs({
    baseIntervalMs: 1_000,
    maxIntervalMs: 15_000,
    consecutiveFailures: 3,
    backoffFactor: 2,
    jitterRatio: 0,
    random: () => 0.5,
  });
  const capped = computeBackoffDelayMs({
    baseIntervalMs: 1_000,
    maxIntervalMs: 15_000,
    consecutiveFailures: 6,
    backoffFactor: 2,
    jitterRatio: 0,
    random: () => 0.5,
  });
  const withRetryAfter = computeBackoffDelayMs({
    baseIntervalMs: 1_000,
    maxIntervalMs: 15_000,
    consecutiveFailures: 1,
    backoffFactor: 2,
    jitterRatio: 0,
    retryAfterMs: 12_000,
    random: () => 0.5,
  });

  assert.equal(first, 2_000);
  assert.equal(second, 4_000);
  assert.equal(third, 8_000);
  assert.equal(capped, 15_000);
  assert.equal(withRetryAfter, 12_000);
});

test('createAdaptivePoller never overlaps slow requests', async () => {
  let activeRequests = 0;
  let maxConcurrent = 0;
  let completed = 0;

  const poller = createAdaptivePoller({
    baseIntervalMs: 250,
    runImmediately: true,
    visibilitySource: null,
    poll: async () => {
      activeRequests += 1;
      maxConcurrent = Math.max(maxConcurrent, activeRequests);
      await new Promise((resolve) => setTimeout(resolve, 120));
      activeRequests -= 1;
      completed += 1;
      if (completed >= 3) {
        return { status: 'stop' };
      }
      return { status: 'ok', nextIntervalMs: 50 };
    },
  });

  poller.start();
  await new Promise((resolve) => setTimeout(resolve, 650));
  poller.stop();

  assert.equal(maxConcurrent, 1);
  assert.equal(completed, 3);
  assert.equal(poller.isRunning, false);
});

test('createAdaptivePoller pauses when hidden and triggers immediate refresh on visible', async () => {
  const { source, setState } = createMockVisibilitySource('hidden');
  let pollCount = 0;

  const poller = createAdaptivePoller({
    baseIntervalMs: 250,
    runImmediately: true,
    visibilitySource: source,
    poll: async () => {
      pollCount += 1;
      return { status: 'ok', nextIntervalMs: 250 };
    },
  });

  poller.start();
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.equal(pollCount, 0, 'Hidden tab should send zero polling requests');

  setState('visible');
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(pollCount, 1, 'Returning to visible should trigger one immediate refresh');

  setState('hidden');
  const countAfterHide = pollCount;
  await new Promise((resolve) => setTimeout(resolve, 320));
  assert.equal(pollCount, countAfterHide, 'Re-hiding tab should pause polling again');

  poller.stop();
});

test('createAdaptivePoller aborts in-flight poll on stop()', async () => {
  let aborted = false;
  const poller = createAdaptivePoller({
    baseIntervalMs: 250,
    runImmediately: true,
    visibilitySource: null,
    poll: async (signal) => {
      await new Promise<void>((resolve) => {
        signal.addEventListener('abort', () => {
          aborted = true;
          resolve();
        });
      });
      return { status: 'stop' };
    },
  });

  poller.start();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(poller.isInFlight, true);
  poller.stop();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(aborted, true);
  assert.equal(poller.isRunning, false);
});

test('repository audit: all client fetch calls use clientFetch or probeServerReachability', () => {
  const filesToScan: string[] = [
    path.join(root, 'lib', 'authClient.ts'),
    path.join(root, 'lib', 'telemetry.ts'),
  ];

  const collectTsFiles = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        collectTsFiles(fullPath);
      } else if (/\.(ts|tsx)$/.test(entry.name)) {
        filesToScan.push(fullPath);
      }
    }
  };

  collectTsFiles(path.join(root, 'components'));
  collectTsFiles(path.join(root, 'utils'));

  const offenders: string[] = [];
  for (const filePath of filesToScan) {
    const rel = path.relative(root, filePath).replace(/\\/g, '/');
    if (rel === 'utils/networkStatus.ts') continue;
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split('\n');
    lines.forEach((line, idx) => {
      if (/\bfetch\s*\(/.test(line)) {
        offenders.push(`${rel}:${idx + 1}: ${line.trim()}`);
      }
    });
  }

  assert.deepEqual(
    offenders,
    [],
    `Found raw fetch() calls without shared clientFetch wrapper:\n${offenders.join('\n')}`
  );
});
