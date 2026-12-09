import * as Sentry from '@sentry/nextjs';
import {
  resolveSentrySampleRate,
  scrubSentryBreadcrumb,
  scrubSentryEvent,
} from '@/lib/sentryScrub';

const dsn = (process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN || '').trim() || undefined;

Sentry.init({
  dsn,
  enabled: Boolean(dsn),
  environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV,
  release: process.env.SENTRY_RELEASE || process.env.HEROKU_SLUG_COMMIT || undefined,
  // Heroku dyno runs with --max-old-space-size=384; keep tracing low and leave profiling disabled.
  tracesSampleRate: resolveSentrySampleRate(process.env.SENTRY_TRACES_SAMPLE_RATE, 0.1),
  integrations: dsn ? [Sentry.serveTunnelIntegration()] : [],
  beforeSend(event) {
    return scrubSentryEvent(event);
  },
  beforeSendTransaction(event) {
    return scrubSentryEvent(event);
  },
  beforeBreadcrumb(breadcrumb) {
    return scrubSentryBreadcrumb(breadcrumb);
  },
});
