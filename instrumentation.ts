import * as Sentry from '@sentry/nextjs';

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('./sentry.server.config');
  } else if (process.env.NEXT_RUNTIME === 'edge') {
    await import('./sentry.edge.config');
  }

  if (process.env.NEXT_RUNTIME !== 'nodejs') {
    return;
  }
  if (process.env.NEXT_PHASE === 'phase-production-build') {
    return;
  }
  const { getSigningSecret } = await import('@/lib/requestSecurity');
  getSigningSecret();
  const { ensureSchema } = await import('@/lib/db');
  const { captureServerException } = await import('@/lib/sentryServer');
  void ensureSchema().catch((err) => {
    console.error('[instrumentation] ensureSchema failed:', err);
    captureServerException(err, {
      component: 'instrumentation',
      operation: 'ensureSchema',
    });
  });
  const { startHerokuCardScheduler } = await import('@/lib/herokuCardScheduler');
  startHerokuCardScheduler();

  const { registerGracefulShutdownHandlers } = await import('@/lib/serverShutdown');
  registerGracefulShutdownHandlers();
}

export const onRequestError = Sentry.captureRequestError;
