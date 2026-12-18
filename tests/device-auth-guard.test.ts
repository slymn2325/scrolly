import assert from 'node:assert/strict';
import test from 'node:test';
import './helpers/register-loader.mjs';

const prevDatabaseUrl = process.env.DATABASE_URL;
delete process.env.DATABASE_URL;

const authSessionRoute = await import('@/app/api/auth/session/route');
const profileRoute = await import('@/app/api/profile/route');
const eventsRoute = await import('@/app/api/events/route');
const leaderboardRoute = await import('@/app/api/leaderboard/route');
const friendLeaguesRoute = await import('@/app/api/friend-leagues/route');
const friendLeagueCodeRoute = await import('@/app/api/friend-leagues/[code]/route');
const friendLeagueLeaveRoute = await import('@/app/api/friend-leagues/leave/route');
const authLib = await import('@/lib/auth');
const dbActions = await import('@/lib/dbActions');
const requestSecurity = await import('@/lib/requestSecurity');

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
  return `10.99.${octet3}.${octet4}`;
}

function makeHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    origin: ORIGIN,
    host: 'localhost:3000',
    'x-forwarded-for': nextIp(),
    ...extra,
  };
}

function makeJsonPost(
  path: string,
  body: Record<string, unknown>,
  extraHeaders: Record<string, string> = {}
): Request {
  return new Request(`${ORIGIN}${path}`, {
    method: 'POST',
    headers: makeHeaders({
      'content-type': 'application/json',
      ...extraHeaders,
    }),
    body: JSON.stringify(body),
  });
}

function assertNoDeviceCookieSet(res: Response): void {
  const setCookie = res.headers.get('set-cookie') || '';
  assert.equal(
    setCookie.includes(`${requestSecurity.DEVICE_COOKIE_NAME}=`),
    false,
    `Expected no ${requestSecurity.DEVICE_COOKIE_NAME} Set-Cookie header, got: ${setCookie}`
  );
}

function extractDeviceCookiePair(res: Response): string {
  const setCookie = res.headers.get('set-cookie') || '';
  const match = new RegExp(`${requestSecurity.DEVICE_COOKIE_NAME}=([^;]+)`).exec(setCookie);
  assert.ok(match?.[1], `Expected ${requestSecurity.DEVICE_COOKIE_NAME} Set-Cookie header, got: ${setCookie}`);
  return `${requestSecurity.DEVICE_COOKIE_NAME}=${match[1]}`;
}

function assertNoStore(res: Response): void {
  assert.equal(res.headers.get('cache-control'), 'no-store, max-age=0');
}

async function createSignedInUserSession(params: {
  email: string;
  linkedDeviceId: string;
}): Promise<{ userId: string; sessionCookie: string }> {
  const otpRes = await authLib.requestOtpChallenge({
    email: params.email,
    clientIp: nextIp(),
    lang: 'en',
  });
  assert.equal(otpRes.ok, true);
  assert.ok(otpRes.devOtpCode);

  const verifyRes = await authLib.verifyOtpAndCreateSession({
    email: params.email,
    code: otpRes.devOtpCode,
    guestId: params.linkedDeviceId,
    boundDeviceId: params.linkedDeviceId,
    lang: 'en',
  });
  assert.equal(verifyRes.ok, true);
  assert.ok(verifyRes.user);
  assert.ok(verifyRes.sessionToken);

  const signedSession = authLib.buildSignedSessionCookieValue(verifyRes.sessionToken);
  return {
    userId: verifyRes.user.id,
    sessionCookie: `${authLib.SESSION_COOKIE_NAME}=${encodeURIComponent(signedSession)}`,
  };
}

test('new guest onboarding mints scrolly_device and returning guest with valid cookie succeeds across all guest endpoints', async () => {
  const guestId = `guest-onboard-${Date.now()}`;

  // 1. First-time POST /api/profile succeeds and mints scrolly_device
  const createRes = await profileRoute.POST(
    makeJsonPost('/api/profile', {
      deviceId: guestId,
      username: 'FreshGuest',
      seenIds: ['fact-onboard-1'],
    })
  );
  assert.equal(createRes.status, 200);
  assertNoStore(createRes);
  const guestCookie = extractDeviceCookiePair(createRes);

  // 2. Returning guest with valid signed cookie succeeds on GET /api/auth/session
  const sessionRes = await authSessionRoute.GET(
    new Request(`${ORIGIN}/api/auth/session?guestId=${encodeURIComponent(guestId)}`, {
      headers: makeHeaders({ cookie: guestCookie }),
    })
  );
  assert.equal(sessionRes.status, 200);
  assertNoStore(sessionRes);
  const sessionBody = (await sessionRes.json()) as {
    ok: boolean;
    authenticated: boolean;
    guestId: string | null;
  };
  assert.equal(sessionBody.ok, true);
  assert.equal(sessionBody.authenticated, false);
  assert.equal(sessionBody.guestId, guestId);

  // 3. Returning guest with valid signed cookie succeeds on GET /api/profile
  const getProfRes = await profileRoute.GET(
    new Request(`${ORIGIN}/api/profile?deviceId=${encodeURIComponent(guestId)}`, {
      headers: makeHeaders({ cookie: guestCookie }),
    })
  );
  assert.equal(getProfRes.status, 200);
  assertNoStore(getProfRes);
  const getProfBody = (await getProfRes.json()) as {
    ok: boolean;
    profile: { username?: string } | null;
  };
  assert.equal(getProfBody.ok, true);
  assert.equal(getProfBody.profile?.username, 'FreshGuest');

  // 4. Returning guest with valid signed cookie succeeds on POST /api/events
  const eventsRes = await eventsRoute.POST(
    makeJsonPost(
      '/api/events',
      { device_id: guestId, event_type: 'profile_sync' },
      { cookie: guestCookie }
    )
  );
  assert.equal(eventsRes.status, 200);
  assertNoStore(eventsRes);

  // 5. Returning guest with valid signed cookie succeeds on POST /api/leaderboard
  const lbRes = await leaderboardRoute.POST(
    makeJsonPost(
      '/api/leaderboard',
      {
        deviceId: guestId,
        username: 'FreshGuest',
        mode: 'daily',
        score: 10,
        correctCount: 1,
        totalQuestions: 1,
      },
      { cookie: guestCookie }
    )
  );
  assert.equal(lbRes.status, 200);
  assertNoStore(lbRes);
});

test('unauthenticated cookie-less requests targeting an existing guest device are rejected without minting scrolly_device', async () => {
  const victimId = `guest-victim-${Date.now()}`;

  // Seed persisted guest profile
  const seedRes = await profileRoute.POST(
    makeJsonPost('/api/profile', {
      deviceId: victimId,
      username: 'VictimOrig',
      seenIds: ['victim-fact-1'],
    })
  );
  assert.equal(seedRes.status, 200);
  extractDeviceCookiePair(seedRes);

  // 1. GET /api/auth/session returns unauthenticated guestId: null with NO scrolly_device cookie
  const sessionRes = await authSessionRoute.GET(
    new Request(`${ORIGIN}/api/auth/session?guestId=${encodeURIComponent(victimId)}`, {
      headers: makeHeaders(),
    })
  );
  assert.equal(sessionRes.status, 200);
  assertNoStore(sessionRes);
  assertNoDeviceCookieSet(sessionRes);
  const sessionBody = (await sessionRes.json()) as {
    ok: boolean;
    authenticated: boolean;
    guestId: string | null;
    user: unknown;
  };
  assert.equal(sessionBody.ok, true);
  assert.equal(sessionBody.authenticated, false);
  assert.equal(sessionBody.guestId, null);
  assert.equal(sessionBody.user, null);

  // 2. GET /api/profile returns 403 and no scrolly_device cookie
  const getProfRes = await profileRoute.GET(
    new Request(`${ORIGIN}/api/profile?deviceId=${encodeURIComponent(victimId)}`, {
      headers: makeHeaders(),
    })
  );
  assert.equal(getProfRes.status, 403);
  assertNoStore(getProfRes);
  assertNoDeviceCookieSet(getProfRes);

  // 3. POST /api/profile overwrite returns 403 and no scrolly_device cookie
  const postProfRes = await profileRoute.POST(
    makeJsonPost('/api/profile', {
      deviceId: victimId,
      username: 'VictimMutated',
    })
  );
  assert.equal(postProfRes.status, 403);
  assertNoStore(postProfRes);
  assertNoDeviceCookieSet(postProfRes);

  // 4. POST /api/profile reset targeting existing guest returns 403 and no scrolly_device cookie
  const resetProfRes = await profileRoute.POST(
    makeJsonPost('/api/profile', {
      deviceId: victimId,
      username: 'VictimReset',
      reset: true,
    })
  );
  assert.equal(resetProfRes.status, 403);
  assertNoStore(resetProfRes);
  assertNoDeviceCookieSet(resetProfRes);

  // 5. POST /api/events returns 403 and no scrolly_device cookie
  const eventsRes = await eventsRoute.POST(
    makeJsonPost('/api/events', {
      device_id: victimId,
      event_type: 'profile_sync',
      username: 'VictimMutated',
    })
  );
  assert.equal(eventsRes.status, 403);
  assertNoStore(eventsRes);
  assertNoDeviceCookieSet(eventsRes);

  // 6. POST /api/leaderboard returns 403 and no scrolly_device cookie
  const lbRes = await leaderboardRoute.POST(
    makeJsonPost('/api/leaderboard', {
      deviceId: victimId,
      username: 'VictimMutated',
      mode: 'daily',
      score: 99,
      correctCount: 5,
      totalQuestions: 5,
    })
  );
  assert.equal(lbRes.status, 403);
  assertNoStore(lbRes);
  assertNoDeviceCookieSet(lbRes);

  // Confirm victim profile remained intact
  const stored = await dbActions.getProfileByDeviceId(victimId);
  assert.equal(stored.profile?.username, 'VictimOrig');
});

test('POST /api/profile reset allows switching to a fresh unused deviceId but rejects resetting an existing guest deviceId', async () => {
  const oldDeviceId = `guest-reset-old-${Date.now()}`;
  const existingOtherId = `guest-reset-other-${Date.now()}`;
  const freshDeviceId = `guest-reset-fresh-${Date.now()}`;

  const oldRes = await profileRoute.POST(
    makeJsonPost('/api/profile', { deviceId: oldDeviceId, username: 'OldUser' })
  );
  assert.equal(oldRes.status, 200);
  const oldCookie = extractDeviceCookiePair(oldRes);

  const otherRes = await profileRoute.POST(
    makeJsonPost('/api/profile', { deviceId: existingOtherId, username: 'OtherUser' })
  );
  assert.equal(otherRes.status, 200);

  // Attempting to reset into another existing guest deviceId must fail with 403
  const hijackResetRes = await profileRoute.POST(
    makeJsonPost(
      '/api/profile',
      { deviceId: existingOtherId, username: 'Hijacked', reset: true },
      { cookie: oldCookie }
    )
  );
  assert.equal(hijackResetRes.status, 403);
  assertNoDeviceCookieSet(hijackResetRes);
  assert.equal((await dbActions.getProfileByDeviceId(existingOtherId)).profile?.username, 'OtherUser');

  // Attempting non-reset cross-device write must fail with 403
  const crossWriteRes = await profileRoute.POST(
    makeJsonPost(
      '/api/profile',
      { deviceId: existingOtherId, username: 'CrossWrite' },
      { cookie: oldCookie }
    )
  );
  assert.equal(crossWriteRes.status, 403);
  assertNoDeviceCookieSet(crossWriteRes);

  // Resetting to a brand-new unused deviceId succeeds and mints a cookie for freshDeviceId
  const freshResetRes = await profileRoute.POST(
    makeJsonPost(
      '/api/profile',
      { deviceId: freshDeviceId, username: 'FreshStart', reset: true },
      { cookie: oldCookie }
    )
  );
  assert.equal(freshResetRes.status, 200);
  assertNoStore(freshResetRes);
  const freshCookie = extractDeviceCookiePair(freshResetRes);
  const verifiedFresh = requestSecurity.verifyScopedToken(
    'device',
    decodeURIComponent(freshCookie.split('=')[1] || '')
  );
  assert.equal(verifiedFresh, freshDeviceId);
});

test('POST /api/events and POST /api/leaderboard honor auth.boundDevice and prevent cross-device writes', async () => {
  const guestA = `guest-bound-a-${Date.now()}`;
  const guestB = `guest-bound-b-${Date.now()}`;

  const resA = await profileRoute.POST(
    makeJsonPost('/api/profile', { deviceId: guestA, username: 'BoundA' })
  );
  const cookieA = extractDeviceCookiePair(resA);

  const resB = await profileRoute.POST(
    makeJsonPost('/api/profile', { deviceId: guestB, username: 'BoundB' })
  );
  assert.equal(resB.status, 200);

  // Guest A sends an event claiming device_id = guestB -> must NOT mutate guestB or mint cookie for guestB
  const evRes = await eventsRoute.POST(
    makeJsonPost(
      '/api/events',
      { device_id: guestB, event_type: 'profile_sync', username: 'TamperedB' },
      { cookie: cookieA }
    )
  );
  assert.equal(evRes.status, 200);
  assertNoDeviceCookieSet(evRes);
  assert.equal((await dbActions.getProfileByDeviceId(guestB)).profile?.username, 'BoundB');

  // Guest A sends a leaderboard score claiming deviceId = guestB -> recorded under guestA (boundDevice), NOT guestB
  const lbRes = await leaderboardRoute.POST(
    makeJsonPost(
      '/api/leaderboard',
      {
        deviceId: guestB,
        username: 'TamperedB',
        mode: 'daily',
        score: 50,
        correctCount: 5,
        totalQuestions: 5,
      },
      { cookie: cookieA }
    )
  );
  assert.equal(lbRes.status, 200);
  assertNoDeviceCookieSet(lbRes);
  assert.equal((await dbActions.getProfileByDeviceId(guestB)).profile?.username, 'BoundB');
});

test('POST /api/friend-leagues/leave blocks cookie-less takeover and cross-device outsider eviction while allowing legitimate leave', async () => {
  const devA = `league-guest-a-${Date.now()}`;
  const devB = `league-guest-b-${Date.now()}`;
  const devC = `league-guest-c-${Date.now()}`;

  // Guest A creates a league
  const createRes = await friendLeaguesRoute.POST(
    makeJsonPost('/api/friend-leagues', {
      deviceId: devA,
      name: 'Security Guard League',
      username: 'GuestA',
    })
  );
  assert.equal(createRes.status, 201);
  const cookieA = extractDeviceCookiePair(createRes);
  const createBody = (await createRes.json()) as {
    ok: boolean;
    league: { code: string };
  };
  const code = createBody.league.code;

  // Guest B joins the league
  const joinBRes = await friendLeagueCodeRoute.POST(
    makeJsonPost(`/api/friend-leagues/${code}`, {
      deviceId: devB,
      username: 'GuestB',
    }),
    { params: Promise.resolve({ code }) }
  );
  assert.equal(joinBRes.status, 200);
  extractDeviceCookiePair(joinBRes);

  // Outsider Guest C gets their own signed cookie
  const profileCRes = await profileRoute.POST(
    makeJsonPost('/api/profile', { deviceId: devC, username: 'GuestC' })
  );
  assert.equal(profileCRes.status, 200);
  const cookieC = extractDeviceCookiePair(profileCRes);

  // 1. Cookie-less caller trying to evict Guest A receives 403 and NO scrolly_device cookie
  const cookielessLeaveRes = await friendLeagueLeaveRoute.POST(
    makeJsonPost('/api/friend-leagues/leave', { code, deviceId: devA })
  );
  assert.equal(cookielessLeaveRes.status, 403);
  assertNoStore(cookielessLeaveRes);
  assertNoDeviceCookieSet(cookielessLeaveRes);

  // 2. Outsider Guest C with signed cookieC trying to evict Guest A fails (left: false) and Guest A stays
  const outsiderLeaveRes = await friendLeagueLeaveRoute.POST(
    makeJsonPost(
      '/api/friend-leagues/leave',
      { code, deviceId: devA },
      { cookie: cookieC }
    )
  );
  assert.equal(outsiderLeaveRes.status, 200);
  assertNoStore(outsiderLeaveRes);
  assertNoDeviceCookieSet(outsiderLeaveRes);
  const outsiderBody = (await outsiderLeaveRes.json()) as { ok: boolean; left: boolean };
  assert.equal(outsiderBody.ok, true);
  assert.equal(outsiderBody.left, false);

  // Verify league still has both Guest A and Guest B
  const boardAfterOutsider = await friendLeagueCodeRoute.GET(
    new Request(`${ORIGIN}/api/friend-leagues/${code}`, { headers: makeHeaders() }),
    { params: Promise.resolve({ code }) }
  );
  const boardAfterOutsiderBody = (await boardAfterOutsider.json()) as {
    entries: Array<{ username: string }>;
  };
  assert.equal(boardAfterOutsiderBody.entries.length, 2);

  // 3. Legitimate Guest A with cookieA can leave their own league
  const selfLeaveRes = await friendLeagueLeaveRoute.POST(
    makeJsonPost(
      '/api/friend-leagues/leave',
      { code, deviceId: devA },
      { cookie: cookieA }
    )
  );
  assert.equal(selfLeaveRes.status, 200);
  assertNoStore(selfLeaveRes);
  const selfLeaveBody = (await selfLeaveRes.json()) as { ok: boolean; left: boolean };
  assert.equal(selfLeaveBody.ok, true);
  assert.equal(selfLeaveBody.left, true);

  const boardAfterSelfLeave = await friendLeagueCodeRoute.GET(
    new Request(`${ORIGIN}/api/friend-leagues/${code}`, { headers: makeHeaders() }),
    { params: Promise.resolve({ code }) }
  );
  const boardAfterSelfLeaveBody = (await boardAfterSelfLeave.json()) as {
    entries: Array<{ username: string }>;
  };
  assert.equal(boardAfterSelfLeaveBody.entries.length, 1);
});

test('signed-in user with linked devices succeeds across session, profile, events, leaderboard, and friend-leagues/leave without prior device cookie', async () => {
  const email = `guard-user-${Date.now()}@example.com`;
  const linkedDeviceA = `signed-in-dev-a-${Date.now()}`;
  const linkedDeviceB = `signed-in-dev-b-${Date.now()}`;

  // Seed initial guest profile and link via OTP session
  const seedRes = await profileRoute.POST(
    makeJsonPost('/api/profile', { deviceId: linkedDeviceA, username: 'SignedInUser' })
  );
  assert.equal(seedRes.status, 200);

  const { userId, sessionCookie } = await createSignedInUserSession({
    email,
    linkedDeviceId: linkedDeviceA,
  });

  // Also link a second device to the same user
  await dbActions.upsertProfileState({
    deviceId: linkedDeviceB,
    userId,
    username: 'SignedInUser',
  });

  // 1. GET /api/auth/session with session cookie and linkedDeviceA (no scrolly_device cookie) succeeds & mints cookie
  const sessionRes = await authSessionRoute.GET(
    new Request(`${ORIGIN}/api/auth/session?guestId=${encodeURIComponent(linkedDeviceA)}`, {
      headers: makeHeaders({ cookie: sessionCookie }),
    })
  );
  assert.equal(sessionRes.status, 200);
  const sessionBody = (await sessionRes.json()) as {
    authenticated: boolean;
    guestId: string | null;
  };
  assert.equal(sessionBody.authenticated, true);
  assert.equal(sessionBody.guestId, linkedDeviceA);
  const cookieForA = extractDeviceCookiePair(sessionRes);

  // 2. GET /api/profile without scrolly_device cookie succeeds for owning session
  const getProfRes = await profileRoute.GET(
    new Request(`${ORIGIN}/api/profile?deviceId=${encodeURIComponent(linkedDeviceA)}`, {
      headers: makeHeaders({ cookie: sessionCookie }),
    })
  );
  assert.equal(getProfRes.status, 200);
  extractDeviceCookiePair(getProfRes);

  // 3. POST /api/profile without scrolly_device cookie succeeds for owning session
  const postProfRes = await profileRoute.POST(
    makeJsonPost(
      '/api/profile',
      { deviceId: linkedDeviceA, username: 'SignedInUpdated' },
      { cookie: sessionCookie }
    )
  );
  assert.equal(postProfRes.status, 200);
  extractDeviceCookiePair(postProfRes);

  // 4. POST /api/events without scrolly_device cookie succeeds for owning session
  const eventsRes = await eventsRoute.POST(
    makeJsonPost(
      '/api/events',
      { device_id: linkedDeviceA, event_type: 'profile_sync' },
      { cookie: sessionCookie }
    )
  );
  assert.equal(eventsRes.status, 200);
  extractDeviceCookiePair(eventsRes);

  // 5. POST /api/leaderboard without scrolly_device cookie succeeds for owning session
  const lbRes = await leaderboardRoute.POST(
    makeJsonPost(
      '/api/leaderboard',
      {
        deviceId: linkedDeviceA,
        username: 'SignedInUpdated',
        mode: 'daily',
        score: 20,
        correctCount: 2,
        totalQuestions: 2,
      },
      { cookie: sessionCookie }
    )
  );
  assert.equal(lbRes.status, 200);
  extractDeviceCookiePair(lbRes);

  // 6. POST /api/friend-leagues/leave lets signed-in user leave a league joined with their owned linkedDeviceB while holding cookieForA
  const createLeagueRes = await friendLeaguesRoute.POST(
    makeJsonPost(
      '/api/friend-leagues',
      { deviceId: linkedDeviceB, name: 'Owned Linked League', username: 'SignedInUpdated' },
      { cookie: sessionCookie }
    )
  );
  assert.equal(createLeagueRes.status, 201);
  const leagueCode = ((await createLeagueRes.json()) as { league: { code: string } }).league.code;

  const leaveOwnedRes = await friendLeagueLeaveRoute.POST(
    makeJsonPost(
      '/api/friend-leagues/leave',
      { code: leagueCode, deviceId: linkedDeviceB },
      { cookie: `${sessionCookie}; ${cookieForA}` }
    )
  );
  assert.equal(leaveOwnedRes.status, 200);
  const leaveOwnedBody = (await leaveOwnedRes.json()) as { ok: boolean; left: boolean };
  assert.equal(leaveOwnedBody.ok, true);
  assert.equal(leaveOwnedBody.left, true);
});

test('tampered scrolly_device cookie targeting an existing guest device is rejected without minting a new cookie', async () => {
  const victimId = `guest-tamper-${Date.now()}`;
  const tamperedCookie = `${requestSecurity.DEVICE_COOKIE_NAME}=${encodeURIComponent(`${victimId}.invalid-signature`)}`;

  // Seed persisted guest profile and friend league membership
  const seedRes = await profileRoute.POST(
    makeJsonPost('/api/profile', {
      deviceId: victimId,
      username: 'TamperTarget',
    })
  );
  assert.equal(seedRes.status, 200);
  const validCookie = extractDeviceCookiePair(seedRes);

  const createLeagueRes = await friendLeaguesRoute.POST(
    makeJsonPost(
      '/api/friend-leagues',
      { deviceId: victimId, name: 'Tamper Guard League', username: 'TamperTarget' },
      { cookie: validCookie }
    )
  );
  assert.equal(createLeagueRes.status, 201);
  const leagueCode = ((await createLeagueRes.json()) as { league: { code: string } }).league.code;

  // 1. GET /api/auth/session returns guestId: null and no Set-Cookie
  const sessionRes = await authSessionRoute.GET(
    new Request(`${ORIGIN}/api/auth/session?guestId=${encodeURIComponent(victimId)}`, {
      headers: makeHeaders({ cookie: tamperedCookie }),
    })
  );
  assert.equal(sessionRes.status, 200);
  assertNoStore(sessionRes);
  assertNoDeviceCookieSet(sessionRes);
  const sessionBody = (await sessionRes.json()) as {
    ok: boolean;
    authenticated: boolean;
    guestId: string | null;
  };
  assert.equal(sessionBody.ok, true);
  assert.equal(sessionBody.authenticated, false);
  assert.equal(sessionBody.guestId, null);

  // 2. GET /api/profile returns 403 and no Set-Cookie
  const getProfRes = await profileRoute.GET(
    new Request(`${ORIGIN}/api/profile?deviceId=${encodeURIComponent(victimId)}`, {
      headers: makeHeaders({ cookie: tamperedCookie }),
    })
  );
  assert.equal(getProfRes.status, 403);
  assertNoStore(getProfRes);
  assertNoDeviceCookieSet(getProfRes);

  // 3. POST /api/profile returns 403 and no Set-Cookie
  const postProfRes = await profileRoute.POST(
    makeJsonPost(
      '/api/profile',
      { deviceId: victimId, username: 'Tampered' },
      { cookie: tamperedCookie }
    )
  );
  assert.equal(postProfRes.status, 403);
  assertNoStore(postProfRes);
  assertNoDeviceCookieSet(postProfRes);

  // 4. POST /api/events returns 403 and no Set-Cookie
  const eventsRes = await eventsRoute.POST(
    makeJsonPost(
      '/api/events',
      { device_id: victimId, event_type: 'profile_sync' },
      { cookie: tamperedCookie }
    )
  );
  assert.equal(eventsRes.status, 403);
  assertNoStore(eventsRes);
  assertNoDeviceCookieSet(eventsRes);

  // 5. POST /api/leaderboard returns 403 and no Set-Cookie
  const lbRes = await leaderboardRoute.POST(
    makeJsonPost(
      '/api/leaderboard',
      {
        deviceId: victimId,
        username: 'Tampered',
        mode: 'daily',
        score: 25,
        correctCount: 2,
        totalQuestions: 2,
      },
      { cookie: tamperedCookie }
    )
  );
  assert.equal(lbRes.status, 403);
  assertNoStore(lbRes);
  assertNoDeviceCookieSet(lbRes);

  // 6. POST /api/friend-leagues/leave returns 403 and no Set-Cookie
  const leaveRes = await friendLeagueLeaveRoute.POST(
    makeJsonPost(
      '/api/friend-leagues/leave',
      { code: leagueCode, deviceId: victimId },
      { cookie: tamperedCookie }
    )
  );
  assert.equal(leaveRes.status, 403);
  assertNoStore(leaveRes);
  assertNoDeviceCookieSet(leaveRes);
});

test('active-session /studio hydration via GET /api/auth/session preserves authentication across active, fresh, and unowned guestId states', async () => {
  const email = `studio-active-${Date.now()}@example.com`;
  const linkedDevice = `studio-linked-${Date.now()}`;
  const freshDevice = `studio-fresh-${Date.now()}`;
  const unrelatedGuestDevice = `studio-other-guest-${Date.now()}`;

  // Seed user's linked device and an unrelated guest device
  const linkedSeed = await profileRoute.POST(
    makeJsonPost('/api/profile', { deviceId: linkedDevice, username: 'StudioCreator' })
  );
  assert.equal(linkedSeed.status, 200);
  const linkedDeviceCookie = extractDeviceCookiePair(linkedSeed);

  const otherSeed = await profileRoute.POST(
    makeJsonPost('/api/profile', { deviceId: unrelatedGuestDevice, username: 'OtherGuest' })
  );
  assert.equal(otherSeed.status, 200);
  const otherGuestCookie = extractDeviceCookiePair(otherSeed);

  const { userId, sessionCookie } = await createSignedInUserSession({
    email,
    linkedDeviceId: linkedDevice,
  });

  // 1. Existing signed-in user with both active session and active device cookie (standard /studio visit)
  const activeBothRes = await authSessionRoute.GET(
    new Request(`${ORIGIN}/api/auth/session?guestId=${encodeURIComponent(linkedDevice)}`, {
      headers: makeHeaders({ cookie: `${sessionCookie}; ${linkedDeviceCookie}` }),
    })
  );
  assert.equal(activeBothRes.status, 200);
  assertNoStore(activeBothRes);
  const activeBothBody = (await activeBothRes.json()) as {
    ok: boolean;
    authenticated: boolean;
    guestId: string | null;
    user: { id: string } | null;
  };
  assert.equal(activeBothBody.ok, true);
  assert.equal(activeBothBody.authenticated, true);
  assert.equal(activeBothBody.guestId, linkedDevice);
  assert.equal(activeBothBody.user?.id, userId);

  // 2. Existing signed-in user opening /studio on a fresh browser with a new unpersisted guestId
  const freshBrowserRes = await authSessionRoute.GET(
    new Request(`${ORIGIN}/api/auth/session?guestId=${encodeURIComponent(freshDevice)}`, {
      headers: makeHeaders({ cookie: sessionCookie }),
    })
  );
  assert.equal(freshBrowserRes.status, 200);
  assertNoStore(freshBrowserRes);
  const freshBrowserBody = (await freshBrowserRes.json()) as {
    ok: boolean;
    authenticated: boolean;
    guestId: string | null;
    user: { id: string } | null;
  };
  assert.equal(freshBrowserBody.ok, true);
  assert.equal(freshBrowserBody.authenticated, true);
  assert.equal(freshBrowserBody.guestId, freshDevice);
  assert.equal(freshBrowserBody.user?.id, userId);
  extractDeviceCookiePair(freshBrowserRes);

  // 3. Existing signed-in user whose localStorage has an unowned existing guestId (no matching device cookie):
  //    /studio must stay authenticated (user preserved), guestId must be null, and NO scrolly_device cookie minted
  const unownedGuestRes = await authSessionRoute.GET(
    new Request(
      `${ORIGIN}/api/auth/session?guestId=${encodeURIComponent(unrelatedGuestDevice)}`,
      {
        headers: makeHeaders({ cookie: sessionCookie }),
      }
    )
  );
  assert.equal(unownedGuestRes.status, 200);
  assertNoStore(unownedGuestRes);
  assertNoDeviceCookieSet(unownedGuestRes);
  const unownedGuestBody = (await unownedGuestRes.json()) as {
    ok: boolean;
    authenticated: boolean;
    guestId: string | null;
    user: { id: string } | null;
  };
  assert.equal(unownedGuestBody.ok, true);
  assert.equal(unownedGuestBody.authenticated, true);
  assert.equal(unownedGuestBody.guestId, null);
  assert.equal(unownedGuestBody.user?.id, userId);

  // 4. Returning guest with active scrolly_device cookie visiting /studio
  const activeGuestRes = await authSessionRoute.GET(
    new Request(
      `${ORIGIN}/api/auth/session?guestId=${encodeURIComponent(unrelatedGuestDevice)}`,
      {
        headers: makeHeaders({ cookie: otherGuestCookie }),
      }
    )
  );
  assert.equal(activeGuestRes.status, 200);
  assertNoStore(activeGuestRes);
  const activeGuestBody = (await activeGuestRes.json()) as {
    ok: boolean;
    authenticated: boolean;
    guestId: string | null;
    user: unknown;
  };
  assert.equal(activeGuestBody.ok, true);
  assert.equal(activeGuestBody.authenticated, false);
  assert.equal(activeGuestBody.guestId, unrelatedGuestDevice);
  assert.equal(activeGuestBody.user, null);
});

test('active-device guests and active-session signed-in users complete full friend league flows without breakage', async () => {
  const activeGuestId = `fl-active-guest-${Date.now()}`;
  const signedInDeviceId = `fl-active-user-dev-${Date.now()}`;
  const email = `fl-active-user-${Date.now()}@example.com`;

  // Pre-seed both users so they represent existing active devices/sessions
  const guestProfileRes = await profileRoute.POST(
    makeJsonPost('/api/profile', { deviceId: activeGuestId, username: 'ActiveGuest' })
  );
  assert.equal(guestProfileRes.status, 200);
  const guestCookie = extractDeviceCookiePair(guestProfileRes);

  const userProfileRes = await profileRoute.POST(
    makeJsonPost('/api/profile', { deviceId: signedInDeviceId, username: 'ActiveMember' })
  );
  assert.equal(userProfileRes.status, 200);
  const userDeviceCookie = extractDeviceCookiePair(userProfileRes);
  const { sessionCookie } = await createSignedInUserSession({
    email,
    linkedDeviceId: signedInDeviceId,
  });
  const activeUserCookies = `${sessionCookie}; ${userDeviceCookie}`;

  // 1. Active guest creates a league
  const createRes = await friendLeaguesRoute.POST(
    makeJsonPost(
      '/api/friend-leagues',
      { deviceId: activeGuestId, name: 'Active Flow League', username: 'ActiveGuest' },
      { cookie: guestCookie }
    )
  );
  assert.equal(createRes.status, 201);
  const code = ((await createRes.json()) as { league: { code: string } }).league.code;

  // 2. Active guest lists joined leagues and views board with isCreator: true
  const guestListRes = await friendLeaguesRoute.GET(
    new Request(`${ORIGIN}/api/friend-leagues?deviceId=${encodeURIComponent(activeGuestId)}`, {
      headers: makeHeaders({ cookie: guestCookie }),
    })
  );
  assert.equal(guestListRes.status, 200);
  const guestListBody = (await guestListRes.json()) as {
    ok: boolean;
    leagues: Array<{ code: string }>;
  };
  assert.equal(guestListBody.ok, true);
  assert.ok(guestListBody.leagues.some((l) => l.code === code));

  const guestBoardRes = await friendLeagueCodeRoute.GET(
    new Request(
      `${ORIGIN}/api/friend-leagues/${code}?deviceId=${encodeURIComponent(activeGuestId)}`,
      { headers: makeHeaders({ cookie: guestCookie }) }
    ),
    { params: Promise.resolve({ code }) }
  );
  assert.equal(guestBoardRes.status, 200);
  const guestBoardBody = (await guestBoardRes.json()) as {
    ok: boolean;
    league: { isCreator?: boolean };
    entries: Array<{ isUser?: boolean }>;
  };
  assert.equal(guestBoardBody.ok, true);
  assert.equal(guestBoardBody.league.isCreator, true);
  assert.ok(guestBoardBody.entries.some((e) => e.isUser));

  // 3. Active signed-in user joins the league, lists leagues, views board, and leaves cleanly
  const joinRes = await friendLeagueCodeRoute.POST(
    makeJsonPost(
      `/api/friend-leagues/${code}`,
      { deviceId: signedInDeviceId, username: 'ActiveMember' },
      { cookie: activeUserCookies }
    ),
    { params: Promise.resolve({ code }) }
  );
  assert.equal(joinRes.status, 200);

  const userListRes = await friendLeaguesRoute.GET(
    new Request(
      `${ORIGIN}/api/friend-leagues?deviceId=${encodeURIComponent(signedInDeviceId)}`,
      { headers: makeHeaders({ cookie: activeUserCookies }) }
    )
  );
  assert.equal(userListRes.status, 200);
  const userListBody = (await userListRes.json()) as {
    ok: boolean;
    leagues: Array<{ code: string }>;
  };
  assert.equal(userListBody.ok, true);
  assert.ok(userListBody.leagues.some((l) => l.code === code));

  const userLeaveRes = await friendLeagueLeaveRoute.POST(
    makeJsonPost(
      '/api/friend-leagues/leave',
      { code, deviceId: signedInDeviceId },
      { cookie: activeUserCookies }
    )
  );
  assert.equal(userLeaveRes.status, 200);
  const userLeaveBody = (await userLeaveRes.json()) as { ok: boolean; left: boolean };
  assert.equal(userLeaveBody.ok, true);
  assert.equal(userLeaveBody.left, true);

  // 4. Active guest creator deletes their league cleanly
  const deleteRes = await friendLeagueCodeRoute.DELETE(
    new Request(
      `${ORIGIN}/api/friend-leagues/${code}?deviceId=${encodeURIComponent(activeGuestId)}`,
      {
        method: 'DELETE',
        headers: makeHeaders({ cookie: guestCookie }),
      }
    ),
    { params: Promise.resolve({ code }) }
  );
  assert.equal(deleteRes.status, 200);
  const deleteBody = (await deleteRes.json()) as { ok: boolean; deleted: boolean };
  assert.equal(deleteBody.ok, true);
  assert.equal(deleteBody.deleted, true);
});

