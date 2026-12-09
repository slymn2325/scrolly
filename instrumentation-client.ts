import * as Sentry from '@sentry/nextjs';
import {
  resolveSentrySampleRate,
  scrubSentryBreadcrumb,
  scrubSentryEvent,
  scrubSentryLog,
} from '@/lib/sentryScrub';

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim() || undefined;
const defaultTracesSampleRate = process.env.NODE_ENV === 'development' ? 1.0 : 0.1;

Sentry.init({
  dsn,
  enabled: Boolean(dsn),
  environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || process.env.NODE_ENV,
  release: process.env.NEXT_PUBLIC_SENTRY_RELEASE || undefined,
  tracesSampleRate: resolveSentrySampleRate(
    process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE,
    defaultTracesSampleRate
  ),
  integrations: [
    Sentry.replayIntegration({
      maskAllText: true,
      blockAllMedia: true,
    }),
    Sentry.consoleLoggingIntegration({ levels: ['warn', 'error'] }),
    Sentry.feedbackIntegration({
      colorScheme: 'system',
      autoInject: false,
    }),
  ],
  replaysSessionSampleRate: resolveSentrySampleRate(
    process.env.NEXT_PUBLIC_SENTRY_REPLAYS_SESSION_SAMPLE_RATE,
    0.1
  ),
  replaysOnErrorSampleRate: resolveSentrySampleRate(
    process.env.NEXT_PUBLIC_SENTRY_REPLAYS_ON_ERROR_SAMPLE_RATE,
    1.0
  ),
  // Same-origin managed tunnel works cleanly under strict CSP connect-src 'self'.
  tunnel: true,
  beforeSend(event) {
    return scrubSentryEvent(event);
  },
  beforeSendTransaction(event) {
    return scrubSentryEvent(event);
  },
  beforeBreadcrumb(breadcrumb) {
    return scrubSentryBreadcrumb(breadcrumb);
  },
  beforeSendLog(log) {
    return scrubSentryLog(log);
  },
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
