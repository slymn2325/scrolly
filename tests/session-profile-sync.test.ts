import assert from 'node:assert/strict';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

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
    const resolved = tryResolveTsFile(path.resolve(root, specifier.slice(2)));
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
    const dir = path.dirname(new URL(context.parentURL).pathname);
    const resolved = tryResolveTsFile(path.resolve(dir, specifier));
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  if (specifier === 'next/server') {
    return nextResolve('next/server.js', context);
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url.endsWith('.json') && url.startsWith('file:')) {
    const raw = fs.readFileSync(new URL(url), 'utf8');
    return { format: 'module', source: 'export default ' + raw + ';', shortCircuit: true };
  }
  return nextLoad(url, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`);

interface RecordedQuery {
  sql: string;
  params: unknown[];
}

interface MockPoolHandle {
  queries: RecordedQuery[];
  getRoundTrips: () => number;
  reset: () => void;
}

type QueryResponder = (sql: string, params: unknown[]) => { rows: unknown[]; rowCount: number };

const TEST_DB_URL = 'postgresql://mock:mock@localhost:5432/scrolly_test';
const RAW_TOKEN = 'test-session-token-1234567890abcdef';
const USER_ID = 'user-test-12345';
const LINKED_DEVICE_ID = 'device-linked-12345';
const SECOND_DEVICE_ID = 'device-second-67890';
const NEW_DEVICE_ID = 'device-unlinked-99999';

function createBaseUserRow(overrides: Record<string, unknown> = {}) {
  const nowIso = new Date().toISOString();
  return {
    id: USER_ID,
    email: 'tester@example.com',
    canonical_email: 'tester@example.com',
    nickname: 'Alice',
    xp: 120,
    weekly_xp: 120,
    daily_best_score: 80,
    last_daily_quiz_date: '2026-12-09',
    streak: 3,
    last_visit_date: '2026-12-09',
    seen_ids: ['fact-1'],
    favorite_ids: [],
    liked_ids: [],
    vocab_notebook: [],
    category_weights: {},
    category_accuracy: {},
    badges: [],
    linked_device_ids: [LINKED_DEVICE_ID],
    guest_merged_at: null,
    created_at: nowIso,
    updated_at: nowIso,
    session_id: 'session-1',
    last_seen_at: new Date(Date.now() - 60_000),
    ...overrides,
  };
}

function createProfileRow(overrides: Record<string, unknown> = {}) {
  const nowIso = new Date().toISOString();
  return {
    device_id: LINKED_DEVICE_ID,
    user_id: USER_ID,
    username: 'Alice',
    handle: 'alice',
    xp: 120,
    weekly_xp: 120,
    daily_best_score: 80,
    last_daily_quiz_date: '2026-12-09',
    streak: 3,
    last_visit_date: '2026-12-09',
    seen_ids: ['fact-1'],
    favorite_ids: [],
    liked_ids: [],
    vocab_notebook: [],
    category_weights: {},
    category_accuracy: {},
    badges: [],
    ui_lang: 'en',
    native_lang: 'en',
    learning_langs: ['en'],
    active_target_lang: 'en',
    weekly_digest_opt_in: false,
    updated_at: nowIso,
    ...overrides,
  };
}

function installMockPool(responder: QueryResponder): MockPoolHandle {
  process.env.DATABASE_URL = TEST_DB_URL;
  const g = globalThis as Record<string, unknown>;
  g.__scrollySchemaReadyPromise = Promise.resolve();

  const queries: RecordedQuery[] = [];
  let activeInFlight = 0;
  let roundTrips = 0;

  g.__scrollyPgPool = {
    async query(sql: string, params: unknown[] = []) {
      const normalized = String(sql).replace(/\s+/g, ' ').trim();
      if (activeInFlight === 0) {
        roundTrips += 1;
      }
      activeInFlight += 1;
      queries.push({ sql: normalized, params });
      // Yield a timer tick so concurrent Promise.all queries overlap in-flight
      await new Promise((resolve) => setTimeout(resolve, 2));
      activeInFlight -= 1;
      return responder(normalized, params);
    },
  };

  return {
    queries,
    getRoundTrips: () => roundTrips,
    reset: () => {
      queries.length = 0;
      roundTrips = 0;
      activeInFlight = 0;
    },
  };
}

const authMod = await import('../lib/auth.ts');
const dbActionsMod = await import('../lib/dbActions.ts');
const profileRouteMod = await import('../app/api/profile/route.ts');

test('warm session lookup executes 1 SELECT with last_seen_at and 0 UPDATE queries across 10 calls', async () => {
  const warmLastSeen = new Date(Date.now() - 60_000); // 1 minute ago
  const mock = installMockPool((sql, params) => {
    if (sql.includes('FROM user_sessions')) {
      return {
        rows: [createBaseUserRow({ token_hash: params[0], last_seen_at: warmLastSeen })],
        rowCount: 1,
      };
    }
    return { rows: [], rowCount: 0 };
  });

  for (let i = 0; i < 10; i += 1) {
    const user = await authMod.getSessionUserFromToken(RAW_TOKEN);
    assert.ok(user);
    assert.equal(user.id, USER_ID);
  }

  const selects = mock.queries.filter((q) => q.sql.startsWith('SELECT'));
  const updates = mock.queries.filter((q) => q.sql.startsWith('UPDATE user_sessions'));
  assert.equal(selects.length, 10);
  assert.equal(updates.length, 0);
  assert.match(selects[0].sql, /s\.last_seen_at/);
  assert.match(selects[0].sql, /s\.expires_at > NOW\(\)/);
});

test('stale session lookup (20m ago) and null last_seen_at each trigger 1 guarded UPDATE', async () => {
  const staleLastSeen = new Date(Date.now() - 20 * 60_000);
  let lastSeenValue: Date | null = staleLastSeen;

  const mock = installMockPool((sql, params) => {
    if (sql.includes('FROM user_sessions')) {
      return {
        rows: [createBaseUserRow({ token_hash: params[0], last_seen_at: lastSeenValue })],
        rowCount: 1,
      };
    }
    if (sql.startsWith('UPDATE user_sessions')) {
      lastSeenValue = new Date();
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  });

  // First call: stale -> 1 SELECT + 1 guarded UPDATE
  const first = await authMod.getSessionUserFromToken(RAW_TOKEN);
  assert.ok(first);
  assert.equal(mock.queries.length, 2);
  assert.match(
    mock.queries[1].sql,
    /UPDATE user_sessions SET last_seen_at = NOW\(\) WHERE id = \$1 AND \(last_seen_at IS NULL OR last_seen_at < NOW\(\) - INTERVAL '15 minutes'\)/
  );

  // Second call immediately after refresh: warm -> 1 SELECT + 0 UPDATE
  mock.reset();
  const second = await authMod.getSessionUserFromToken(RAW_TOKEN);
  assert.ok(second);
  assert.equal(mock.queries.length, 1);

  // Null last_seen_at -> 1 SELECT + 1 guarded UPDATE
  mock.reset();
  lastSeenValue = null;
  const third = await authMod.getSessionUserFromToken(RAW_TOKEN);
  assert.ok(third);
  assert.equal(mock.queries.length, 2);
  assert.match(mock.queries[1].sql, /UPDATE user_sessions/);
});

test('touchLastSeen: false skips UPDATE user_sessions even for stale sessions', async () => {
  const staleLastSeen = new Date(Date.now() - 30 * 60_000);
  const mock = installMockPool((sql, params) => {
    if (sql.includes('FROM user_sessions')) {
      return {
        rows: [createBaseUserRow({ token_hash: params[0], last_seen_at: staleLastSeen })],
        rowCount: 1,
      };
    }
    return { rows: [], rowCount: 0 };
  });

  const user = await authMod.getSessionUserFromToken(RAW_TOKEN, { touchLastSeen: false });
  assert.ok(user);
  assert.equal(mock.queries.length, 1);
  assert.equal(
    mock.queries.filter((q) => q.sql.startsWith('UPDATE user_sessions')).length,
    0
  );
});

test('expired session and mismatched token_hash return null with 0 writes', async () => {
  // Expired / missing session
  const mockExpired = installMockPool(() => ({ rows: [], rowCount: 0 }));
  const expiredUser = await authMod.getSessionUserFromToken(RAW_TOKEN);
  assert.equal(expiredUser, null);
  assert.equal(mockExpired.queries.length, 1);
  assert.equal(
    mockExpired.queries.filter((q) => q.sql.startsWith('UPDATE')).length,
    0
  );

  // Mismatched token_hash
  const mockMismatch = installMockPool((sql) => {
    if (sql.includes('FROM user_sessions')) {
      return {
        rows: [
          createBaseUserRow({
            token_hash: '0'.repeat(64),
            last_seen_at: null,
          }),
        ],
        rowCount: 1,
      };
    }
    return { rows: [], rowCount: 0 };
  });
  const mismatchedUser = await authMod.getSessionUserFromToken(RAW_TOKEN);
  assert.equal(mismatchedUser, null);
  assert.equal(mockMismatch.queries.length, 1);
  assert.equal(
    mockMismatch.queries.filter((q) => q.sql.startsWith('UPDATE')).length,
    0
  );
});

test('POST /api/profile for authenticated linked single device executes 4 queries in 3 round-trips', async () => {
  const userRow = createBaseUserRow({
    linked_device_ids: [LINKED_DEVICE_ID],
    last_seen_at: new Date(Date.now() - 60_000),
  });
  const profileRow = createProfileRow({ device_id: LINKED_DEVICE_ID, user_id: USER_ID });

  const mock = installMockPool((sql, params) => {
    if (sql.includes('FROM user_sessions')) {
      return { rows: [{ ...userRow, token_hash: params[0] }], rowCount: 1 };
    }
    if (sql.includes('FROM profiles')) {
      return { rows: [profileRow], rowCount: 1 };
    }
    if (sql.startsWith('UPDATE users')) {
      return { rows: [userRow], rowCount: 1 };
    }
    return { rows: [], rowCount: 1 };
  });

  const request = new Request('http://localhost:3000/api/profile', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost:3000',
      host: 'localhost:3000',
      cookie: `${authMod.SESSION_COOKIE_NAME}=${RAW_TOKEN}`,
    },
    body: JSON.stringify({
      deviceId: LINKED_DEVICE_ID,
      username: 'Alice',
      xp: 120,
      seenIds: ['fact-1', 'fact-2'],
    }),
  });

  const response = await profileRouteMod.POST(request);
  assert.equal(response.status, 200);
  const body = (await response.json()) as { ok: boolean; persisted: boolean };
  assert.equal(body.ok, true);
  assert.equal(body.persisted, true);

  assert.equal(mock.queries.length, 4, `Expected 4 queries, got: ${mock.queries.map((q) => q.sql).join(' | ')}`);
  assert.equal(mock.getRoundTrips(), 3, 'Expected 3 sequential round-trips');
  assert.equal(
    mock.queries.filter((q) => q.sql.includes('FROM profiles')).length,
    1,
    'getProfileByDeviceId should only be called once'
  );
  assert.equal(
    mock.queries.filter((q) => q.sql.startsWith('SELECT') && q.sql.includes('FROM users')).length,
    0,
    'getUserById should be skipped when existingUser is supplied'
  );
  assert.equal(
    mock.queries.filter((q) => q.sql.startsWith('UPDATE user_sessions')).length,
    0,
    'warm session should skip UPDATE user_sessions'
  );
  assert.equal(
    mock.queries.filter((q) => q.sql.startsWith('UPDATE profiles')).length,
    0,
    'single already-persisted device should skip UPDATE profiles in saveMergedUserToDb'
  );
  assert.equal(
    mock.queries.filter((q) => q.sql.startsWith('UPDATE fact_events')).length,
    0,
    'already-linked device should skip UPDATE fact_events'
  );
});

test('POST /api/profile linking a new unlinked device persists profiles.user_id and backfills NULL fact_events', async () => {
  const userRow = createBaseUserRow({
    linked_device_ids: [LINKED_DEVICE_ID],
    last_seen_at: new Date(Date.now() - 60_000),
  });

  const mock = installMockPool((sql, params) => {
    if (sql.includes('FROM user_sessions')) {
      return { rows: [{ ...userRow, token_hash: params[0] }], rowCount: 1 };
    }
    if (sql.includes('FROM profiles')) {
      // Unlinked new device with no existing profile row
      return { rows: [], rowCount: 0 };
    }
    if (sql.startsWith('UPDATE users')) {
      return {
        rows: [{ ...userRow, linked_device_ids: [LINKED_DEVICE_ID, NEW_DEVICE_ID] }],
        rowCount: 1,
      };
    }
    return { rows: [], rowCount: 1 };
  });

  const request = new Request('http://localhost:3000/api/profile', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost:3000',
      host: 'localhost:3000',
      cookie: `${authMod.SESSION_COOKIE_NAME}=${RAW_TOKEN}`,
    },
    body: JSON.stringify({
      deviceId: NEW_DEVICE_ID,
      username: 'Alice',
      xp: 10,
      seenIds: ['fact-9'],
    }),
  });

  const response = await profileRouteMod.POST(request);
  assert.equal(response.status, 200);
  const body = (await response.json()) as {
    ok: boolean;
    persisted: boolean;
    profile: { userId?: string | null } | null;
  };
  assert.equal(body.ok, true);
  assert.equal(body.persisted, true);
  assert.equal(body.profile?.userId, USER_ID);

  // Other linked device (LINKED_DEVICE_ID) gets filtered UPDATE profiles, excluding NEW_DEVICE_ID
  const profileUpdates = mock.queries.filter((q) => q.sql.startsWith('UPDATE profiles'));
  assert.equal(profileUpdates.length, 1);
  assert.deepEqual(profileUpdates[0].params[0], [LINKED_DEVICE_ID]);
  assert.match(profileUpdates[0].sql, /user_id IS NULL OR \(NULLIF\(TRIM\(\$3\), ''\) IS NOT NULL AND username IS DISTINCT FROM \$3\)/);
  assert.match(profileUpdates[0].sql, /COALESCE\(xp, 0\) < \$4/);
  assert.match(profileUpdates[0].sql, /COALESCE\(weekly_xp, 0\) < \$5/);
  assert.match(profileUpdates[0].sql, /COALESCE\(streak, 0\) < \$6/);

  // Fact events backfill runs with user_id IS NULL only (never OR user_id = $2)
  const factUpdates = mock.queries.filter((q) => q.sql.startsWith('UPDATE fact_events'));
  assert.equal(factUpdates.length, 1);
  assert.match(factUpdates[0].sql, /WHERE device_id = ANY\(\$1::text\[\]\) AND user_id IS NULL$/);
  assert.doesNotMatch(factUpdates[0].sql, /OR user_id = \$2/);
});

test('backwards compatibility: omitted optional preloaded params and in-memory mode still work', async () => {
  // 1) DB mode without optional params
  const userRow = createBaseUserRow({ linked_device_ids: [LINKED_DEVICE_ID, SECOND_DEVICE_ID] });
  const profileRow = createProfileRow({ device_id: LINKED_DEVICE_ID, user_id: USER_ID });
  const mock = installMockPool((sql) => {
    if (sql.includes('FROM profiles')) return { rows: [profileRow], rowCount: 1 };
    if (sql.includes('FROM users')) return { rows: [userRow], rowCount: 1 };
    if (sql.startsWith('UPDATE users')) return { rows: [userRow], rowCount: 1 };
    return { rows: [], rowCount: 1 };
  });

  const upserted = await dbActionsMod.upsertProfileState({
    deviceId: LINKED_DEVICE_ID,
    username: 'Alice',
  });
  assert.equal(upserted.persisted, true);
  assert.equal(mock.queries.filter((q) => q.sql.includes('FROM profiles')).length, 1);

  mock.reset();
  const synced = await authMod.syncAuthenticatedUserFromProfile({
    userId: USER_ID,
    deviceId: LINKED_DEVICE_ID,
    snapshot: { nickname: 'Alice' },
  });
  assert.ok(synced);
  assert.equal(mock.queries.filter((q) => q.sql.includes('FROM users')).length, 1);

  // 2) In-memory mode when DATABASE_URL is unset
  const prevDbUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const memRes = await dbActionsMod.upsertProfileState({
      deviceId: 'memory-device-12345',
      username: 'MemUser',
      existingProfile: null,
    });
    assert.equal(memRes.persisted, false);
    assert.equal(memRes.profile?.username, 'MemUser');
  } finally {
    process.env.DATABASE_URL = prevDbUrl;
  }
});
