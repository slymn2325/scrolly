import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const loaderSource = `
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = ${JSON.stringify(root)};

function tryResolveTsFile(basePath) {
  const candidates = [
    basePath,
    basePath + '.ts',
    basePath + '.tsx',
    path.join(basePath, 'index.ts'),
    path.join(basePath, 'index.tsx'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return pathToFileURL(candidate).href;
    }
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) {
    const target = path.resolve(root, specifier.slice(2));
    const resolved = tryResolveTsFile(target);
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
    const parentDir = path.dirname(new URL(context.parentURL).pathname.replace(/^\\/([A-Za-z]:)/, '$1'));
    const target = path.resolve(parentDir, specifier);
    const resolved = tryResolveTsFile(target);
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  if (specifier === 'next/server') {
    const nextServerPath = path.resolve(root, 'node_modules/next/server.js');
    if (fs.existsSync(nextServerPath)) {
      return { url: pathToFileURL(nextServerPath).href, shortCircuit: true };
    }
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url.endsWith('.json') && url.startsWith('file:')) {
    const filePath = new URL(url).pathname.replace(/^\\/([A-Za-z]:)/, '$1');
    return {
      format: 'module',
      shortCircuit: true,
      source: 'export default ' + fs.readFileSync(filePath, 'utf8') + ';',
    };
  }
  return nextLoad(url, context);
}
`;

register(`data:text/javascript;base64,${Buffer.from(loaderSource).toString('base64')}`, import.meta.url);

// Ensure memory mode (no DB connection attempted)
delete process.env.DATABASE_URL;

const ORIGIN = 'http://localhost:3000';

type LeaguesRootModule = typeof import('../app/api/friend-leagues/route.ts');
type LeagueCodeModule = typeof import('../app/api/friend-leagues/[code]/route.ts');
type LeagueLeaveModule = typeof import('../app/api/friend-leagues/leave/route.ts');
type SecurityModule = typeof import('../lib/requestSecurity.ts');
type AuthModule = typeof import('../lib/auth.ts');

let leaguesRoot: LeaguesRootModule;
let leagueCode: LeagueCodeModule;
let leagueLeave: LeagueLeaveModule;
let security: SecurityModule;
let auth: AuthModule;

function resetMemoryStores(): void {
  globalThis.__scrollyMemoryFriendLeagues?.clear();
  globalThis.__scrollyMemoryFriendLeagueMembers?.clear();
  globalThis.__scrollyMemoryUsersById?.clear();
  globalThis.__scrollyMemoryUserIdByEmail?.clear();
  globalThis.__scrollyMemorySessionsByHash?.clear();
}

function makeDeviceCookie(deviceId: string): string {
  return `${security.DEVICE_COOKIE_NAME}=${security.signScopedToken('device', deviceId)}`;
}

function makeJsonRequest(
  urlPath: string,
  options: {
    method?: string;
    body?: Record<string, unknown>;
    cookie?: string;
    ip?: string;
  } = {}
): Request {
  const headers: Record<string, string> = {
    Origin: ORIGIN,
    'x-forwarded-for': options.ip ?? '127.0.0.10',
  };
  if (options.cookie) {
    headers.Cookie = options.cookie;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  return new Request(`${ORIGIN}${urlPath}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

function seedMemorySession(params: {
  userId: string;
  email: string;
  nickname: string;
  linkedDeviceIds: string[];
  rawToken: string;
}): string {
  if (!globalThis.__scrollyMemoryUsersById) {
    globalThis.__scrollyMemoryUsersById = new Map();
  }
  if (!globalThis.__scrollyMemorySessionsByHash) {
    globalThis.__scrollyMemorySessionsByHash = new Map();
  }
  const nowIso = new Date().toISOString();
  globalThis.__scrollyMemoryUsersById.set(params.userId, {
    id: params.userId,
    email: params.email,
    nickname: params.nickname,
    xp: 100,
    weeklyXp: 100,
    dailyBestScore: 0,
    lastDailyQuizDate: '',
    streak: 1,
    lastVisitDate: '',
    seenIds: [],
    favoriteIds: [],
    likedIds: [],
    vocabNotebook: [],
    categoryWeights: {},
    categoryAccuracy: {},
    badges: [],
    linkedDeviceIds: params.linkedDeviceIds,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  const pepper =
    process.env.AUTH_SECRET?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    'scrolly-dev-otp-pepper';
  const tokenHash = createHash('sha256')
    .update(`${pepper}:session:${params.rawToken}`)
    .digest('hex');

  const nowMs = Date.now();
  globalThis.__scrollyMemorySessionsByHash.set(tokenHash, {
    id: `sess-${params.userId}`,
    userId: params.userId,
    tokenHash,
    expiresAtMs: nowMs + 60 * 60 * 1000,
    lastSeenAtMs: nowMs,
    createdAtMs: nowMs,
  });

  return `${auth.SESSION_COOKIE_NAME}=${params.rawToken}`;
}

test.before(async () => {
  assert.ok(fs.existsSync(path.join(root, 'app/api/friend-leagues/[code]/route.ts')));
  [leaguesRoot, leagueCode, leagueLeave, security, auth] = await Promise.all([
    import(pathToFileURL(path.join(root, 'app/api/friend-leagues/route.ts')).href),
    import(pathToFileURL(path.join(root, 'app/api/friend-leagues/[code]/route.ts')).href),
    import(pathToFileURL(path.join(root, 'app/api/friend-leagues/leave/route.ts')).href),
    import(pathToFileURL(path.join(root, 'lib/requestSecurity.ts')).href),
    import(pathToFileURL(path.join(root, 'lib/auth.ts')).href),
  ]);
});

test.beforeEach(() => {
  resetMemoryStores();
});

test('Guest B cannot delete Guest A league by supplying Guest A deviceId, and GET omits creatorDeviceId', async () => {
  const devA = 'guest-device-alpha-001';
  const devB = 'guest-device-bravo-002';

  // Guest A creates League 1
  const createRes = await leaguesRoot.POST(
    makeJsonRequest('/api/friend-leagues', {
      method: 'POST',
      body: { name: 'Alpha Squad', deviceId: devA, username: 'Alpha' },
      ip: '10.0.0.1',
    })
  );
  assert.equal(createRes.status, 201);
  const createData = (await createRes.json()) as {
    ok: boolean;
    league: Record<string, unknown> & { code: string; isCreator: boolean };
  };
  assert.equal(createData.ok, true);
  assert.equal('creatorDeviceId' in createData.league, false);
  assert.equal('creatorUserId' in createData.league, false);
  const code = createData.league.code;

  // GET as Guest B does not leak creatorDeviceId or creatorUserId and reports isCreator=false
  const getAsBRes = await leagueCode.GET(
    makeJsonRequest(`/api/friend-leagues/${code}`, {
      cookie: makeDeviceCookie(devB),
      ip: '10.0.0.2',
    }),
    { params: Promise.resolve({ code }) }
  );
  assert.equal(getAsBRes.status, 200);
  const getAsBData = (await getAsBRes.json()) as {
    ok: boolean;
    league: Record<string, unknown> & { isCreator: boolean };
  };
  assert.equal(getAsBData.ok, true);
  assert.equal(getAsBData.league.isCreator, false);
  assert.equal('creatorDeviceId' in getAsBData.league, false);
  assert.equal('creatorUserId' in getAsBData.league, false);

  // Unauthenticated DELETE with Guest A's deviceId in query string -> 401
  const unauthDelRes = await leagueCode.DELETE(
    makeJsonRequest(`/api/friend-leagues/${code}?deviceId=${encodeURIComponent(devA)}`, {
      method: 'DELETE',
      ip: '10.0.0.3',
    }),
    { params: Promise.resolve({ code }) }
  );
  assert.equal(unauthDelRes.status, 401);

  // Guest B (with signed COOKIE_B) attempts DELETE with Guest A's deviceId in query string -> 403
  const spoofDelRes = await leagueCode.DELETE(
    makeJsonRequest(`/api/friend-leagues/${code}?deviceId=${encodeURIComponent(devA)}`, {
      method: 'DELETE',
      cookie: makeDeviceCookie(devB),
      ip: '10.0.0.4',
    }),
    { params: Promise.resolve({ code }) }
  );
  assert.equal(spoofDelRes.status, 403);

  // Guest B attempts POST action="delete" with Guest A's deviceId in JSON body -> 403
  const spoofPostDelRes = await leagueCode.POST(
    makeJsonRequest(`/api/friend-leagues/${code}`, {
      method: 'POST',
      cookie: makeDeviceCookie(devB),
      body: { action: 'delete', deviceId: devA },
      ip: '10.0.0.5',
    }),
    { params: Promise.resolve({ code }) }
  );
  assert.equal(spoofPostDelRes.status, 403);

  // League still exists
  const stillThereRes = await leagueCode.GET(
    makeJsonRequest(`/api/friend-leagues/${code}`, {
      cookie: makeDeviceCookie(devA),
      ip: '10.0.0.6',
    }),
    { params: Promise.resolve({ code }) }
  );
  assert.equal(stillThereRes.status, 200);
  const stillThereData = (await stillThereRes.json()) as {
    league: { isCreator: boolean };
  };
  assert.equal(stillThereData.league.isCreator, true);

  // Guest A (actual creator with signed COOKIE_A) CAN delete the league -> 200
  const creatorDelRes = await leagueCode.DELETE(
    makeJsonRequest(`/api/friend-leagues/${code}`, {
      method: 'DELETE',
      cookie: makeDeviceCookie(devA),
      ip: '10.0.0.7',
    }),
    { params: Promise.resolve({ code }) }
  );
  assert.equal(creatorDelRes.status, 200);
  const creatorDelData = (await creatorDelRes.json()) as { ok: boolean; deleted: boolean };
  assert.equal(creatorDelData.ok, true);
  assert.equal(creatorDelData.deleted, true);
});

test('Guest C cannot evict Guest A via POST /api/friend-leagues/leave', async () => {
  const devA = 'guest-device-alpha-101';
  const devB = 'guest-device-bravo-102';
  const devC = 'guest-device-charlie-103';

  // Guest A creates League 2
  const createRes = await leaguesRoot.POST(
    makeJsonRequest('/api/friend-leagues', {
      method: 'POST',
      body: { name: 'Beta Squad', deviceId: devA, username: 'Alpha' },
      ip: '10.0.1.1',
    })
  );
  assert.equal(createRes.status, 201);
  const { league } = (await createRes.json()) as { league: { code: string } };
  const code = league.code;

  // Guest B joins League 2
  const joinRes = await leagueCode.POST(
    makeJsonRequest(`/api/friend-leagues/${code}`, {
      method: 'POST',
      cookie: makeDeviceCookie(devB),
      body: { deviceId: devB, username: 'Bravo' },
      ip: '10.0.1.2',
    }),
    { params: Promise.resolve({ code }) }
  );
  assert.equal(joinRes.status, 200);
  const joinData = (await joinRes.json()) as {
    league: Record<string, unknown>;
    entries: unknown[];
  };
  assert.equal('creatorDeviceId' in joinData.league, false);
  assert.equal(joinData.entries.length, 2);

  // Unauthenticated leave attempt with Guest A's deviceId -> 401
  const unauthLeaveRes = await leagueLeave.POST(
    makeJsonRequest('/api/friend-leagues/leave', {
      method: 'POST',
      body: { code, deviceId: devA },
      ip: '10.0.1.3',
    })
  );
  assert.equal(unauthLeaveRes.status, 401);

  // Guest C (with signed COOKIE_C, not in League 2) attempts to evict Guest A
  const spoofLeaveRes = await leagueLeave.POST(
    makeJsonRequest('/api/friend-leagues/leave', {
      method: 'POST',
      cookie: makeDeviceCookie(devC),
      body: { code, deviceId: devA },
      ip: '10.0.1.4',
    })
  );
  assert.equal(spoofLeaveRes.status, 200);
  const spoofLeaveData = (await spoofLeaveRes.json()) as { ok: boolean; left: boolean };
  assert.equal(spoofLeaveData.ok, true);
  assert.equal(spoofLeaveData.left, false);

  // Verify both members remain in League 2
  const boardAfterSpoofRes = await leagueCode.GET(
    makeJsonRequest(`/api/friend-leagues/${code}`, {
      cookie: makeDeviceCookie(devA),
      ip: '10.0.1.5',
    }),
    { params: Promise.resolve({ code }) }
  );
  const boardAfterSpoof = (await boardAfterSpoofRes.json()) as { entries: unknown[] };
  assert.equal(boardAfterSpoof.entries.length, 2);

  // Guest B leaves with their own signed cookie -> left: true, 1 member remains
  const realLeaveRes = await leagueLeave.POST(
    makeJsonRequest('/api/friend-leagues/leave', {
      method: 'POST',
      cookie: makeDeviceCookie(devB),
      body: { code },
      ip: '10.0.1.6',
    })
  );
  assert.equal(realLeaveRes.status, 200);
  const realLeaveData = (await realLeaveRes.json()) as { ok: boolean; left: boolean };
  assert.equal(realLeaveData.ok, true);
  assert.equal(realLeaveData.left, true);

  const boardAfterRealRes = await leagueCode.GET(
    makeJsonRequest(`/api/friend-leagues/${code}`, {
      cookie: makeDeviceCookie(devA),
      ip: '10.0.1.7',
    }),
    { params: Promise.resolve({ code }) }
  );
  const boardAfterReal = (await boardAfterRealRes.json()) as { entries: unknown[] };
  assert.equal(boardAfterReal.entries.length, 1);
});

test('Authenticated user without scrolly_device cookie can leave and delete leagues via session and linkedDeviceIds', async () => {
  const linkedDevice = 'linked-old-device-201';
  const otherDevice = 'other-member-device-202';

  const sessionCookie = seedMemorySession({
    userId: 'user-auth-201',
    email: 'owner@example.com',
    nickname: 'OwnerUser',
    linkedDeviceIds: [linkedDevice],
    rawToken: 'valid-session-token-for-auth-test-0001',
  });

  // League 1 created on linkedDevice before signing in on a new browser
  const create1Res = await leaguesRoot.POST(
    makeJsonRequest('/api/friend-leagues', {
      method: 'POST',
      cookie: makeDeviceCookie(linkedDevice),
      body: { name: 'Linked League', deviceId: linkedDevice, username: 'OwnerUser' },
      ip: '10.0.2.1',
    })
  );
  assert.equal(create1Res.status, 201);
  const code1 = ((await create1Res.json()) as { league: { code: string } }).league.code;

  // Delete League 1 from a new browser with ONLY scrolly_session (no scrolly_device cookie)
  const del1Res = await leagueCode.DELETE(
    makeJsonRequest(`/api/friend-leagues/${code1}`, {
      method: 'DELETE',
      cookie: sessionCookie,
      ip: '10.0.2.2',
    }),
    { params: Promise.resolve({ code: code1 }) }
  );
  assert.equal(del1Res.status, 200);
  const del1Data = (await del1Res.json()) as { ok: boolean; deleted: boolean };
  assert.equal(del1Data.ok, true);
  assert.equal(del1Data.deleted, true);

  // League 2 created by another user, joined on linkedDevice
  const create2Res = await leaguesRoot.POST(
    makeJsonRequest('/api/friend-leagues', {
      method: 'POST',
      cookie: makeDeviceCookie(otherDevice),
      body: { name: 'Other League', deviceId: otherDevice, username: 'Other' },
      ip: '10.0.2.3',
    })
  );
  assert.equal(create2Res.status, 201);
  const code2 = ((await create2Res.json()) as { league: { code: string } }).league.code;

  const join2Res = await leagueCode.POST(
    makeJsonRequest(`/api/friend-leagues/${code2}`, {
      method: 'POST',
      cookie: makeDeviceCookie(linkedDevice),
      body: { deviceId: linkedDevice, username: 'OwnerUser' },
      ip: '10.0.2.4',
    }),
    { params: Promise.resolve({ code: code2 }) }
  );
  assert.equal(join2Res.status, 200);

  // Leave League 2 from new browser with ONLY scrolly_session (no scrolly_device cookie)
  const leave2Res = await leagueLeave.POST(
    makeJsonRequest('/api/friend-leagues/leave', {
      method: 'POST',
      cookie: sessionCookie,
      body: { code: code2 },
      ip: '10.0.2.5',
    })
  );
  assert.equal(leave2Res.status, 200);
  const leave2Data = (await leave2Res.json()) as { ok: boolean; left: boolean };
  assert.equal(leave2Data.ok, true);
  assert.equal(leave2Data.left, true);
});
