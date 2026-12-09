import assert from 'node:assert/strict';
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

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`);

function assertNoCreatorIdentifiers(league: Record<string, unknown>, context: string) {
  assert.equal(
    Object.hasOwn(league, 'creatorDeviceId'),
    false,
    `${context}: league must not contain creatorDeviceId`,
  );
  assert.equal(
    Object.hasOwn(league, 'creatorUserId'),
    false,
    `${context}: league must not contain creatorUserId`,
  );
  assert.deepEqual(
    Object.keys(league).sort(),
    ['code', 'createdAt', 'isCreator', 'name'],
    `${context}: league should only expose PublicFriendLeague fields`,
  );
}

test('toPublicFriendLeague strips creatorDeviceId and creatorUserId', async () => {
  const { toPublicFriendLeague } = await import(
    pathToFileURL(path.join(root, 'lib/friendLeagues.ts')).href
  );

  const dto = toPublicFriendLeague(
    {
      code: 'ABC123',
      name: 'Quiz Squad',
      creatorDeviceId: 'secret-device-1',
      creatorUserId: 'secret-user-1',
      isCreator: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    true,
  );

  assertNoCreatorIdentifiers(dto as unknown as Record<string, unknown>, 'toPublicFriendLeague');
  assert.equal(dto.code, 'ABC123');
  assert.equal(dto.name, 'Quiz Squad');
  assert.equal(dto.isCreator, true);
  assert.equal(dto.createdAt, '2026-01-01T00:00:00.000Z');
});

test('friend league API routes omit creatorDeviceId and creatorUserId while preserving isCreator and deletion auth', async () => {
  delete process.env.DATABASE_URL;

  const rootRoute = await import(
    pathToFileURL(path.join(root, 'app/api/friend-leagues/route.ts')).href
  );
  const codeRoute = await import(
    pathToFileURL(path.join(root, 'app/api/friend-leagues/[code]/route.ts')).href
  );
  const { getFriendLeagueBoard } = await import(
    pathToFileURL(path.join(root, 'lib/friendLeagues.ts')).href
  );

  const origin = 'http://localhost:3000';
  const creatorDeviceId = 'creator-device-9999';
  const joinerDeviceId = 'joiner-device-8888';

  // 1. POST /api/friend-leagues (create)
  const createReq = new Request(`${origin}/api/friend-leagues`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: origin,
      'x-forwarded-for': '10.0.0.1',
    },
    body: JSON.stringify({
      name: 'Verify League',
      deviceId: creatorDeviceId,
      username: 'CreatorPlayer',
      lang: 'en',
    }),
  });
  const createRes = await rootRoute.POST(createReq);
  assert.equal(createRes.status, 201);
  const creatorDeviceCookie = createRes.cookies.get('scrolly_device')?.value;
  assert.ok(creatorDeviceCookie, 'POST /api/friend-leagues should set signed scrolly_device cookie');
  const creatorCookieHeader = `scrolly_device=${encodeURIComponent(creatorDeviceCookie)}`;
  const createJson = (await createRes.json()) as {
    ok: boolean;
    league: Record<string, unknown>;
    leagues: Array<Record<string, unknown>>;
  };
  assert.equal(createJson.ok, true);
  assertNoCreatorIdentifiers(createJson.league, 'POST /api/friend-leagues');
  assert.equal(createJson.league.isCreator, true);
  const leagueCode = String(createJson.league.code);

  // 2. GET /api/friend-leagues/[code] as anonymous caller
  const anonGetReq = new Request(`${origin}/api/friend-leagues/${leagueCode}`, {
    method: 'GET',
    headers: { 'x-forwarded-for': '10.0.0.2' },
  });
  const anonGetRes = await codeRoute.GET(anonGetReq, {
    params: Promise.resolve({ code: leagueCode }),
  });
  assert.equal(anonGetRes.status, 200);
  const anonGetJson = (await anonGetRes.json()) as {
    ok: boolean;
    league: Record<string, unknown>;
  };
  assert.equal(anonGetJson.ok, true);
  assertNoCreatorIdentifiers(anonGetJson.league, 'GET /api/friend-leagues/[code] (anon)');
  assert.equal(anonGetJson.league.isCreator, false);

  // 3. GET /api/friend-leagues/[code] as creator
  const creatorGetReq = new Request(
    `${origin}/api/friend-leagues/${leagueCode}?deviceId=${encodeURIComponent(creatorDeviceId)}`,
    {
      method: 'GET',
      headers: {
        'x-forwarded-for': '10.0.0.3',
        Cookie: creatorCookieHeader,
      },
    },
  );
  const creatorGetRes = await codeRoute.GET(creatorGetReq, {
    params: Promise.resolve({ code: leagueCode }),
  });
  assert.equal(creatorGetRes.status, 200);
  const creatorGetJson = (await creatorGetRes.json()) as {
    ok: boolean;
    league: Record<string, unknown>;
  };
  assert.equal(creatorGetJson.ok, true);
  assertNoCreatorIdentifiers(creatorGetJson.league, 'GET /api/friend-leagues/[code] (creator)');
  assert.equal(creatorGetJson.league.isCreator, true);

  // 4. POST /api/friend-leagues/[code] (join as another player)
  const joinReq = new Request(`${origin}/api/friend-leagues/${leagueCode}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: origin,
      'x-forwarded-for': '10.0.0.4',
    },
    body: JSON.stringify({
      deviceId: joinerDeviceId,
      username: 'OtherPlayer',
    }),
  });
  const joinRes = await codeRoute.POST(joinReq, {
    params: Promise.resolve({ code: leagueCode }),
  });
  assert.equal(joinRes.status, 200);
  const joinerDeviceCookie = joinRes.cookies.get('scrolly_device')?.value;
  assert.ok(joinerDeviceCookie, 'POST /api/friend-leagues/[code] should set signed scrolly_device cookie');
  const joinerCookieHeader = `scrolly_device=${encodeURIComponent(joinerDeviceCookie)}`;
  const joinJson = (await joinRes.json()) as {
    ok: boolean;
    joined: boolean;
    league: Record<string, unknown>;
  };
  assert.equal(joinJson.ok, true);
  assert.equal(joinJson.joined, true);
  assertNoCreatorIdentifiers(joinJson.league, 'POST /api/friend-leagues/[code] (join)');
  assert.equal(joinJson.league.isCreator, false);

  // 5. Multi-device linked creator detection via getFriendLeagueBoard
  const linkedBoard = await getFriendLeagueBoard({
    code: leagueCode,
    viewerDeviceId: 'second-device-7777',
    viewerLinkedDeviceIds: [creatorDeviceId],
  });
  assert.ok(linkedBoard, 'linkedBoard should exist');
  assertNoCreatorIdentifiers(
    linkedBoard.league as unknown as Record<string, unknown>,
    'getFriendLeagueBoard (linked device)',
  );
  assert.equal(linkedBoard.league.isCreator, true);

  // 6. Non-creator cannot delete, creator can delete (internal creator IDs preserved in memory)
  const forbiddenDeleteReq = new Request(
    `${origin}/api/friend-leagues/${leagueCode}?deviceId=${encodeURIComponent(joinerDeviceId)}`,
    {
      method: 'DELETE',
      headers: {
        Origin: origin,
        'x-forwarded-for': '10.0.0.5',
        Cookie: joinerCookieHeader,
      },
    },
  );
  const forbiddenDeleteRes = await codeRoute.DELETE(forbiddenDeleteReq, {
    params: Promise.resolve({ code: leagueCode }),
  });
  assert.equal(forbiddenDeleteRes.status, 403);

  const creatorDeleteReq = new Request(
    `${origin}/api/friend-leagues/${leagueCode}?deviceId=${encodeURIComponent(creatorDeviceId)}`,
    {
      method: 'DELETE',
      headers: {
        Origin: origin,
        'x-forwarded-for': '10.0.0.6',
        Cookie: creatorCookieHeader,
      },
    },
  );
  const creatorDeleteRes = await codeRoute.DELETE(creatorDeleteReq, {
    params: Promise.resolve({ code: leagueCode }),
  });
  assert.equal(creatorDeleteRes.status, 200);
  const creatorDeleteJson = (await creatorDeleteRes.json()) as { ok: boolean; deleted: boolean };
  assert.equal(creatorDeleteJson.ok, true);
  assert.equal(creatorDeleteJson.deleted, true);
});
