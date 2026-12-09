import { beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('pg', () => ({
  Pool: vi.fn(() => ({
    query: vi.fn(() => {
      throw new Error('pg Pool.query must not be called in offline unit tests');
    }),
  })),
}));

import { POST as requestOtpPost } from '@/app/api/auth/request-otp/route';
import { GET as sessionGet } from '@/app/api/auth/session/route';
import { POST as verifyOtpPost } from '@/app/api/auth/verify-otp/route';
import { GET as profileGet, POST as profilePost } from '@/app/api/profile/route';
import { canonicalizeEmail, isValidEmailFormat, normalizeEmail } from '@/lib/auth';
import { getMemoryProfileMap, upsertProfileState } from '@/lib/dbActions';
import { consumeXpBudget } from '@/lib/rateLimit';

function resetInMemoryAuthAndXpStores() {
  delete process.env.DATABASE_URL;
  delete process.env.RESEND_API_KEY;
  globalThis.__scrollyRateLimitStore?.clear();
  globalThis.__scrollyXpBudgetStore?.clear();
  globalThis.__scrollyMemoryProfiles?.clear();
  globalThis.__scrollyMemoryUsersById?.clear();
  globalThis.__scrollyMemoryUserIdByEmail?.clear();
  globalThis.__scrollyMemorySessionsByHash?.clear();
  if (globalThis.__scrollyMemoryOtps) {
    globalThis.__scrollyMemoryOtps.length = 0;
  }
  globalThis.__scrollyMemoryUserActiveDate?.clear();
}

function jsonPost(url: string, body: unknown, extraHeaders: Record<string, string> = {}) {
  return new Request(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      host: 'localhost:3000',
      origin: 'http://localhost:3000',
      'x-forwarded-for': '203.0.113.42',
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  });
}

function extractCookiePair(setCookieHeader: string | null, cookieName: string): string | null {
  if (!setCookieHeader) return null;
  const regex = new RegExp(`(?:^|,\\s*)${cookieName}=([^;]+)`);
  const match = regex.exec(setCookieHeader);
  return match ? `${cookieName}=${match[1]}` : null;
}

beforeEach(() => {
  resetInMemoryAuthAndXpStores();
});

describe('auth email normalization and validation', () => {
  test('normalizes and canonicalizes Gmail dots, +tags, and googlemail.com', () => {
    expect(normalizeEmail('  Alice.Dev+Scrolly@Gmail.COM ')).toBe('alice.dev+scrolly@gmail.com');
    expect(canonicalizeEmail('Alice.Dev+Scrolly@Gmail.com')).toBe('alicedev@gmail.com');
    expect(canonicalizeEmail('a.b.c+test@googlemail.com')).toBe('abc@gmail.com');
    expect(canonicalizeEmail('user.name+tag@example.org')).toBe('user.name@example.org');
  });

  test('validates email format boundaries', () => {
    expect(isValidEmailFormat('explorer@example.com')).toBe(true);
    expect(isValidEmailFormat('not-an-email')).toBe(false);
    expect(isValidEmailFormat('a@b.c')).toBe(false);
    expect(isValidEmailFormat('a@b.co')).toBe(true);
  });
});

describe('auth OTP and session API contract', () => {
  test('rejects cross-origin OTP requests with 403', async () => {
    const req = jsonPost(
      'http://localhost:3000/api/auth/request-otp',
      { email: 'explorer@example.com', lang: 'en' },
      { origin: 'https://evil.example' },
    );
    const res = await requestOtpPost(req);
    expect(res.status).toBe(403);
  });

  test('issues dev OTP, rejects invalid code, and establishes signed session on valid code', async () => {
    const reqOtp = await requestOtpPost(
      jsonPost('http://localhost:3000/api/auth/request-otp', {
        email: 'Explorer.One@example.com',
        lang: 'en',
      }),
    );
    expect(reqOtp.status).toBe(200);
    const otpBody = await reqOtp.json();
    expect(otpBody.ok).toBe(true);
    expect(otpBody.devOtpCode).toMatch(/^\d{6}$/);

    const badVerify = await verifyOtpPost(
      jsonPost('http://localhost:3000/api/auth/verify-otp', {
        email: 'explorer.one@example.com',
        code: '000000',
        lang: 'en',
      }),
    );
    expect(badVerify.status).toBe(401);
    expect((await badVerify.json()).authenticated).toBe(false);

    const goodVerify = await verifyOtpPost(
      jsonPost('http://localhost:3000/api/auth/verify-otp', {
        email: 'explorer.one@example.com',
        code: otpBody.devOtpCode,
        guestId: 'device-auth-test-01',
        lang: 'en',
      }),
    );
    expect(goodVerify.status).toBe(200);
    const verifyBody = await goodVerify.json();
    expect(verifyBody.ok).toBe(true);
    expect(verifyBody.authenticated).toBe(true);
    expect(verifyBody.user?.email).toBe('explorer.one@example.com');

    const sessionCookie = extractCookiePair(goodVerify.headers.get('set-cookie'), 'scrolly_session');
    expect(sessionCookie).toBeTruthy();

    const sessionRes = await sessionGet(
      new Request('http://localhost:3000/api/auth/session', {
        headers: {
          cookie: sessionCookie!,
          'x-forwarded-for': '203.0.113.42',
        },
      }),
    );
    expect(sessionRes.status).toBe(200);
    const sessionBody = await sessionRes.json();
    expect(sessionBody.authenticated).toBe(true);
    expect(sessionBody.user?.id).toBe(verifyBody.user.id);
  });
});

describe('XP budget and profile ownership integrity', () => {
  test('consumeXpBudget caps XP within the 10-minute rolling window at 600', () => {
    const actor = 'device-xp-budget-01';
    expect(consumeXpBudget(actor, 250)).toBe(250);
    expect(consumeXpBudget(actor, 250)).toBe(250);
    expect(consumeXpBudget(actor, 250)).toBe(100);
    expect(consumeXpBudget(actor, 100)).toBe(0);
  });

  test('upsertProfileState bounds each sync to +150 XP and respects the rolling 600 XP budget', async () => {
    const deviceId = 'device-xp-cap-01';

    const first = await upsertProfileState({ deviceId, xp: 5000 });
    expect(first.profile?.xp).toBe(150);

    await upsertProfileState({ deviceId, xp: 5000 });
    await upsertProfileState({ deviceId, xp: 5000 });
    const fourth = await upsertProfileState({ deviceId, xp: 5000 });
    expect(fourth.profile?.xp).toBe(600);

    const fifth = await upsertProfileState({ deviceId, xp: 9999 });
    expect(fifth.profile?.xp).toBe(600);
  });

  test('GET and POST /api/profile reject unauthorized access to a user-owned device profile', async () => {
    const deviceId = 'device-owned-01';
    getMemoryProfileMap().set(deviceId, {
      deviceId,
      userId: 'user-owner-123',
      username: 'Owner',
      handle: 'owner',
      xp: 320,
      weeklyXp: 320,
      dailyBestScore: 0,
      lastDailyQuizDate: '',
      streak: 3,
      lastVisitDate: '2026-12-09',
      seenIds: [],
      favoriteIds: [],
      likedIds: [],
      vocabNotebook: [],
      categoryWeights: {},
      categoryAccuracy: {},
      badges: [],
      updatedAt: new Date().toISOString(),
    });

    const getRes = await profileGet(
      new Request(`http://localhost:3000/api/profile?deviceId=${deviceId}`, {
        headers: { 'x-forwarded-for': '203.0.113.42' },
      }),
    );
    expect(getRes.status).toBe(403);

    const postRes = await profilePost(
      jsonPost('http://localhost:3000/api/profile', {
        deviceId,
        xp: 99999,
      }),
    );
    expect(postRes.status).toBe(403);
  });
});
