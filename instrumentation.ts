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
  const { captureServerException } = await import('@/lib/sentryServer');
  try {
    const { startHerokuCardScheduler } = await import('@/lib/herokuCardScheduler');
    startHerokuCardScheduler();
  } catch (err) {
    console.error('[instrumentation] startHerokuCardScheduler failed:', err);
    captureServerException(err, {
      component: 'instrumentation',
      operation: 'startHerokuCardScheduler',
    });
  }
}

export const onRequestError = Sentry.captureRequestError;
