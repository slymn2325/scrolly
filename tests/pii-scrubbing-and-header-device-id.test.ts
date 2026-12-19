import assert from 'node:assert/strict';
import test from 'node:test';
import './helpers/register-loader.mjs';

const prevDatabaseUrl = process.env.DATABASE_URL;
delete process.env.DATABASE_URL;

const eventsRoute = await import('@/app/api/events/route');
const profileRoute = await import('@/app/api/profile/route');
const authSessionRoute = await import('@/app/api/auth/session/route');
const dailyGuessRoute = await import('@/app/api/daily-guess/route');
const dailyTripleRoute = await import('@/app/api/daily-triple/route');
const friendLeaguesRoute = await import('@/app/api/friend-leagues/route');
const srsRoute = await import('@/app/api/srs/route');
const leaderboardRoute = await import('@/app/api/leaderboard/route');
const contactRoute = await import('@/app/api/contact/route');
const requestOtpRoute = await import('@/app/api/auth/request-otp/route');
const dbActions = await import('@/lib/dbActions');
const mailer = await import('@/lib/mailer');
const piiScrub = await import('@/lib/piiScrub');
const requestSecurity = await import('@/lib/requestSecurity');
const telemetry = await import('@/lib/telemetry');
const { loadSeedFactsFromDisk } = await import('@/lib/db');

test.after(() => {
  if (prevDatabaseUrl !== undefined) {
    process.env.DATABASE_URL = prevDatabaseUrl;
  }
});

const ORIGIN = 'http://localhost:3000';
let ipSeq = 1;

function nextIp(): string {
  const octet3 = Math.floor(ipSeq / 250) % 250;
  const octet4 = (ipSeq++ % 250) + 1;
  return `10.88.${octet3}.${octet4}`;
}

function makeHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    origin: ORIGIN,
    host: 'localhost:3000',
    'x-forwarded-for': nextIp(),
    ...extra,
  };
}

function extractDeviceCookiePair(res: Response): string {
  const setCookie = res.headers.get('set-cookie') || '';
  const match = new RegExp(`${requestSecurity.DEVICE_COOKIE_NAME}=([^;]+)`).exec(setCookie);
  assert.ok(
    match?.[1],
    `Expected ${requestSecurity.DEVICE_COOKIE_NAME} Set-Cookie header, got: ${setCookie}`
  );
  return `${requestSecurity.DEVICE_COOKIE_NAME}=${match[1]}`;
}

function assertNoDeviceCookieSet(res: Response): void {
  const setCookie = res.headers.get('set-cookie') || '';
  assert.equal(
    setCookie.includes(`${requestSecurity.DEVICE_COOKIE_NAME}=`),
    false,
    `Expected no ${requestSecurity.DEVICE_COOKIE_NAME} Set-Cookie header, got: ${setCookie}`
  );
}

test('sanitizeEventMeta strips unknown keys, redacts PII, preserves allowlisted keys, and enforces 2048-byte cap', () => {
  const dirty = {
    correct: true,
    award_xp: true,
    xp_awarded: 15,
    surface: 'Contact alice@example.com with Bearer secretTokenValue12345 and otp=654321',
    page: 'single_fact',
    email: 'alice@example.com',
    userEmail: 'bob@example.org',
    authorization: 'Bearer topSecretToken999',
    unapproved_key: 'should-be-dropped',
    deviceId: 'raw-device-id-12345',
  };

  const json = eventsRoute.sanitizeEventMeta(dirty);
  const parsed = JSON.parse(json) as Record<string, unknown>;

  assert.equal(parsed.correct, true);
  assert.equal(parsed.award_xp, true);
  assert.equal(parsed.xp_awarded, 15);
  assert.equal(parsed.page, 'single_fact');
  assert.equal(parsed.email, undefined);
  assert.equal(parsed.userEmail, undefined);
  assert.equal(parsed.authorization, undefined);
  assert.equal(parsed.unapproved_key, undefined);
  assert.equal(parsed.deviceId, undefined);

  assert.ok(typeof parsed.surface === 'string');
  assert.ok(!parsed.surface.includes('alice@example.com'));
  assert.ok(!parsed.surface.includes('secretTokenValue12345'));
  assert.ok(!parsed.surface.includes('654321'));
  assert.ok(parsed.surface.includes('[REDACTED_EMAIL]'));
  assert.ok(parsed.surface.includes('[REDACTED_TOKEN]'));
  assert.ok(parsed.surface.includes('[REDACTED_OTP]'));

  // Oversized allowed string triggers 2048-byte cap
  const oversized = eventsRoute.sanitizeEventMeta({
    surface: 'x'.repeat(2500),
  });
  assert.equal(oversized, JSON.stringify({ truncated: true }));
  assert.ok(Buffer.byteLength(oversized, 'utf8') <= 2048);

  // Oversized unapproved key is stripped BEFORE byte-cap check so valid keys survive
  const withHugeUnknown = eventsRoute.sanitizeEventMeta({
    correct: true,
    award_xp: true,
    huge_unapproved_blob: 'y'.repeat(5000),
  });
  const parsedHugeUnknown = JSON.parse(withHugeUnknown) as Record<string, unknown>;
  assert.equal(parsedHugeUnknown.correct, true);
  assert.equal(parsedHugeUnknown.award_xp, true);
  assert.equal(parsedHugeUnknown.huge_unapproved_blob, undefined);
});

test('POST /api/events scrubs metadata on in-memory fallback path (memGrowthEvents) and preserves XP calculation', async () => {
  const prevDb = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const seedFact = loadSeedFactsFromDisk().find((f) => typeof f.slug === 'string' && f.slug.length > 0);
    assert.ok(seedFact?.slug);

    const deviceId = `mem-scrub-dev-${Date.now()}`;
    const memGrowthEvents = dbActions.getMemoryGrowthEvents();
    const beforeLen = memGrowthEvents.length;

    const res = await eventsRoute.POST(
      new Request(`${ORIGIN}/api/events`, {
        method: 'POST',
        headers: makeHeaders({ 'content-type': 'application/json' }),
        body: JSON.stringify({
          device_id: deviceId,
          events: [
            {
              device_id: deviceId,
              fact_slug: 'session_landing',
              category: 'growth',
              event_type: 'session_landing',
              meta: {
                surface: 'landing alice@example.com Bearer tokensecret9999',
                email: 'alice@example.com',
                unknown_leak: 'secret-value',
              },
            },
            {
              device_id: deviceId,
              fact_slug: seedFact.slug,
              category: seedFact.category || 'science',
              event_type: 'quiz_answer',
              meta: {
                correct: true,
                award_xp: true,
                secret_note: 'should-not-exist',
              },
            },
          ],
        }),
      })
    );

    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean; xpAwarded: number };
    assert.equal(body.ok, true);
    assert.equal(body.xpAwarded, 15);

    assert.equal(memGrowthEvents.length, beforeLen + 1);
    const stored = memGrowthEvents[memGrowthEvents.length - 1];
    const serialized = JSON.stringify(stored.meta);
    assert.ok(!serialized.includes('alice@example.com'));
    assert.ok(!serialized.includes('tokensecret9999'));
    assert.ok(!serialized.includes('secret-value'));
    assert.equal(stored.meta.email, undefined);
    assert.equal(stored.meta.unknown_leak, undefined);
    assert.ok(String(stored.meta.surface).includes('[REDACTED_EMAIL]'));
  } finally {
    if (prevDb !== undefined) process.env.DATABASE_URL = prevDb;
  }
});

test('POST /api/events scrubs metadata on Postgres path for both fact_events and growth_events', async () => {
  const prevDb = process.env.DATABASE_URL;
  const g = globalThis as unknown as {
    __scrollyPgPool?: unknown;
    __scrollySchemaReadyPromise?: Promise<void>;
  };
  const prevPool = g.__scrollyPgPool;
  const prevReady = g.__scrollySchemaReadyPromise;

  const capturedFactMeta: string[] = [];
  const capturedGrowthMeta: string[] = [];

  const mockPool = {
    async query(sql: string, params: unknown[] = []) {
      const norm = sql.replace(/\s+/g, ' ').trim();
      if (norm.startsWith('INSERT INTO growth_events')) {
        capturedGrowthMeta.push(...((params[8] as string[]) ?? []));
        return { rows: [], rowCount: capturedGrowthMeta.length };
      }
      if (norm.startsWith('INSERT INTO fact_events')) {
        capturedFactMeta.push(...((params[5] as string[]) ?? []));
        return { rows: [], rowCount: capturedFactMeta.length };
      }
      if (norm.startsWith('SELECT') && norm.includes('EXISTS (SELECT 1 FROM profiles')) {
        return { rows: [{ has_state: false }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  process.env.DATABASE_URL = 'postgresql://mock:mock@localhost:5432/scrolly';
  g.__scrollyPgPool = mockPool;
  g.__scrollySchemaReadyPromise = Promise.resolve();

  try {
    const seedFact = loadSeedFactsFromDisk().find((f) => typeof f.slug === 'string' && f.slug.length > 0);
    assert.ok(seedFact?.slug);

    const deviceId = `pg-scrub-dev-${Date.now()}`;
    const res = await eventsRoute.POST(
      new Request(`${ORIGIN}/api/events`, {
        method: 'POST',
        headers: makeHeaders({ 'content-type': 'application/json' }),
        body: JSON.stringify({
          device_id: deviceId,
          events: [
            {
              device_id: deviceId,
              fact_slug: 'session_landing',
              category: 'growth',
              event_type: 'session_landing',
              meta: {
                page: 'home_user@example.com',
                unapproved: 'drop-me',
                email: 'user@example.com',
              },
            },
            {
              device_id: deviceId,
              fact_slug: seedFact.slug,
              category: seedFact.category || 'science',
              event_type: 'quiz_answer',
              meta: {
                correct: true,
                award_xp: true,
                surface: 'Bearer secretBearerToken1234',
                userEmail: 'leak@example.com',
              },
            },
          ],
        }),
      })
    );

    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean; xpAwarded: number };
    assert.equal(body.ok, true);
    assert.equal(body.xpAwarded, 15);

    assert.equal(capturedGrowthMeta.length, 1);
    assert.ok(!capturedGrowthMeta[0].includes('user@example.com'));
    assert.ok(!capturedGrowthMeta[0].includes('drop-me'));
    assert.ok(capturedGrowthMeta[0].includes('[REDACTED_EMAIL]'));

    assert.equal(capturedFactMeta.length, 1);
    const factMetaParsed = JSON.parse(capturedFactMeta[0]) as Record<string, unknown>;
    assert.equal(factMetaParsed.correct, true);
    assert.equal(factMetaParsed.award_xp, true);
    assert.equal(factMetaParsed.userEmail, undefined);
    assert.ok(!capturedFactMeta[0].includes('secretBearerToken1234'));
    assert.ok(!capturedFactMeta[0].includes('leak@example.com'));
  } finally {
    g.__scrollyPgPool = prevPool;
    g.__scrollySchemaReadyPromise = prevReady;
    if (prevDb === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = prevDb;
    }
  }
});

test('trackEvent in lib/telemetry.ts never pushes raw emails, tokens, or unapproved keys to window.dataLayer or window.gtag', async () => {
  const prevWindow = (globalThis as unknown as { window?: unknown }).window;
  const prevFetch = globalThis.fetch;

  const dataLayer: Array<Record<string, unknown> | unknown[]> = [];
  const gtagCalls: Array<unknown[]> = [];
  const localStorageMap = new Map<string, string>();

  const mockWindow = {
    dataLayer,
    gtag: (...args: unknown[]) => {
      gtagCalls.push(args);
    },
    localStorage: {
      getItem: (k: string) => localStorageMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        localStorageMap.set(k, v);
      },
      removeItem: (k: string) => {
        localStorageMap.delete(k);
      },
    },
    location: { href: 'https://scrolly.live/', protocol: 'https:' },
    addEventListener: () => {},
  };

  (globalThis as unknown as { window: unknown }).window = mockWindow;
  globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true }), { status: 200 })) as typeof fetch;

  try {
    await telemetry.trackEvent('space-fact', 'science', 'quiz_answer', {
      correct: true,
      award_xp: true,
      surface: 'detail_mini_quiz alice@example.com Bearer mySecretJwtToken123',
      email: 'alice@example.com',
      secretToken: 'should-be-dropped',
      unapprovedField: 'nope',
    });

    assert.equal(dataLayer.length, 1);
    const dlEntry = dataLayer[0] as Record<string, unknown>;
    const dlSerialized = JSON.stringify(dlEntry);
    assert.ok(!dlSerialized.includes('alice@example.com'));
    assert.ok(!dlSerialized.includes('mySecretJwtToken123'));
    assert.ok(!dlSerialized.includes('should-be-dropped'));
    assert.ok(!dlSerialized.includes('nope'));
    assert.equal(dlEntry.correct, true);
    assert.equal(dlEntry.award_xp, true);
    assert.equal(dlEntry.email, undefined);
    assert.equal(dlEntry.secretToken, undefined);
    assert.equal(dlEntry.unapprovedField, undefined);
    assert.ok(String(dlEntry.surface).includes('[REDACTED_EMAIL]'));
    assert.ok(String(dlEntry.surface).includes('[REDACTED_TOKEN]'));

    assert.equal(gtagCalls.length, 1);
    const gtagPayload = gtagCalls[0][2] as Record<string, unknown>;
    const gtagSerialized = JSON.stringify(gtagPayload);
    assert.ok(!gtagSerialized.includes('alice@example.com'));
    assert.ok(!gtagSerialized.includes('mySecretJwtToken123'));
    assert.ok(!gtagSerialized.includes('should-be-dropped'));
    assert.equal(gtagPayload.correct, true);
    assert.equal(gtagPayload.award_xp, true);
    assert.equal(gtagPayload.email, undefined);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevWindow === undefined) {
      delete (globalThis as unknown as { window?: unknown }).window;
    } else {
      (globalThis as unknown as { window?: unknown }).window = prevWindow;
    }
  }
});

test('lib/mailer.ts never logs raw email addresses or unredacted Resend error payloads', async () => {
  const prevKey = process.env.RESEND_API_KEY;
  const prevFetch = globalThis.fetch;
  const prevConsoleError = console.error;
  const prevConsoleInfo = console.info;

  const loggedErrors: string[] = [];
  console.error = (...args: unknown[]) => {
    loggedErrors.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
  };
  console.info = () => {};

  process.env.RESEND_API_KEY = 're_test_key_123456789';
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        name: 'validation_error',
        message: 'Cannot deliver to private.user@example.com with Bearer secretProviderTok123',
        raw_secret_field: 'private.user@example.com',
      }),
      { status: 422 }
    )) as typeof fetch;

  try {
    const result = await mailer.sendOtpEmail({
      to: 'private.user@example.com',
      code: '918273',
      lang: 'en',
    });
    assert.equal(result.ok, false);
    assert.equal(result.errorCode, 'resend_delivery_failed');

    const combined = loggedErrors.join('\n');
    assert.ok(combined.includes('resend_delivery_failed'));
    assert.ok(!combined.includes('private.user@example.com'));
    assert.ok(!combined.includes('secretProviderTok123'));
    assert.ok(!combined.includes('raw_secret_field'));
    assert.ok(combined.includes('[REDACTED_EMAIL]'));
  } finally {
    console.error = prevConsoleError;
    console.info = prevConsoleInfo;
    globalThis.fetch = prevFetch;
    if (prevKey === undefined) {
      delete process.env.RESEND_API_KEY;
    } else {
      process.env.RESEND_API_KEY = prevKey;
    }
  }
});

test('app/api/contact/route.ts and app/api/auth/request-otp/route.ts scrub error logs on failures', async () => {
  const prevDb = process.env.DATABASE_URL;
  const g = globalThis as unknown as {
    __scrollyPgPool?: unknown;
    __scrollySchemaReadyPromise?: Promise<void>;
  };
  const prevPool = g.__scrollyPgPool;
  const prevReady = g.__scrollySchemaReadyPromise;
  const prevConsoleError = console.error;

  const loggedErrors: string[] = [];
  console.error = (...args: unknown[]) => {
    loggedErrors.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
  };

  process.env.DATABASE_URL = 'postgresql://mock:mock@localhost:5432/scrolly';
  g.__scrollySchemaReadyPromise = Promise.resolve();
  g.__scrollyPgPool = {
    async query() {
      const err = new Error('duplicate key for contact.victim@example.com otp=445566') as Error & {
        code?: string;
        detail?: string;
      };
      err.code = '23505';
      err.detail = 'Key (email)=(contact.victim@example.com) already exists';
      throw err;
    },
  };

  try {
    // 1. POST /api/contact DB catch block
    const contactRes = await contactRoute.POST(
      new Request(`${ORIGIN}/api/contact`, {
        method: 'POST',
        headers: makeHeaders({ 'content-type': 'application/json' }),
        body: JSON.stringify({
          name: 'Ada Lovelace',
          email: 'contact.victim@example.com',
          subject: 'General Inquiry',
          message: 'Hello this is a test contact message',
          lang: 'en',
        }),
      })
    );
    assert.equal(contactRes.status, 200);

    // 2. POST /api/auth/request-otp catch block
    const otpRes = await requestOtpRoute.POST(
      new Request(`${ORIGIN}/api/auth/request-otp`, {
        method: 'POST',
        headers: makeHeaders({ 'content-type': 'application/json' }),
        body: JSON.stringify({
          email: 'otp.victim@example.com',
          lang: 'en',
        }),
      })
    );
    assert.equal(otpRes.status, 500);

    const combined = loggedErrors.join('\n');
    assert.ok(!combined.includes('contact.victim@example.com'));
    assert.ok(!combined.includes('otp.victim@example.com'));
    assert.ok(!combined.includes('445566'));
    assert.ok(combined.includes('[REDACTED_EMAIL]'));
  } finally {
    console.error = prevConsoleError;
    g.__scrollyPgPool = prevPool;
    g.__scrollySchemaReadyPromise = prevReady;
    if (prevDb === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = prevDb;
    }
  }
});

test('migrated GET routes resolve device IDs via X-Scrolly-Device-Id header, signed cookie, and temporary query fallback', async () => {
  const freshGuestId = `header-guest-${Date.now()}`;

  // 1. First-visit guest bootstrap via same-origin X-Scrolly-Device-Id header (no query string, no cookie)
  const bootstrapSessionRes = await authSessionRoute.GET(
    new Request(`${ORIGIN}/api/auth/session`, {
      headers: makeHeaders({
        [piiScrub.DEVICE_ID_HEADER_NAME]: freshGuestId,
        'sec-fetch-site': 'same-origin',
      }),
    })
  );
  assert.equal(bootstrapSessionRes.status, 200);
  const bootstrapSessionBody = (await bootstrapSessionRes.json()) as {
    ok: boolean;
    guestId: string | null;
  };
  assert.equal(bootstrapSessionBody.ok, true);
  assert.equal(bootstrapSessionBody.guestId, freshGuestId);
  const signedCookie = extractDeviceCookiePair(bootstrapSessionRes);

  // Seed profile using signed cookie
  const saveProfileRes = await profileRoute.POST(
    new Request(`${ORIGIN}/api/profile`, {
      method: 'POST',
      headers: makeHeaders({
        'content-type': 'application/json',
        cookie: signedCookie,
      }),
      body: JSON.stringify({
        deviceId: freshGuestId,
        username: 'HeaderGuest',
      }),
    })
  );
  assert.equal(saveProfileRes.status, 200);

  // 2. Cookie-only GET /api/profile (NO query string, NO header) restores profile
  const cookieOnlyProfileRes = await profileRoute.GET(
    new Request(`${ORIGIN}/api/profile`, {
      headers: makeHeaders({ cookie: signedCookie }),
    })
  );
  assert.equal(cookieOnlyProfileRes.status, 200);
  const cookieOnlyProfileBody = (await cookieOnlyProfileRes.json()) as {
    ok: boolean;
    profile: { username?: string } | null;
  };
  assert.equal(cookieOnlyProfileBody.ok, true);
  assert.equal(cookieOnlyProfileBody.profile?.username, 'HeaderGuest');

  // 3. Cookie-only GET /api/auth/session (NO query string, NO header) restores guestId
  const cookieOnlySessionRes = await authSessionRoute.GET(
    new Request(`${ORIGIN}/api/auth/session`, {
      headers: makeHeaders({ cookie: signedCookie }),
    })
  );
  assert.equal(cookieOnlySessionRes.status, 200);
  const cookieOnlySessionBody = (await cookieOnlySessionRes.json()) as {
    ok: boolean;
    guestId: string | null;
  };
  assert.equal(cookieOnlySessionBody.guestId, freshGuestId);

  // 4. Cross-site X-Scrolly-Device-Id header is ignored (does NOT bootstrap or mint cookie)
  const crossSiteGuestId = `cross-site-guest-${Date.now()}`;
  const crossSiteRes = await authSessionRoute.GET(
    new Request(`${ORIGIN}/api/auth/session`, {
      headers: makeHeaders({
        [piiScrub.DEVICE_ID_HEADER_NAME]: crossSiteGuestId,
        'sec-fetch-site': 'cross-site',
      }),
    })
  );
  assert.equal(crossSiteRes.status, 200);
  assertNoDeviceCookieSet(crossSiteRes);
  const crossSiteBody = (await crossSiteRes.json()) as { guestId: string | null };
  assert.equal(crossSiteBody.guestId, null);

  // 5. Cookie-less X-Scrolly-Device-Id targeting existing persisted guest is rejected (403, no Set-Cookie)
  const takeoverProfileRes = await profileRoute.GET(
    new Request(`${ORIGIN}/api/profile`, {
      headers: makeHeaders({
        [piiScrub.DEVICE_ID_HEADER_NAME]: freshGuestId,
        'sec-fetch-site': 'same-origin',
      }),
    })
  );
  assert.equal(takeoverProfileRes.status, 403);
  assertNoDeviceCookieSet(takeoverProfileRes);

  // 6. Other migrated GET endpoints accept X-Scrolly-Device-Id for fresh bootstrap and mint signed cookie
  const freshForOtherEndpoints = `other-get-guest-${Date.now()}`;
  const dgRes = await dailyGuessRoute.GET(
    new Request(`${ORIGIN}/api/daily-guess`, {
      headers: makeHeaders({ [piiScrub.DEVICE_ID_HEADER_NAME]: freshForOtherEndpoints }),
    })
  );
  assert.equal(dgRes.status, 200);
  extractDeviceCookiePair(dgRes);

  const dtRes = await dailyTripleRoute.GET(
    new Request(`${ORIGIN}/api/daily-triple`, {
      headers: makeHeaders({ [piiScrub.DEVICE_ID_HEADER_NAME]: freshForOtherEndpoints }),
    })
  );
  assert.equal(dtRes.status, 200);
  extractDeviceCookiePair(dtRes);

  const flRes = await friendLeaguesRoute.GET(
    new Request(`${ORIGIN}/api/friend-leagues`, {
      headers: makeHeaders({ [piiScrub.DEVICE_ID_HEADER_NAME]: freshForOtherEndpoints }),
    })
  );
  assert.equal(flRes.status, 200);
  extractDeviceCookiePair(flRes);

  const srsRes = await srsRoute.GET(
    new Request(`${ORIGIN}/api/srs`, {
      headers: makeHeaders({ [piiScrub.DEVICE_ID_HEADER_NAME]: freshForOtherEndpoints }),
    })
  );
  assert.equal(srsRes.status, 200);
  extractDeviceCookiePair(srsRes);

  const lbRes = await leaderboardRoute.GET(
    new Request(`${ORIGIN}/api/leaderboard?tab=daily`, {
      headers: makeHeaders({ [piiScrub.DEVICE_ID_HEADER_NAME]: freshForOtherEndpoints }),
    })
  );
  assert.equal(lbRes.status, 200);

  // 7. Temporary query-string fallback still works for legacy callers
  const legacyGuestId = `legacy-query-guest-${Date.now()}`;
  const legacyRes = await authSessionRoute.GET(
    new Request(`${ORIGIN}/api/auth/session?guestId=${encodeURIComponent(legacyGuestId)}`, {
      headers: makeHeaders(),
    })
  );
  assert.equal(legacyRes.status, 200);
  const legacyBody = (await legacyRes.json()) as { guestId: string | null };
  assert.equal(legacyBody.guestId, legacyGuestId);
});
