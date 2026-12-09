import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Resolve Next.js `@/` path aliases and extensionless JSON imports under `node --experimental-strip-types --test`.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const rel = specifier.slice(2);
      const candidates = [
        path.join(repoRoot, rel),
        path.join(repoRoot, `${rel}.ts`),
        path.join(repoRoot, `${rel}.tsx`),
        path.join(repoRoot, `${rel}.mjs`),
        path.join(repoRoot, `${rel}.js`),
        path.join(repoRoot, rel, 'index.ts'),
      ];
      for (const candidate of candidates) {
        try {
          return nextResolve(pathToFileURL(candidate).href, context);
        } catch {
          // try next candidate
        }
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.json') && url.startsWith('file:')) {
      const filePath = fileURLToPath(url);
      if (!filePath.includes(`${path.sep}node_modules${path.sep}`)) {
        const raw = fs.readFileSync(filePath, 'utf8');
        return {
          format: 'module',
          source: `export default ${raw};`,
          shortCircuit: true,
        };
      }
    }
    return nextLoad(url, context);
  },
});

const auth = await import('../lib/auth.ts');
const dbActions = await import('../lib/dbActions.ts');

function resetMemoryStores() {
  delete process.env.DATABASE_URL;
  globalThis.__scrollyMemoryUsersById = new Map();
  globalThis.__scrollyMemoryUserIdByEmail = new Map();
  globalThis.__scrollyMemorySessionsByHash = new Map();
  globalThis.__scrollyMemoryGuestMerges = new Map();
  globalThis.__scrollyMemoryOtps = [];
  globalThis.__scrollyMemoryUserActiveDate = new Map();
  globalThis.__scrollyMemoryProfiles = new Map();
  globalThis.__scrollyMemoryQuizSubmissions = [];
}

function seedExistingUserAndGuest(params: {
  email: string;
  existingXp: number;
  existingStreak: number;
  guestDeviceId: string;
  guestXp: number;
  guestStreak: number;
}) {
  const userId = 'user-existing-1';
  const nowIso = new Date().toISOString();
  globalThis.__scrollyMemoryUsersById!.set(userId, {
    id: userId,
    email: params.email,
    nickname: 'Alex Chen',
    xp: params.existingXp,
    weeklyXp: params.existingXp,
    dailyBestScore: 4,
    lastDailyQuizDate: '2026-12-08',
    streak: params.existingStreak,
    lastVisitDate: '2026-12-08',
    seenIds: ['fact-a'],
    favoriteIds: ['fact-a'],
    likedIds: ['fact-b'],
    vocabNotebook: [
      {
        id: 'vocab-orbit',
        word: 'orbit',
        phonetic: '/ˈɔːrbɪt/',
        partOfSpeech: 'isim',
        meaningTr: 'yörünge',
        exampleEn: 'Titan orbits Saturn.',
        exampleTr: 'Titan Satürn yörüngesinde döner.',
        savedAt: nowIso,
      },
    ],
    categoryWeights: { space: 2 },
    categoryAccuracy: {},
    badges: ['space'],
    linkedDeviceIds: ['old-device-0001'],
    guestMergedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  globalThis.__scrollyMemoryUserIdByEmail!.set(params.email, userId);

  dbActions.getMemoryProfileMap().set(params.guestDeviceId, {
    deviceId: params.guestDeviceId,
    userId: null,
    username: 'Curiosity Explorer #925',
    handle: '',
    xp: params.guestXp,
    weeklyXp: params.guestXp,
    dailyBestScore: 3,
    lastDailyQuizDate: '2026-12-09',
    streak: params.guestStreak,
    lastVisitDate: '2026-12-09',
    seenIds: ['fact-c'],
    favoriteIds: ['fact-c'],
    likedIds: ['fact-d'],
    vocabNotebook: [
      {
        id: 'vocab-methane',
        word: 'methane',
        phonetic: '/ˈmiːθeɪn/',
        partOfSpeech: 'isim',
        meaningTr: 'metan',
        exampleEn: 'Methane rain falls slowly on Titan.',
        exampleTr: 'Titan üzerinde metan yağmuru yavaş düşer.',
        savedAt: nowIso,
      },
    ],
    categoryWeights: { nature: 3 },
    categoryAccuracy: {},
    badges: ['nature'],
    updatedAt: nowIso,
  });

  return { userId };
}

test('verifyOtpAndCreateSession defers active session and issues short-lived pending-merge token when needsMergeChoice is true', async () => {
  resetMemoryStores();
  const email = 'alex@example.com';
  const guestDeviceId = 'guest-device-9250';
  seedExistingUserAndGuest({
    email,
    existingXp: 420,
    existingStreak: 5,
    guestDeviceId,
    guestXp: 145,
    guestStreak: 2,
  });

  const otpRes = await auth.requestOtpChallenge({ email, clientIp: '127.0.0.1', lang: 'en' });
  assert.equal(otpRes.ok, true);
  assert.ok(otpRes.devOtpCode);

  const verifyRes = await auth.verifyOtpAndCreateSession({
    email,
    code: otpRes.devOtpCode!,
    guestId: guestDeviceId,
    boundDeviceId: guestDeviceId,
    lang: 'en',
  });

  assert.equal(verifyRes.ok, true);
  assert.equal(verifyRes.needsMergeChoice, true);
  assert.equal(verifyRes.user, null);
  assert.equal(verifyRes.sessionToken, undefined);
  assert.ok(verifyRes.pendingMergeToken);
  assert.equal(verifyRes.existingAccountSummary?.xp, 420);
  assert.equal(verifyRes.guestSummary?.xp, 145);

  // Active session lookup MUST NOT treat pending-merge token as authenticated!
  const activeUser = await auth.getSessionUserFromToken(verifyRes.pendingMergeToken);
  assert.equal(activeUser, null);

  // Pending-merge lookup returns summaries cleanly
  const pending = await auth.getPendingMergeSessionFromToken(verifyRes.pendingMergeToken);
  assert.ok(pending);
  assert.equal(pending.guestId, guestDeviceId);
  assert.equal(pending.existingAccountSummary.xp, 420);
  assert.equal(pending.guestSummary.xp, 145);

  // Expiration cleans up automatically
  for (const rec of globalThis.__scrollyMemorySessionsByHash!.values()) {
    rec.expiresAtMs = Date.now() - 1_000;
  }
  const expired = await auth.getPendingMergeSessionFromToken(verifyRes.pendingMergeToken);
  assert.equal(expired, null);
  assert.equal(globalThis.__scrollyMemorySessionsByHash!.size, 0);
});

test('mergeGuestDataIntoUser rolls back atomically on partial failure and retries idempotently without double-counting XP', async () => {
  resetMemoryStores();
  const email = 'alex@example.com';
  const guestDeviceId = 'guest-device-9251';
  const { userId } = seedExistingUserAndGuest({
    email,
    existingXp: 420,
    existingStreak: 5,
    guestDeviceId,
    guestXp: 145,
    guestStreak: 2,
  });

  // Simulate DB failure after claimUnownedGuestDevice and before user save
  await assert.rejects(
    () =>
      auth.mergeGuestDataIntoUser({
        userId,
        guestId: guestDeviceId,
        boundDeviceId: guestDeviceId,
        mode: 'merge',
        __beforeSaveHook: () => {
          // At this moment, the device was claimed in memory
          assert.equal(dbActions.getMemoryProfileMap().get(guestDeviceId)?.userId, userId);
          throw new Error('simulated_db_failure');
        },
      }),
    /simulated_db_failure/
  );

  // Both profiles.userId and users must be rolled back completely
  assert.equal(dbActions.getMemoryProfileMap().get(guestDeviceId)?.userId, null);
  assert.equal(globalThis.__scrollyMemoryUsersById!.get(userId)?.xp, 420);
  assert.deepEqual(globalThis.__scrollyMemoryUsersById!.get(userId)?.linkedDeviceIds, [
    'old-device-0001',
  ]);

  // Subsequent retry succeeds and combines XP, streak, saves, likes, and vocabulary
  const merged = await auth.mergeGuestDataIntoUser({
    userId,
    guestId: guestDeviceId,
    boundDeviceId: guestDeviceId,
    mode: 'merge',
  });
  assert.ok(merged);
  assert.equal(merged.xp, 565);
  assert.equal(merged.streak, 5);
  assert.ok(merged.favoriteIds.includes('fact-a') && merged.favoriteIds.includes('fact-c'));
  assert.ok(merged.likedIds.includes('fact-b') && merged.likedIds.includes('fact-d'));
  assert.equal(merged.vocabNotebook.length, 2);
  assert.ok(merged.linkedDeviceIds.includes(guestDeviceId));

  // Retrying an already-committed merge is idempotent and does NOT double-add XP
  const retried = await auth.mergeGuestDataIntoUser({
    userId,
    guestId: guestDeviceId,
    boundDeviceId: guestDeviceId,
    mode: 'merge',
  });
  assert.ok(retried);
  assert.equal(retried.xp, 565);
  assert.equal(retried.streak, 5);
  assert.equal(retried.vocabNotebook.length, 2);
});

test('keep_existing mode and promotePendingMergeSession activate session cleanly without merging guest XP', async () => {
  resetMemoryStores();
  const email = 'alex@example.com';
  const guestDeviceId = 'guest-device-9252';
  const { userId } = seedExistingUserAndGuest({
    email,
    existingXp: 420,
    existingStreak: 5,
    guestDeviceId,
    guestXp: 145,
    guestStreak: 2,
  });

  const otpRes = await auth.requestOtpChallenge({ email, clientIp: '127.0.0.2', lang: 'en' });
  const verifyRes = await auth.verifyOtpAndCreateSession({
    email,
    code: otpRes.devOtpCode!,
    guestId: guestDeviceId,
    boundDeviceId: guestDeviceId,
    lang: 'en',
  });
  assert.ok(verifyRes.pendingMergeToken);

  const kept = await auth.mergeGuestDataIntoUser({
    userId,
    guestId: guestDeviceId,
    boundDeviceId: guestDeviceId,
    mode: 'keep_existing',
  });
  assert.ok(kept);
  assert.equal(kept.xp, 420);
  assert.ok(kept.linkedDeviceIds.includes(guestDeviceId));
  assert.equal(dbActions.getMemoryProfileMap().get(guestDeviceId)?.xp, 420);

  const promotedToken = await auth.promotePendingMergeSession(verifyRes.pendingMergeToken!, userId);
  assert.ok(promotedToken);

  // Old pending token is invalidated
  assert.equal(await auth.getPendingMergeSessionFromToken(verifyRes.pendingMergeToken), null);
  // New session token resolves the active user
  const sessionUser = await auth.getSessionUserFromToken(promotedToken);
  assert.ok(sessionUser);
  assert.equal(sessionUser.id, userId);
  assert.equal(sessionUser.xp, 420);
});

test('PostgreSQL mergeGuestDataIntoUser runs in a single transaction with ROLLBACK on failure and guest_merges idempotency', async () => {
  resetMemoryStores();
  process.env.DATABASE_URL = 'postgres://test:test@localhost:5432/scrolly_test';
  globalThis.__scrollySchemaReadyPromise = Promise.resolve();

  const queries: string[] = [];
  let guestMergedInDb = false;
  let userXpInDb = 420;
  let profileUserIdInDb: string | null = null;
  let failOnUpdateUsers = true;

  const mockClient = {
    async query(sql: string, params?: unknown[]) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      queries.push(normalized);

      if (normalized === 'BEGIN' || normalized === 'COMMIT' || normalized === 'ROLLBACK') {
        if (normalized === 'ROLLBACK') {
          profileUserIdInDb = null;
        }
        return { rows: [], rowCount: 0 };
      }

      if (normalized.startsWith('SELECT id, email,')) {
        return {
          rows: [
            {
              id: 'pg-user-1',
              email: 'alex@example.com',
              canonical_email: 'alex@example.com',
              nickname: 'Alex Chen',
              xp: userXpInDb,
              weekly_xp: userXpInDb,
              daily_best_score: 4,
              last_daily_quiz_date: '2026-12-08',
              streak: 5,
              last_visit_date: '2026-12-08',
              seen_ids: ['fact-a'],
              favorite_ids: ['fact-a'],
              liked_ids: ['fact-b'],
              vocab_notebook: [],
              category_weights: {},
              category_accuracy: {},
              badges: [],
              linked_device_ids: guestMergedInDb ? ['pg-guest-1'] : [],
              guest_merged_at: guestMergedInDb ? new Date().toISOString() : null,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
          ],
          rowCount: 1,
        };
      }

      if (normalized.startsWith('SELECT mode FROM guest_merges')) {
        return {
          rows: guestMergedInDb ? [{ mode: 'merge' }] : [],
          rowCount: guestMergedInDb ? 1 : 0,
        };
      }

      if (normalized.startsWith('SELECT device_id, user_id, username,')) {
        return {
          rows: [
            {
              device_id: 'pg-guest-1',
              user_id: profileUserIdInDb,
              username: 'Curiosity Explorer #925',
              handle: '',
              xp: 145,
              weekly_xp: 145,
              daily_best_score: 2,
              last_daily_quiz_date: '2026-12-09',
              streak: 2,
              last_visit_date: '2026-12-09',
              seen_ids: ['fact-c'],
              favorite_ids: ['fact-c'],
              liked_ids: ['fact-d'],
              vocab_notebook: [],
              category_weights: {},
              category_accuracy: {},
              badges: [],
              updated_at: new Date().toISOString(),
            },
          ],
          rowCount: 1,
        };
      }

      if (normalized.startsWith('SELECT user_id AS owner FROM profiles') || normalized.startsWith('SELECT id FROM users')) {
        return { rows: [], rowCount: 0 };
      }

      if (normalized.startsWith('UPDATE profiles SET user_id = $2, updated_at = NOW()')) {
        profileUserIdInDb = String(params?.[1] ?? 'pg-user-1');
        return { rows: [{ device_id: 'pg-guest-1' }], rowCount: 1 };
      }

      if (normalized.startsWith('SELECT fact_slug FROM fact_likes') || normalized.startsWith('SELECT quiz_date,')) {
        return { rows: [], rowCount: 0 };
      }

      if (normalized.startsWith('UPDATE users SET nickname = $2,')) {
        if (failOnUpdateUsers) {
          throw new Error('pg_update_users_failed');
        }
        userXpInDb = Number(params?.[2] ?? userXpInDb);
        return {
          rows: [
            {
              id: 'pg-user-1',
              email: 'alex@example.com',
              canonical_email: 'alex@example.com',
              nickname: 'Alex Chen',
              xp: userXpInDb,
              weekly_xp: userXpInDb,
              daily_best_score: 4,
              last_daily_quiz_date: '2026-12-08',
              streak: 5,
              last_visit_date: '2026-12-09',
              seen_ids: ['fact-a', 'fact-c'],
              favorite_ids: ['fact-a', 'fact-c'],
              liked_ids: ['fact-b', 'fact-d'],
              vocab_notebook: [],
              category_weights: {},
              category_accuracy: {},
              badges: [],
              linked_device_ids: ['pg-guest-1'],
              guest_merged_at: new Date().toISOString(),
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
          ],
          rowCount: 1,
        };
      }

      if (normalized.startsWith('INSERT INTO guest_merges')) {
        guestMergedInDb = true;
        return { rows: [], rowCount: 1 };
      }

      return { rows: [], rowCount: 1 };
    },
    release() {},
  };

  globalThis.__scrollyPgPool = {
    async connect() {
      return mockClient;
    },
  } as unknown as typeof globalThis.__scrollyPgPool;

  try {
    // 1. First attempt fails on UPDATE users -> must ROLLBACK profile claim
    await assert.rejects(
      () =>
        auth.mergeGuestDataIntoUser({
          userId: 'pg-user-1',
          guestId: 'pg-guest-1',
          boundDeviceId: 'pg-guest-1',
          mode: 'merge',
        }),
      /pg_update_users_failed/
    );
    assert.ok(queries.includes('BEGIN'));
    assert.ok(queries.includes('ROLLBACK'));
    assert.equal(profileUserIdInDb, null);
    assert.equal(guestMergedInDb, false);

    // 2. Retry succeeds -> commits atomically and records guest_merges
    queries.length = 0;
    failOnUpdateUsers = false;
    const merged = await auth.mergeGuestDataIntoUser({
      userId: 'pg-user-1',
      guestId: 'pg-guest-1',
      boundDeviceId: 'pg-guest-1',
      mode: 'merge',
    });
    assert.ok(merged);
    assert.equal(merged.xp, 565);
    assert.ok(queries.includes('BEGIN'));
    assert.ok(queries.includes('COMMIT'));
    assert.equal(guestMergedInDb, true);

    // 3. Second retry hits guest_merges idempotency guard -> returns 565 XP without UPDATE users
    queries.length = 0;
    const idempotent = await auth.mergeGuestDataIntoUser({
      userId: 'pg-user-1',
      guestId: 'pg-guest-1',
      boundDeviceId: 'pg-guest-1',
      mode: 'merge',
    });
    assert.ok(idempotent);
    assert.equal(idempotent.xp, 565);
    assert.equal(
      queries.some((q) => q.startsWith('UPDATE users')),
      false
    );
  } finally {
    delete process.env.DATABASE_URL;
    globalThis.__scrollyPgPool = undefined;
    globalThis.__scrollySchemaReadyPromise = undefined;
  }
});
