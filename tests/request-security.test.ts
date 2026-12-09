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
