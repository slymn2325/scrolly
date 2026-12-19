import * as Sentry from '@sentry/nextjs';
import {
  resolveSentrySampleRate,
  scrubSentryBreadcrumb,
  scrubSentryEvent,
  scrubSentryLog,
} from '@/lib/sentryScrub';

const dsn = (process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN || '').trim() || undefined;
const defaultTracesSampleRate = process.env.NODE_ENV === 'development' ? 1.0 : 0.1;

const sentryServerOptions: Parameters<typeof Sentry.init>[0] & { sendDefaultPii: false } = {
  dsn,
  enabled: Boolean(dsn),
  sendDefaultPii: false,
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
  },
  environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV,
  release: process.env.SENTRY_RELEASE || process.env.HEROKU_SLUG_COMMIT || undefined,
  // Heroku dyno runs with --max-old-space-size=384; keep production tracing low and leave profiling disabled.
  tracesSampleRate: resolveSentrySampleRate(process.env.SENTRY_TRACES_SAMPLE_RATE, defaultTracesSampleRate),
  integrations: [
    ...(dsn ? [Sentry.serveTunnelIntegration()] : []),
    Sentry.consoleLoggingIntegration({ levels: ['warn', 'error'] }),
    Sentry.nodeRuntimeMetricsIntegration(),
  ],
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
};

Sentry.init(sentryServerOptions);
