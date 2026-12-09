import assert from 'node:assert/strict';
import test from 'node:test';
import { NextResponse } from 'next/server';
import './helpers/register-loader.mjs';
import {
  checkRateLimit,
  consumeXpBudget,
  extractClientIp,
  isValidIpAddress,
} from '@/lib/rateLimit';
import {
  computeOpaquePublicLeaderboardId,
  DEVICE_COOKIE_NAME,
  DUEL_ACTOR_COOKIE_NAME,
  enforceSameOrigin,
  getSigningSecret,
  isSigningSecretConfigured,
  mintDuelActorId,
  readCookieValue,
  readJsonBodyWithLimit,
  readSignedDeviceIdFromRequest,
  readSignedDuelActorFromRequest,
  setSignedDeviceCookie,
  setSignedDuelActorCookie,
  signScopedToken,
  timingSafeStringEqual,
  verifyAdminBearerSecret,
  verifyScopedToken,
} from '@/lib/requestSecurity';

function withEnv<T>(
  overrides: Record<string, string | undefined>,
  fn: () => T | Promise<T>
): Promise<T> {
  const env = process.env as Record<string, string | undefined>;
  const previous: Record<string, string | undefined> = {};
  for (const key of Object.keys(overrides)) {
    previous[key] = env[key];
    if (overrides[key] === undefined) {
      delete env[key];
    } else {
      env[key] = overrides[key];
    }
  }
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const key of Object.keys(overrides)) {
        if (previous[key] === undefined) {
          delete env[key];
        } else {
          env[key] = previous[key];
        }
      }
    });
}

test('signScopedToken and verifyScopedToken round-trip and reject tampered or cross-scope tokens', () => {
  const deviceToken = signScopedToken('device', 'dev-abc-12345');
  assert.equal(verifyScopedToken('device', deviceToken), 'dev-abc-12345');
  assert.equal(verifyScopedToken('actor', deviceToken), null);
  assert.equal(verifyScopedToken('device', `${deviceToken}x`), null);
  assert.equal(verifyScopedToken('device', 'unsigned-value'), null);
  assert.equal(verifyScopedToken('device', ''), null);
  assert.equal(verifyScopedToken('device', null), null);
});

test('signed device and duel actor cookies round-trip through NextResponse and Request headers', () => {
  const req = new Request('https://scrolly.live/api/profile', { method: 'POST' });
  const res = NextResponse.json({ ok: true });

  setSignedDeviceCookie(res, 'device-test-9999', req);
  const actorId = mintDuelActorId();
  setSignedDuelActorCookie(res, actorId, req);

  const deviceCookie = res.cookies.get(DEVICE_COOKIE_NAME)?.value;
  const actorCookie = res.cookies.get(DUEL_ACTOR_COOKIE_NAME)?.value;
  assert.ok(deviceCookie);
  assert.ok(actorCookie);

  const followUp = new Request('https://scrolly.live/api/profile', {
    headers: {
      cookie: `${DEVICE_COOKIE_NAME}=${encodeURIComponent(deviceCookie)}; ${DUEL_ACTOR_COOKIE_NAME}=${encodeURIComponent(actorCookie)}`,
    },
  });

  assert.equal(readCookieValue(followUp, DEVICE_COOKIE_NAME), deviceCookie);
  assert.equal(readSignedDeviceIdFromRequest(followUp), 'device-test-9999');
  assert.equal(readSignedDuelActorFromRequest(followUp), actorId);
});

test('computeOpaquePublicLeaderboardId returns deterministic lb_<16-hex> identifiers', () => {
  const first = computeOpaquePublicLeaderboardId('device-alpha');
  const second = computeOpaquePublicLeaderboardId('device-alpha');
  const other = computeOpaquePublicLeaderboardId('device-beta');
  assert.match(first, /^lb_[0-9a-f]{16}$/);
  assert.equal(first, second);
  assert.notEqual(first, other);
});

test('enforceSameOrigin allows safe methods and trusted origins, and blocks cross-site/untrusted origins', async () => {
  const getReq = new Request('https://scrolly.live/api/facts', { method: 'GET' });
  assert.equal(enforceSameOrigin(getReq), null);

  const allowedPost = new Request('https://scrolly.live/api/auth/request-otp', {
    method: 'POST',
    headers: { origin: 'https://scrolly.live' },
  });
  assert.equal(enforceSameOrigin(allowedPost), null);

  const crossSitePost = new Request('https://scrolly.live/api/auth/request-otp', {
    method: 'POST',
    headers: { 'sec-fetch-site': 'cross-site' },
  });
  const crossSiteRes = enforceSameOrigin(crossSitePost);
  assert.ok(crossSiteRes);
  assert.equal(crossSiteRes.status, 403);
  assert.deepEqual(await crossSiteRes.json(), { ok: false, error: 'forbidden_origin' });

  const evilOriginPost = new Request('https://scrolly.live/api/auth/request-otp', {
    method: 'POST',
    headers: { origin: 'https://evil.example.com' },
  });
  const evilOriginRes = enforceSameOrigin(evilOriginPost);
  assert.ok(evilOriginRes);
  assert.equal(evilOriginRes.status, 403);

  const evilRefererPost = new Request('https://scrolly.live/api/auth/request-otp', {
    method: 'POST',
    headers: { referer: 'https://evil.example.com/phish' },
  });
  const evilRefererRes = enforceSameOrigin(evilRefererPost);
  assert.ok(evilRefererRes);
  assert.equal(evilRefererRes.status, 403);
});

test('readJsonBodyWithLimit parses valid JSON objects and enforces size and format limits', async () => {
  const validReq = new Request('https://scrolly.live/api/test', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'user@example.com' }),
  });
  const valid = await readJsonBodyWithLimit<{ email: string }>(validReq, 1024);
  assert.equal(valid.ok, true);
  if (valid.ok) assert.equal(valid.data.email, 'user@example.com');

  const arrayReq = new Request('https://scrolly.live/api/test', {
    method: 'POST',
    body: JSON.stringify(['not-an-object']),
  });
  const arrayRes = await readJsonBodyWithLimit(arrayReq, 1024);
  assert.deepEqual(arrayRes, { ok: false, status: 400, error: 'invalid_json' });

  const invalidJsonReq = new Request('https://scrolly.live/api/test', {
    method: 'POST',
    body: '{broken',
  });
  const invalidRes = await readJsonBodyWithLimit(invalidJsonReq, 1024);
  assert.deepEqual(invalidRes, { ok: false, status: 400, error: 'invalid_json' });

  const oversizedReq = new Request('https://scrolly.live/api/test', {
    method: 'POST',
    body: JSON.stringify({ pad: 'a'.repeat(512) }),
  });
  const oversizedRes = await readJsonBodyWithLimit(oversizedReq, 64);
  assert.deepEqual(oversizedRes, { ok: false, status: 413, error: 'payload_too_large' });

  const emptyReq = new Request('https://scrolly.live/api/test', {
    method: 'POST',
    body: '',
  });
  const emptyAllowed = await readJsonBodyWithLimit(emptyReq, 1024, { allowEmpty: true });
  assert.deepEqual(emptyAllowed, { ok: true, data: {} });
});

test('verifyAdminBearerSecret and timingSafeStringEqual validate secrets safely', () => {
  assert.equal(timingSafeStringEqual('secret-a', 'secret-a'), true);
  assert.equal(timingSafeStringEqual('secret-a', 'secret-b'), false);

  const prevAdmin = process.env.ADMIN_API_SECRET;
  const prevCron = process.env.CRON_SECRET;
  try {
    process.env.ADMIN_API_SECRET = 'test-admin-secret-value';
    delete process.env.CRON_SECRET;

    const okReq = new Request('https://scrolly.live/api/admin', {
      headers: { authorization: 'Bearer test-admin-secret-value' },
    });
    const badReq = new Request('https://scrolly.live/api/admin', {
      headers: { authorization: 'Bearer wrong-secret' },
    });
    const missingReq = new Request('https://scrolly.live/api/admin');

    assert.equal(verifyAdminBearerSecret(okReq), true);
    assert.equal(verifyAdminBearerSecret(badReq), false);
    assert.equal(verifyAdminBearerSecret(missingReq), false);
  } finally {
    if (prevAdmin === undefined) delete process.env.ADMIN_API_SECRET;
    else process.env.ADMIN_API_SECRET = prevAdmin;
    if (prevCron === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prevCron;
  }
});

test('rateLimit helpers validate IPs, extract client IP, enforce rate limits, and cap XP budgets', () => {
  assert.equal(isValidIpAddress('203.0.113.10'), true);
  assert.equal(isValidIpAddress('::ffff:203.0.113.10'), true);
  assert.equal(isValidIpAddress('2001:db8::1'), true);
  assert.equal(isValidIpAddress('not-an-ip'), false);
  assert.equal(isValidIpAddress('999.0.0.1'), false);

  const prevTrustCf = process.env.TRUST_CF_CONNECTING_IP;
  const prevTrustRealIp = process.env.TRUST_X_REAL_IP;
  delete process.env.TRUST_CF_CONNECTING_IP;
  delete process.env.TRUST_X_REAL_IP;

  try {
    const cfReq = new Request('https://scrolly.live/api/facts', {
      headers: {
        'cf-ray': '0123456789abcdef-IST',
        'cf-connecting-ip': '198.51.100.7',
        'x-forwarded-for': '192.0.2.1, 203.0.113.9',
      },
    });
    assert.equal(extractClientIp(cfReq), '203.0.113.9');
    process.env.TRUST_CF_CONNECTING_IP = 'true';
    assert.equal(extractClientIp(cfReq), '198.51.100.7');
    delete process.env.TRUST_CF_CONNECTING_IP;

    const xffReq = new Request('https://scrolly.live/api/facts', {
      headers: { 'x-forwarded-for': '192.0.2.1, 203.0.113.9' },
    });
    assert.equal(extractClientIp(xffReq), '203.0.113.9');

    const realIpReq = new Request('https://scrolly.live/api/facts', {
      headers: { 'x-real-ip': '198.51.100.22' },
    });
    assert.equal(extractClientIp(realIpReq), 'unknown');
    process.env.TRUST_X_REAL_IP = 'true';
    assert.equal(extractClientIp(realIpReq), '198.51.100.22');
    delete process.env.TRUST_X_REAL_IP;

    assert.equal(extractClientIp(new Request('https://scrolly.live/api/facts')), 'unknown');
  } finally {
    if (prevTrustCf === undefined) delete process.env.TRUST_CF_CONNECTING_IP;
    else process.env.TRUST_CF_CONNECTING_IP = prevTrustCf;
    if (prevTrustRealIp === undefined) delete process.env.TRUST_X_REAL_IP;
    else process.env.TRUST_X_REAL_IP = prevTrustRealIp;
  }

  const key = `unit_rl_test_${Date.now()}`;
  assert.deepEqual(checkRateLimit(key, 2, 60_000), { allowed: true, retryAfterSec: 0 });
  assert.deepEqual(checkRateLimit(key, 2, 60_000), { allowed: true, retryAfterSec: 0 });
  const blocked = checkRateLimit(key, 2, 60_000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);

  const xpDevice = `xp-test-device-${Date.now()}`;
  assert.equal(consumeXpBudget(xpDevice, 400), 400);
  assert.equal(consumeXpBudget(xpDevice, 400), 200);
  assert.equal(consumeXpBudget(xpDevice, 50), 0);
});

test('production without signing secrets fails closed on verification while signing and getSigningSecret still throw', async () => {
  const errorCalls: unknown[][] = [];
  const originalConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    errorCalls.push(args);
  };

  try {
    await withEnv(
      {
        NODE_ENV: 'production',
        AUTH_SECRET: undefined,
        SESSION_SECRET: undefined,
      },
      () => {
        assert.equal(isSigningSecretConfigured(), false);

        assert.throws(() => getSigningSecret(), /AUTH_SECRET/);
        assert.throws(() => signScopedToken('device', 'device-1234'), /AUTH_SECRET/);
        assert.throws(() => computeOpaquePublicLeaderboardId('device-1234'), /AUTH_SECRET/);

        assert.equal(verifyScopedToken('device', 'device-1234.fakesignature'), null);
        assert.equal(verifyScopedToken('actor', 'actor-12345678.fakesignature'), null);

        const deviceRequest = new Request('https://scrolly.live/api/leaderboard', {
          headers: {
            cookie: `${DEVICE_COOKIE_NAME}=device-1234.fakesignature`,
          },
        });
        assert.equal(readSignedDeviceIdFromRequest(deviceRequest), null);

        const actorRequest = new Request('https://scrolly.live/api/duels/ABC123', {
          headers: {
            cookie: `${DUEL_ACTOR_COOKIE_NAME}=actor-12345678.fakesignature`,
          },
        });
        assert.equal(readSignedDuelActorFromRequest(actorRequest), null);

        assert.equal(
          errorCalls.length,
          1,
          'missing signing secret warning should be logged once and deduplicated'
        );
      }
    );
  } finally {
    console.error = originalConsoleError;
  }
});

test('isSigningSecretConfigured and token signing/verification work with configured production secret and outside production', async () => {
  await withEnv(
    {
      NODE_ENV: 'development',
      AUTH_SECRET: undefined,
      SESSION_SECRET: undefined,
    },
    () => {
      assert.equal(isSigningSecretConfigured(), true);
      const token = signScopedToken('device', 'dev-device-001');
      assert.equal(verifyScopedToken('device', token), 'dev-device-001');
    }
  );

  await withEnv(
    {
      NODE_ENV: 'production',
      AUTH_SECRET: 'a-very-strong-production-secret-at-least-32-chars',
      SESSION_SECRET: undefined,
    },
    () => {
      assert.equal(isSigningSecretConfigured(), true);
      const token = signScopedToken('device', 'prod-device-001');
      assert.equal(verifyScopedToken('device', token), 'prod-device-001');

      const req = new Request('https://scrolly.live/api/leaderboard', {
        headers: {
          cookie: `${DEVICE_COOKIE_NAME}=${encodeURIComponent(token)}`,
        },
      });
      assert.equal(readSignedDeviceIdFromRequest(req), 'prod-device-001');
    }
  );

  await withEnv(
    {
      NODE_ENV: 'production',
      AUTH_SECRET: '   ',
      SESSION_SECRET: 'another-strong-session-secret-with-32-plus-chars',
    },
    () => {
      assert.equal(isSigningSecretConfigured(), true);
    }
  );
});

test('instrumentation register aborts misconfigured production startup but skips phase-production-build', async () => {
  const instrumentation = await import('@/instrumentation');

  await withEnv(
    {
      NODE_ENV: 'production',
      NEXT_RUNTIME: 'nodejs',
      NEXT_PHASE: 'phase-production-build',
      AUTH_SECRET: undefined,
      SESSION_SECRET: undefined,
    },
    async () => {
      await assert.doesNotReject(() => instrumentation.register());
    }
  );

  await withEnv(
    {
      NODE_ENV: 'production',
      NEXT_RUNTIME: 'nodejs',
      NEXT_PHASE: undefined,
      AUTH_SECRET: undefined,
      SESSION_SECRET: undefined,
    },
    async () => {
      await assert.rejects(() => instrumentation.register(), /AUTH_SECRET/);
    }
  );
});

test('GET /api/db-status returns 503 degraded when signing secret is missing in production and limits signingSecretConfigured to admins', async () => {
  const route = await import('@/app/api/db-status/route');

  await withEnv(
    {
      NODE_ENV: 'production',
      AUTH_SECRET: undefined,
      SESSION_SECRET: undefined,
      DATABASE_URL: undefined,
      ADMIN_API_SECRET: 'test-admin-secret-123456',
    },
    async () => {
      const publicReq = new Request('https://scrolly.live/api/db-status', {
        headers: { 'x-forwarded-for': '203.0.113.10' },
      });
      const publicRes = await route.GET(publicReq);
      assert.equal(publicRes.status, 503);
      const publicBody = (await publicRes.json()) as Record<string, unknown>;
      assert.equal(publicBody.ok, false);
      assert.equal(publicBody.status, 'degraded');
      assert.equal('signingSecretConfigured' in publicBody, false);

      const adminReq = new Request('https://scrolly.live/api/db-status', {
        headers: {
          'x-forwarded-for': '203.0.113.11',
          authorization: 'Bearer test-admin-secret-123456',
        },
      });
      const adminRes = await route.GET(adminReq);
      assert.equal(adminRes.status, 503);
      const adminBody = (await adminRes.json()) as Record<string, unknown>;
      assert.equal(adminBody.ok, false);
      assert.equal(adminBody.status, 'degraded');
      assert.equal(adminBody.signingSecretConfigured, false);
    }
  );
});
