import assert from 'node:assert/strict';
import test from 'node:test';
import './helpers/register-loader.mjs';
import { POST as requestOtpPost } from '@/app/api/auth/request-otp/route';
import { POST as verifyOtpPost } from '@/app/api/auth/verify-otp/route';
import { SESSION_COOKIE_NAME } from '@/lib/auth';

function resetAuthMemoryStores() {
  globalThis.__scrollyRateLimitStore?.clear();
  globalThis.__scrollyMemoryUsersById?.clear();
  globalThis.__scrollyMemoryUserIdByEmail?.clear();
  globalThis.__scrollyMemorySessionsByHash?.clear();
  if (globalThis.__scrollyMemoryOtps) {
    globalThis.__scrollyMemoryOtps.length = 0;
  }
  globalThis.__scrollyMemoryUserActiveDate?.clear();
}

function makePostRequest(
  url: string,
  body: unknown,
  headers: Record<string, string> = {}
): Request {
  const rawBody = typeof body === 'string' ? body : JSON.stringify(body);
  return new Request(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'https://scrolly.live',
      'x-forwarded-for': '203.0.113.50',
      ...headers,
    },
    body: rawBody,
  });
}

test('auth OTP routes reject cross-origin requests with 403 forbidden_origin', async () => {
  resetAuthMemoryStores();

  const reqOtp = makePostRequest(
    'https://scrolly.live/api/auth/request-otp',
    { email: 'explorer@example.com', lang: 'en' },
    { origin: 'https://evil.example.com' }
  );
  const resOtp = await requestOtpPost(reqOtp);
  assert.equal(resOtp.status, 403);
  assert.deepEqual(await resOtp.json(), { ok: false, error: 'forbidden_origin' });

  const reqVerify = makePostRequest(
    'https://scrolly.live/api/auth/verify-otp',
    { email: 'explorer@example.com', code: '123456', lang: 'en' },
    { 'sec-fetch-site': 'cross-site' }
  );
  const resVerify = await verifyOtpPost(reqVerify);
  assert.equal(resVerify.status, 403);
  assert.deepEqual(await resVerify.json(), { ok: false, error: 'forbidden_origin' });
});

test('request-otp validates JSON syntax, body size, email format, and disposable domains', async () => {
  resetAuthMemoryStores();
  const prevDbUrl = process.env.DATABASE_URL;
  const prevResend = process.env.RESEND_API_KEY;
  delete process.env.DATABASE_URL;
  delete process.env.RESEND_API_KEY;

  try {
    const badJson = await requestOtpPost(
      makePostRequest('https://scrolly.live/api/auth/request-otp', '{bad-json', {
        'x-forwarded-for': '203.0.113.51',
      })
    );
    assert.equal(badJson.status, 400);

    const tooLarge = await requestOtpPost(
      makePostRequest(
        'https://scrolly.live/api/auth/request-otp',
        { email: `${'a'.repeat(5000)}@example.com` },
        { 'x-forwarded-for': '203.0.113.52' }
      )
    );
    assert.equal(tooLarge.status, 413);

    const badEmail = await requestOtpPost(
      makePostRequest(
        'https://scrolly.live/api/auth/request-otp',
        { email: 'not-an-email', lang: 'en' },
        { 'x-forwarded-for': '203.0.113.53' }
      )
    );
    assert.equal(badEmail.status, 400);
    const badEmailBody = (await badEmail.json()) as { ok: boolean; error?: string };
    assert.equal(badEmailBody.ok, false);

    const disposable = await requestOtpPost(
      makePostRequest(
        'https://scrolly.live/api/auth/request-otp',
        { email: 'throwaway@mailinator.com', lang: 'en' },
        { 'x-forwarded-for': '203.0.113.54' }
      )
    );
    assert.equal(disposable.status, 400);
    const disposableBody = (await disposable.json()) as { ok: boolean; error?: string };
    assert.equal(disposableBody.ok, false);
  } finally {
    if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
    if (prevResend !== undefined) process.env.RESEND_API_KEY = prevResend;
  }
});

test('full in-memory OTP flow issues devOtpCode, rate-limits bursts, rejects bad codes, and sets session cookie', async () => {
  resetAuthMemoryStores();
  const prevDbUrl = process.env.DATABASE_URL;
  const prevResend = process.env.RESEND_API_KEY;
  delete process.env.DATABASE_URL;
  delete process.env.RESEND_API_KEY;

  try {
    const email = 'science.reader@example.com';

    // 1. Request OTP
    const otpRes = await requestOtpPost(
      makePostRequest(
        'https://scrolly.live/api/auth/request-otp',
        { email, lang: 'en' },
        { 'x-forwarded-for': '203.0.113.60' }
      )
    );
    assert.equal(otpRes.status, 200);
    const otpBody = (await otpRes.json()) as {
      ok: boolean;
      delivery: string;
      devOtpCode?: string;
    };
    assert.equal(otpBody.ok, true);
    assert.equal(otpBody.delivery, 'dev_preview');
    assert.match(otpBody.devOtpCode || '', /^\d{6}$/);

    // 2. Immediate repeat request hits 429 burst limit
    const burstRes = await requestOtpPost(
      makePostRequest(
        'https://scrolly.live/api/auth/request-otp',
        { email, lang: 'en' },
        { 'x-forwarded-for': '203.0.113.60' }
      )
    );
    assert.equal(burstRes.status, 429);
    assert.ok(Number(burstRes.headers.get('retry-after')) >= 1);

    // 3. Invalid code format is rejected with 400
    const badFormatRes = await verifyOtpPost(
      makePostRequest(
        'https://scrolly.live/api/auth/verify-otp',
        { email, code: 'abc', lang: 'en' },
        { 'x-forwarded-for': '203.0.113.60' }
      )
    );
    assert.equal(badFormatRes.status, 400);

    // 4. Wrong 6-digit code is rejected with 401
    const wrongCode = otpBody.devOtpCode === '000000' ? '111111' : '000000';
    const wrongRes = await verifyOtpPost(
      makePostRequest(
        'https://scrolly.live/api/auth/verify-otp',
        { email, code: wrongCode, lang: 'en' },
        { 'x-forwarded-for': '203.0.113.60' }
      )
    );
    assert.equal(wrongRes.status, 401);
    const wrongBody = (await wrongRes.json()) as { ok: boolean; authenticated: boolean };
    assert.equal(wrongBody.ok, false);
    assert.equal(wrongBody.authenticated, false);

    // 5. Valid OTP succeeds and sets signed HttpOnly session cookie
    const okVerifyRes = await verifyOtpPost(
      makePostRequest(
        'https://scrolly.live/api/auth/verify-otp',
        { email, code: otpBody.devOtpCode, lang: 'en' },
        { 'x-forwarded-for': '203.0.113.60' }
      )
    );
    assert.equal(okVerifyRes.status, 200);
    const okVerifyBody = (await okVerifyRes.json()) as {
      ok: boolean;
      authenticated: boolean;
      user: { email: string } | null;
    };
    assert.equal(okVerifyBody.ok, true);
    assert.equal(okVerifyBody.authenticated, true);
    assert.equal(okVerifyBody.user?.email, email);

    const setCookie = okVerifyRes.headers.get('set-cookie') || '';
    assert.ok(setCookie.includes(`${SESSION_COOKIE_NAME}=`));
    assert.match(setCookie, /httponly/i);

    // 6. Replaying the consumed OTP code fails
    const replayRes = await verifyOtpPost(
      makePostRequest(
        'https://scrolly.live/api/auth/verify-otp',
        { email, code: otpBody.devOtpCode, lang: 'en' },
        { 'x-forwarded-for': '203.0.113.60' }
      )
    );
    assert.equal(replayRes.status, 400);
  } finally {
    if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
    if (prevResend !== undefined) process.env.RESEND_API_KEY = prevResend;
  }
});
