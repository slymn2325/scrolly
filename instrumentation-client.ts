import {
  captureRouterTransitionStart,
  consoleLoggingIntegration,
  init,
} from '@sentry/nextjs';
import {
  resolveSentrySampleRate,
  scrubSentryBreadcrumb,
  scrubSentryEvent,
  scrubSentryLog,
} from '@/lib/sentryScrub';

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim() || undefined;
const defaultTracesSampleRate = process.env.NODE_ENV === 'development' ? 1.0 : 0.1;
const replaysSessionSampleRate = resolveSentrySampleRate(
  process.env.NEXT_PUBLIC_SENTRY_REPLAYS_SESSION_SAMPLE_RATE,
  0.1
);
const replaysOnErrorSampleRate = resolveSentrySampleRate(
  process.env.NEXT_PUBLIC_SENTRY_REPLAYS_ON_ERROR_SAMPLE_RATE,
  1.0
);

const sentryClientOptions: Parameters<typeof init>[0] & { sendDefaultPii: false } = {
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
  environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || process.env.NODE_ENV,
  release: process.env.NEXT_PUBLIC_SENTRY_RELEASE || undefined,
  tracesSampleRate: resolveSentrySampleRate(
    process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE,
    defaultTracesSampleRate
  ),
  integrations: [
    consoleLoggingIntegration({ levels: ['warn', 'error'] }),
  ],
  replaysSessionSampleRate,
  replaysOnErrorSampleRate,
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
};

init(sentryClientOptions);

let replayLoadScheduled = false;

function scheduleLazyReplayIntegration(): void {
  if (
    replayLoadScheduled ||
    typeof window === 'undefined' ||
    !dsn ||
    (replaysSessionSampleRate <= 0 && replaysOnErrorSampleRate <= 0)
  ) {
    return;
  }
  replayLoadScheduled = true;

  const loadReplay = () => {
    void import('@/lib/sentryLazyReplay')
      .then(({ registerLazyReplayIntegration }) => registerLazyReplayIntegration())
      .catch(() => {
        // Non-critical: never disrupt interactivity if deferred replay fails to load
      });
  };

  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(loadReplay, { timeout: 4000 });
  } else {
    window.setTimeout(loadReplay, 2000);
  }
}

scheduleLazyReplayIntegration();

export const onRouterTransitionStart = captureRouterTransitionStart;
