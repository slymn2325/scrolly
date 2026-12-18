import { closePool } from '@/lib/db';
import { stopHerokuCardScheduler } from '@/lib/herokuCardScheduler';

declare global {
  var __scrollyShutdownHandlersRegistered: boolean | undefined;
}

/**
 * Registers one-time SIGTERM and SIGINT handlers in the Node.js runtime to
 * stop background scheduler timers and cleanly drain the PostgreSQL pool.
 */
export function registerGracefulShutdownHandlers(): void {
  if (globalThis.__scrollyShutdownHandlersRegistered) {
    return;
  }
  globalThis.__scrollyShutdownHandlersRegistered = true;

  let shuttingDown = false;
  const handleShutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      stopHerokuCardScheduler();
      await closePool();
    } catch (err) {
      console.error(`[serverShutdown] Graceful shutdown (${signal}) failed:`, err);
    }
  };

  process.once('SIGTERM', () => {
    void handleShutdown('SIGTERM');
  });
  process.once('SIGINT', () => {
    void handleShutdown('SIGINT');
  });
}
