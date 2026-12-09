declare global {
  var __scrollyShutdownHandlersRegistered: boolean | undefined;
  var __scrollyShutdownPromise: Promise<void> | undefined;
}

export async function runGracefulShutdown(signal: string): Promise<void> {
  if (!globalThis.__scrollyShutdownPromise) {
    globalThis.__scrollyShutdownPromise = (async () => {
      console.info(`[instrumentation] Received ${signal}; stopping scheduler and draining database pool.`);
      try {
        const { stopHerokuCardScheduler } = await import('@/lib/herokuCardScheduler');
        stopHerokuCardScheduler();
      } catch (err) {
        console.error('[instrumentation] Failed to stop scheduler during shutdown:', err);
      }
      try {
        const { closePool } = await import('@/lib/db');
        await closePool();
      } catch (err) {
        console.error('[instrumentation] Failed to drain database pool during shutdown:', err);
      }
    })();
  }
  return globalThis.__scrollyShutdownPromise;
}

export function registerShutdownHandlers(): void {
  if (globalThis.__scrollyShutdownHandlersRegistered) {
    return;
  }
  globalThis.__scrollyShutdownHandlersRegistered = true;

  const onSignal = (signal: NodeJS.Signals) => {
    void runGracefulShutdown(signal).finally(() => {
      process.exit(0);
    });
  };

  process.once('SIGTERM', onSignal);
  process.once('SIGINT', onSignal);
}

export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') {
    return;
  }
  if (process.env.NEXT_PHASE === 'phase-production-build') {
    return;
  }
  registerShutdownHandlers();
  const { ensureSchema } = await import('@/lib/db');
  void ensureSchema().catch((err) => {
    console.error('[instrumentation] ensureSchema failed:', err);
  });
  const { startHerokuCardScheduler } = await import('@/lib/herokuCardScheduler');
  startHerokuCardScheduler();
}
