import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  anonymizeDeviceId,
  resolveSentrySampleRate,
  scrubSentryBreadcrumb,
  scrubSentryEvent,
  scrubSentryLog,
  scrubSensitiveString,
} from '../lib/sentryScrub.ts';
import { SENTRY_ALERT_RULES } from '../scripts/configure-sentry-alerts.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('anonymizeDeviceId produces stable anonymized hashes without leaking raw IDs', () => {
  const raw = 'device-550e8400-e29b-41d4-a716-446655440000';
  const hashed1 = anonymizeDeviceId(raw);
  const hashed2 = anonymizeDeviceId(raw);
  assert.equal(hashed1, hashed2);
  assert.match(hashed1, /^anon_[0-9a-f]{16}$/);
  assert.ok(!hashed1.includes('550e8400'));
  assert.equal(anonymizeDeviceId(null), 'anon_unknown');
  assert.equal(anonymizeDeviceId('server'), 'anon_unknown');
});

test('resolveSentrySampleRate defaults to 0.1 and guards invalid values', () => {
  assert.equal(resolveSentrySampleRate(undefined), 0.1);
  assert.equal(resolveSentrySampleRate(''), 0.1);
  assert.equal(resolveSentrySampleRate('not-a-number'), 0.1);
  assert.equal(resolveSentrySampleRate('-0.5'), 0.1);
  assert.equal(resolveSentrySampleRate('1.5'), 0.1);
  assert.equal(resolveSentrySampleRate('0.05'), 0.05);
  assert.equal(resolveSentrySampleRate('0'), 0);
});

test('scrubSensitiveString redacts emails, bearer tokens, and OTP codes', () => {
  const input = 'Login failed for alice.smith@example.com with otp=482913 and Bearer eyJhbGciOiJIUzI1NiJ9.payload';
  const scrubbed = scrubSensitiveString(input);
  assert.ok(!scrubbed.includes('alice.smith@example.com'));
  assert.ok(!scrubbed.includes('482913'));
  assert.ok(!scrubbed.includes('eyJhbGciOiJIUzI1NiJ9'));
  assert.ok(scrubbed.includes('[REDACTED_EMAIL]'));
  assert.ok(scrubbed.includes('[REDACTED_OTP]'));
  assert.ok(scrubbed.includes('[REDACTED_TOKEN]'));
});

test('scrubSentryEvent strips cookies, auth headers, PII user fields, OTP payloads, and emails', () => {
  const dirtyEvent = {
    message: 'OTP verification failed for user@scrolly.live with code: 918273',
    user: {
      id: 'raw-device-id-12345',
      email: 'user@scrolly.live',
      ip_address: '203.0.113.42',
      username: 'Alice',
    },
    request: {
      url: 'https://scrolly.live/api/auth?email=user@scrolly.live&otp=918273',
      cookies: { scrolly_session: 'secret-session-cookie' },
      headers: {
        cookie: 'scrolly_session=secret-session-cookie',
        authorization: 'Bearer secret-token-value-1234',
        'x-forwarded-for': '203.0.113.42',
        'user-agent': 'Mozilla/5.0',
      },
      query_string: 'email=user@scrolly.live&otp=918273&tab=weekly',
      data: {
        email: 'user@scrolly.live',
        otp: '918273',
        tab: 'weekly',
      },
    },
    exception: {
      values: [
        {
          type: 'Error',
          value: 'DB query failed for bob@example.org',
        },
      ],
    },
    extra: {
      sessionToken: 'super-secret-token',
      note: 'Contact bob@example.org',
    },
    breadcrumbs: [
      {
        message: 'POST /api/auth/verify otp=123456 for user@scrolly.live',
        data: {
          cookie: 'session=abc',
          email: 'user@scrolly.live',
          status_code: 503,
        },
      },
    ],
  };

  const cleaned = scrubSentryEvent(dirtyEvent as never) as {
    user: { id: string; email?: string; ip_address?: string };
    request: {
      cookies?: unknown;
      headers: Record<string, string>;
      data: { tab?: string };
    };
    breadcrumbs: Array<{ data: { status_code?: number } }>;
  };
  const serialized = JSON.stringify(cleaned);

  assert.ok(!serialized.includes('user@scrolly.live'));
  assert.ok(!serialized.includes('bob@example.org'));
  assert.ok(!serialized.includes('918273'));
  assert.ok(!serialized.includes('123456'));
  assert.ok(!serialized.includes('secret-session-cookie'));
  assert.ok(!serialized.includes('secret-token-value-1234'));
  assert.ok(!serialized.includes('203.0.113.42'));
  assert.ok(!serialized.includes('raw-device-id-12345'));
  assert.ok(!serialized.includes('super-secret-token'));

  assert.match(cleaned.user.id, /^anon_[0-9a-f]{16}$/);
  assert.equal(cleaned.user.email, undefined);
  assert.equal(cleaned.user.ip_address, undefined);
  assert.equal(cleaned.request.cookies, undefined);
  assert.equal(cleaned.request.headers.cookie, '[REDACTED]');
  assert.equal(cleaned.request.headers.authorization, '[REDACTED]');
  assert.equal(cleaned.request.headers['user-agent'], 'Mozilla/5.0');
  assert.equal(cleaned.request.data.tab, 'weekly');
  assert.equal(cleaned.breadcrumbs[0].data.status_code, 503);
});

test('scrubSentryEvent and scrubSentryBreadcrumb redact proxy IPs, referer, deviceId/guestId keys, and URL query params', () => {
  const rawDeviceId = 'dev-raw-identifier-987654';
  const rawGuestId = 'guest-raw-identifier-123456';
  const expectedAnonDevice = anonymizeDeviceId(rawDeviceId);
  const expectedAnonGuest = anonymizeDeviceId(rawGuestId);

  const dirtyEvent = {
    request: {
      url: `https://scrolly.live/api/profile?deviceId=${rawDeviceId}&guestId=${rawGuestId}&email=alice@example.com&tab=weekly`,
      headers: {
        'cf-connecting-ip': '198.51.100.10',
        'true-client-ip': '198.51.100.11',
        forwarded: 'for=198.51.100.12;proto=https',
        'x-vercel-forwarded-for': '198.51.100.13',
        'fly-client-ip': '198.51.100.14',
        referer: 'https://scrolly.live/secret-page?email=alice@example.com',
        referrer: 'https://scrolly.live/another-page',
        'x-scrolly-device-id': rawDeviceId,
        'user-agent': 'Mozilla/5.0',
      },
      query_string: `deviceId=${rawDeviceId}&guestId=${rawGuestId}&tab=weekly`,
      data: {
        deviceId: rawDeviceId,
        device_id: rawDeviceId,
        guestId: rawGuestId,
        guest_id: rawGuestId,
        tab: 'weekly',
      },
    },
    extra: {
      deviceId: rawDeviceId,
      guest_id: rawGuestId,
      referer: 'https://example.com/private',
    },
    breadcrumbs: [
      {
        category: 'fetch',
        data: {
          url: `https://scrolly.live/api/auth/session?guestId=${rawGuestId}&deviceId=${rawDeviceId}&tab=daily`,
          'x-scrolly-device-id': rawDeviceId,
          status_code: 200,
        },
      },
    ],
  };

  const cleaned = scrubSentryEvent(dirtyEvent as never) as {
    request: {
      url: string;
      headers: Record<string, string>;
      query_string: string;
      data: Record<string, unknown>;
    };
    extra: Record<string, unknown>;
    breadcrumbs: Array<{ data: Record<string, unknown> }>;
  };

  const serialized = JSON.stringify(cleaned);
  assert.ok(!serialized.includes(rawDeviceId));
  assert.ok(!serialized.includes(rawGuestId));
  assert.ok(!serialized.includes('198.51.100.'));
  assert.ok(!serialized.includes('alice@example.com'));
  assert.ok(!serialized.includes('secret-page'));
  assert.ok(!serialized.includes('another-page'));

  assert.equal(cleaned.request.headers['cf-connecting-ip'], '[REDACTED]');
  assert.equal(cleaned.request.headers['true-client-ip'], '[REDACTED]');
  assert.equal(cleaned.request.headers.forwarded, '[REDACTED]');
  assert.equal(cleaned.request.headers['x-vercel-forwarded-for'], '[REDACTED]');
  assert.equal(cleaned.request.headers['fly-client-ip'], '[REDACTED]');
  assert.equal(cleaned.request.headers.referer, '[REDACTED]');
  assert.equal(cleaned.request.headers.referrer, '[REDACTED]');
  assert.equal(cleaned.request.headers['x-scrolly-device-id'], '[REDACTED]');
  assert.equal(cleaned.request.headers['user-agent'], 'Mozilla/5.0');

  assert.ok(cleaned.request.url.includes(`deviceId=${expectedAnonDevice}`));
  assert.ok(cleaned.request.url.includes(`guestId=${expectedAnonGuest}`));
  assert.ok(cleaned.request.url.includes('tab=weekly'));
  assert.equal(cleaned.request.data.deviceId, '[REDACTED]');
  assert.equal(cleaned.request.data.device_id, '[REDACTED]');
  assert.equal(cleaned.request.data.guestId, '[REDACTED]');
  assert.equal(cleaned.request.data.guest_id, '[REDACTED]');
  assert.equal(cleaned.request.data.tab, 'weekly');

  const crumbUrl = String(cleaned.breadcrumbs[0].data.url);
  assert.ok(crumbUrl.includes(`guestId=${expectedAnonGuest}`));
  assert.ok(crumbUrl.includes(`deviceId=${expectedAnonDevice}`));
  assert.ok(crumbUrl.includes('tab=daily'));
  assert.equal(cleaned.breadcrumbs[0].data['x-scrolly-device-id'], '[REDACTED]');

  const relativeCrumb = scrubSentryBreadcrumb({
    category: 'xhr',
    data: {
      url: `/api/profile?deviceId=${rawDeviceId}&mode=guest`,
    },
  });
  assert.ok(relativeCrumb);
  const relUrl = String(relativeCrumb.data?.url);
  assert.ok(!relUrl.includes(rawDeviceId));
  assert.ok(relUrl.includes(`deviceId=${expectedAnonDevice}`));
  assert.ok(relUrl.includes('mode=guest'));
});

test('scrubSentryBreadcrumb redacts sensitive fields', () => {
  const crumb = scrubSentryBreadcrumb({
    message: 'Fetched profile for test@example.com',
    data: { authorization: 'Bearer abcdef123456', route: '/api/profile' },
  });
  assert.ok(crumb);
  assert.ok(!crumb.message?.includes('test@example.com'));
  assert.equal(crumb.data?.authorization, '[REDACTED]');
  assert.equal(crumb.data?.route, '/api/profile');
});

test('Core and secondary API routes use explicit HTTP 503 apiServiceUnavailableResponse without silent ok: true catches', () => {
  const routes = [
    'app/api/leaderboard/route.ts',
    'app/api/daily-guess/route.ts',
    'app/api/friend-leagues/route.ts',
    'app/api/srs/route.ts',
    'app/api/profile/route.ts',
    'app/api/daily-triple/route.ts',
    'app/api/db-status/route.ts',
  ];

  for (const relPath of routes) {
    const content = fs.readFileSync(path.join(root, relPath), 'utf8');
    assert.ok(
      content.includes('apiServiceUnavailableResponse'),
      `${relPath} must use apiServiceUnavailableResponse`
    );
    assert.ok(
      !content.includes('Degraded cleanly') && !content.includes('Degraded gracefully') && !content.includes('Fallback to stateless SM-2'),
      `${relPath} must not contain legacy silent-200 fallback catches`
    );
  }
});

test('scrubSentryLog redacts emails, tokens, and OTP fields in logs', () => {
  const scrubbedLog = scrubSentryLog({
    message: 'Verification email failed for user@scrolly.live otp=918273',
    attributes: {
      email: 'user@scrolly.live',
      authorization: 'Bearer abcdef123456',
      route: '/api/auth/request-otp',
    },
  });
  assert.ok(!scrubbedLog.message?.includes('user@scrolly.live'));
  assert.ok(!scrubbedLog.message?.includes('918273'));
  assert.equal(scrubbedLog.attributes?.email, '[REDACTED]');
  assert.equal(scrubbedLog.attributes?.authorization, '[REDACTED]');
  assert.equal(scrubbedLog.attributes?.route, '/api/auth/request-otp');
});

test('Sentry runtime configs enforce 384MB server guardrails, logs, session replay, and instrumentation hooks', () => {
  const serverCfg = fs.readFileSync(path.join(root, 'sentry.server.config.ts'), 'utf8');
  assert.ok(!serverCfg.includes('nodeProfilingIntegration'));
  assert.ok(serverCfg.includes('sendDefaultPii: false'));
  assert.ok(serverCfg.includes('release:'));
  assert.ok(serverCfg.includes('scrubSentryEvent'));
  assert.ok(serverCfg.includes('scrubSentryLog'));
  assert.ok(serverCfg.includes('serveTunnelIntegration'));
  assert.ok(serverCfg.includes('consoleLoggingIntegration'));
  assert.ok(serverCfg.includes('nodeRuntimeMetricsIntegration'));

  const clientCfg = fs.readFileSync(path.join(root, 'instrumentation-client.ts'), 'utf8');
  assert.ok(!clientCfg.includes('import * as Sentry'));
  assert.ok(!clientCfg.includes('feedbackIntegration'));
  assert.ok(!/import\s*\{[^}]*\breplayIntegration\b[^}]*\}\s*from/.test(clientCfg));
  assert.ok(clientCfg.includes('sendDefaultPii: false'));
  assert.ok(clientCfg.includes('release:'));
  assert.ok(clientCfg.includes("import('@/lib/sentryLazyReplay')"));
  assert.ok(clientCfg.includes('requestIdleCallback'));
  assert.ok(clientCfg.includes('replaysSessionSampleRate'));
  assert.ok(clientCfg.includes('replaysOnErrorSampleRate'));
  assert.ok(clientCfg.includes('consoleLoggingIntegration'));
  assert.ok(clientCfg.includes('scrubSentryEvent'));
  assert.ok(clientCfg.includes('scrubSentryLog'));
  assert.ok(clientCfg.includes('tunnel: true'));
  assert.ok(clientCfg.includes('onRouterTransitionStart'));

  const lazyReplay = fs.readFileSync(path.join(root, 'lib/sentryLazyReplay.ts'), 'utf8');
  assert.ok(lazyReplay.includes("import('@sentry/replay')"));
  assert.ok(lazyReplay.includes('addIntegration'));
  assert.ok(lazyReplay.includes('maskAllText: true'));
  assert.ok(lazyReplay.includes('blockAllMedia: true'));

  const sentryClient = fs.readFileSync(path.join(root, 'lib/sentryClient.ts'), 'utf8');
  assert.ok(!sentryClient.includes('import * as Sentry'));
  assert.ok(sentryClient.includes('withScope'));
  assert.ok(sentryClient.includes('captureException'));

  const edgeCfg = fs.readFileSync(path.join(root, 'sentry.edge.config.ts'), 'utf8');
  assert.ok(edgeCfg.includes('sendDefaultPii: false'));
  assert.ok(edgeCfg.includes('release:'));
  assert.ok(edgeCfg.includes('scrubSentryEvent'));
  assert.ok(edgeCfg.includes('scrubSentryLog'));
  assert.ok(edgeCfg.includes('consoleLoggingIntegration'));

  const nextCfg = fs.readFileSync(path.join(root, 'next.config.mjs'), 'utf8');
  assert.ok(nextCfg.includes("process.env.SENTRY_PROJECT || 'scrolly-live'"));
  assert.ok(nextCfg.includes('excludeReplayIframe: true'));
  assert.ok(nextCfg.includes('excludeReplayShadowDOM: true'));
  assert.ok(!nextCfg.includes('excludeReplayCompressionWorker: true'));
  assert.ok(nextCfg.includes('Content-Security-Policy'));

  const adsTxt = fs.readFileSync(path.join(root, 'public/ads.txt'), 'utf8');
  assert.ok(adsTxt.trim().length > 0);
  const robotsTs = fs.readFileSync(path.join(root, 'app/robots.ts'), 'utf8');
  assert.ok(robotsTs.includes('sitemap'));

  const instrumentation = fs.readFileSync(path.join(root, 'instrumentation.ts'), 'utf8');
  assert.ok(instrumentation.includes('export const onRequestError = Sentry.captureRequestError'));
  assert.ok(instrumentation.includes('captureServerException'));
});

test('Sentry alert provisioning script covers new issues, 5xx spikes, and /api/db-status degradation', () => {
  assert.equal(SENTRY_ALERT_RULES.length, 3);
  const names = SENTRY_ALERT_RULES.map((r) => r.name).join(' | ');
  assert.ok(names.includes('New Production Issue'));
  assert.ok(names.includes('5xx'));
  assert.ok(names.includes('/api/db-status'));
  for (const rule of SENTRY_ALERT_RULES) {
    assert.ok(rule.frequency <= 5, `Rule ${rule.name} should notify within 5 minutes`);
  }
});
