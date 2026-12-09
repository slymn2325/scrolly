import assert from 'node:assert/strict';
import fs from 'node:fs';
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

process.env.DATABASE_URL = 'postgresql://mock:mock@localhost:5432/scrolly';
globalThis.__scrollySchemaReadyPromise = Promise.resolve();

const { loadSeedFactsFromDisk } = await import('../lib/db.ts');
const { syncAuthenticatedUserFromEvents } = await import('../lib/auth.ts');
const { POST } = await import('../app/api/events/route.ts');

const seedFacts = loadSeedFactsFromDisk().filter(
  (f): f is typeof f & { slug: string } => typeof f.slug === 'string' && f.slug.length > 0
);
const sampleSlugs: string[] = seedFacts.slice(0, 60).map((f) => f.slug);
const factWithSketch = seedFacts.find(
  (f) => f.sketchType && f.sketchType !== f.slug && !sampleSlugs.slice(0, 3).includes(f.slug)
);

interface FactEventRecord {
  device_id: string;
  user_id: string | null;
  fact_slug: string;
  category: string;
  event_type: string;
  meta: Record<string, unknown>;
}

interface MockFactRow {
  slug: string;
  sketch_type: string | null;
  likes_count: number;
}

interface MockDbOptions {
  initialFacts?: MockFactRow[];
  initialLikes?: Array<{ device_id: string; fact_slug: string }>;
  initialEvents?: FactEventRecord[];
  /** Optional filter to simulate concurrent inserts beating conditional WHERE NOT EXISTS */
  conditionalInsertFilter?: (slug: string, eventType: string) => boolean;
}

function createStatefulMockPool(options: MockDbOptions = {}) {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const factEvents: FactEventRecord[] = [...(options.initialEvents ?? [])];
  const factLikes = new Set<string>(
    (options.initialLikes ?? []).map((l) => `${l.device_id}\0${l.fact_slug}`)
  );
  const facts: MockFactRow[] =
    options.initialFacts ??
    sampleSlugs.map((slug, idx) => ({
      slug,
      sketch_type: seedFacts[idx]?.sketchType ?? null,
      likes_count: 10,
    }));
  const profiles = new Map<string, Record<string, unknown>>();
  const users = new Map<string, Record<string, unknown>>();

  const pool = {
    queries,
    factEvents,
    factLikes,
    facts,
    profiles,
    users,
    resetQueryLog() {
      queries.length = 0;
    },
    async connect() {
      return {
        query: (sql: string, params: unknown[] = []) => pool.query(sql, params),
        release() {},
      };
    },
    async query(sql: string, params: unknown[] = []) {
      const norm = sql.replace(/\s+/g, ' ').trim();
      if (norm === 'BEGIN' || norm === 'COMMIT' || norm === 'ROLLBACK') {
        return { rows: [], rowCount: 0 };
      }
      queries.push({ sql: norm, params });

      if (norm.startsWith('SELECT') && norm.includes('FROM profiles')) {
        const deviceId = String(params[0] ?? '');
        const p = profiles.get(deviceId);
        return p ? { rows: [p], rowCount: 1 } : { rows: [], rowCount: 0 };
      }

      if (norm.startsWith('SELECT') && norm.includes('FROM users')) {
        const userId = String(params[0] ?? '');
        const u = users.get(userId);
        return u ? { rows: [u], rowCount: 1 } : { rows: [], rowCount: 0 };
      }

      if (norm.startsWith('SELECT') && norm.includes('FROM fact_events')) {
        const deviceId = String(params[0] ?? '');
        const slugArr = (params[1] as string[]) ?? [];
        const slugSet = new Set(slugArr);
        const grouped = new Map<
          string,
          { fact_slug: string; event_type: string; has_qualifying_quiz: boolean }
        >();
        for (const ev of factEvents) {
          if (ev.device_id !== deviceId || !slugSet.has(ev.fact_slug)) continue;
          const key = `${ev.fact_slug}\0${ev.event_type}`;
          const qualifying =
            ev.event_type === 'quiz_answer' &&
            String(ev.meta?.correct) === 'true' &&
            String(ev.meta?.award_xp) === 'true';
          const prev = grouped.get(key);
          if (prev) {
            prev.has_qualifying_quiz = prev.has_qualifying_quiz || qualifying;
          } else {
            grouped.set(key, {
              fact_slug: ev.fact_slug,
              event_type: ev.event_type,
              has_qualifying_quiz: qualifying,
            });
          }
        }
        const rows = Array.from(grouped.values());
        return { rows, rowCount: rows.length };
      }

      if (norm.startsWith('INSERT INTO fact_events')) {
        const deviceId = String(params[0] ?? '');
        const userId = (params[1] as string | null) ?? null;
        const slugArr = (params[2] as string[]) ?? [];
        const catArr = (params[3] as string[]) ?? [];
        const typeArr = (params[4] as string[]) ?? [];
        const metaArr = (params[5] as string[]) ?? [];

        const isConditional = norm.includes('WHERE NOT EXISTS');
        const insertedRows: Array<{ fact_slug: string; event_type: string }> = [];

        for (let i = 0; i < slugArr.length; i++) {
          const slug = slugArr[i];
          const eventType = typeArr[i];
          if (isConditional) {
            const exists = factEvents.some(
              (fe) =>
                fe.device_id === deviceId &&
                fe.fact_slug === slug &&
                fe.event_type === eventType
            );
            if (exists) continue;
            if (options.conditionalInsertFilter && !options.conditionalInsertFilter(slug, eventType)) {
              continue;
            }
          }
          let parsedMeta: Record<string, unknown>;
          try {
            parsedMeta = JSON.parse(metaArr[i] || '{}');
          } catch {
            parsedMeta = {};
          }
          factEvents.push({
            device_id: deviceId,
            user_id: userId,
            fact_slug: slug,
            category: catArr[i],
            event_type: eventType,
            meta: parsedMeta,
          });
          insertedRows.push({ fact_slug: slug, event_type: eventType });
        }

        return isConditional
          ? { rows: insertedRows, rowCount: insertedRows.length }
          : { rows: [], rowCount: insertedRows.length };
      }

      if (norm.startsWith('INSERT INTO fact_likes')) {
        const slugArr = (params[0] as string[]) ?? [];
        const deviceId = String(params[1] ?? '');
        const inserted: Array<{ fact_slug: string }> = [];
        for (const slug of slugArr) {
          const key = `${deviceId}\0${slug}`;
          if (!factLikes.has(key)) {
            factLikes.add(key);
            inserted.push({ fact_slug: slug });
          }
        }
        return { rows: inserted, rowCount: inserted.length };
      }

      if (norm.startsWith('DELETE FROM fact_likes')) {
        const deviceId = String(params[0] ?? '');
        const slugArr = (params[1] as string[]) ?? [];
        const deleted: Array<{ fact_slug: string }> = [];
        for (const slug of slugArr) {
          const key = `${deviceId}\0${slug}`;
          if (factLikes.delete(key)) {
            deleted.push({ fact_slug: slug });
          }
        }
        return { rows: deleted, rowCount: deleted.length };
      }

      if (norm.startsWith('UPDATE facts')) {
        const slugArr = (params[0] as string[]) ?? [];
        const deltaArr = (params[1] as number[]) ?? [];
        const rows: Array<{ input_slug: string; slug: string; likes_count: number }> = [];
        for (let i = 0; i < slugArr.length; i++) {
          const inputSlug = slugArr[i];
          const delta = Number(deltaArr[i] ?? 0);
          for (const fact of facts) {
            if (fact.slug === inputSlug || fact.sketch_type === inputSlug) {
              fact.likes_count = Math.max(0, (fact.likes_count ?? 0) + delta);
              rows.push({
                input_slug: inputSlug,
                slug: fact.slug,
                likes_count: fact.likes_count,
              });
            }
          }
        }
        return { rows, rowCount: rows.length };
      }

      if (norm.startsWith('INSERT INTO profiles')) {
        const deviceId = String(params[0] ?? '');
        if (norm.includes('ON CONFLICT (device_id) DO NOTHING')) {
          if (!profiles.has(deviceId)) {
            profiles.set(deviceId, {
              device_id: deviceId,
              user_id: params[1] ?? null,
              username: params[2] ?? 'Merak Kâşifi',
              xp: 0,
              seen_ids: [],
              favorite_ids: [],
              liked_ids: [],
            });
          }
          return { rows: [], rowCount: 1 };
        }
        profiles.set(deviceId, {
          device_id: deviceId,
          user_id: params[1] ?? null,
          username: params[2] ?? 'Merak Kâşifi',
          xp: Number(params[3] ?? 0),
          seen_ids: JSON.parse(String(params[4] ?? '[]')),
          favorite_ids: JSON.parse(String(params[5] ?? '[]')),
          liked_ids: JSON.parse(String(params[6] ?? '[]')),
        });
        return { rows: [], rowCount: 1 };
      }

      if (norm.startsWith('UPDATE users')) {
        return { rows: [], rowCount: 1 };
      }

      if (norm.startsWith('UPDATE profiles')) {
        return { rows: [], rowCount: 1 };
      }

      return { rows: [], rowCount: 0 };
    },
  };

  return pool;
}

let ipCounter = 1;
function makeEventsRequest(
  deviceId: string,
  events: Array<Record<string, unknown>>,
  extraBody: Record<string, unknown> = {}
) {
  const ip = `10.1.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;
  return new Request('http://localhost:3000/api/events', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost:3000',
      'x-forwarded-for': ip,
    },
    body: JSON.stringify({
      device_id: deviceId,
      events,
      ...extraBody,
    }),
  });
}

test('50-event mixed batch executes <= 11 SQL queries and caps XP at MAX_XP_PER_BATCH (150)', async () => {
  const deviceId = 'dev_batch_50_test_01';
  const preliked = sampleSlugs.slice(10, 15).map((fact_slug) => ({ device_id: deviceId, fact_slug }));
  const mockPool = createStatefulMockPool({ initialLikes: preliked });
  globalThis.__scrollyPgPool = mockPool as unknown as typeof globalThis.__scrollyPgPool;

  const events = [
    // 10 like
    ...sampleSlugs.slice(0, 10).map((fact_slug) => ({
      device_id: deviceId,
      fact_slug,
      category: 'space',
      event_type: 'like',
    })),
    // 5 unlike
    ...sampleSlugs.slice(10, 15).map((fact_slug) => ({
      device_id: deviceId,
      fact_slug,
      category: 'space',
      event_type: 'unlike',
    })),
    // 10 save
    ...sampleSlugs.slice(15, 25).map((fact_slug) => ({
      device_id: deviceId,
      fact_slug,
      category: 'nature',
      event_type: 'save',
    })),
    // 10 view
    ...sampleSlugs.slice(25, 35).map((fact_slug) => ({
      device_id: deviceId,
      fact_slug,
      category: 'science',
      event_type: 'view',
    })),
    // 5 card_dwell
    ...sampleSlugs.slice(35, 40).map((fact_slug) => ({
      device_id: deviceId,
      fact_slug,
      category: 'science',
      event_type: 'card_dwell',
    })),
    // 5 quiz_answer
    ...sampleSlugs.slice(40, 45).map((fact_slug) => ({
      device_id: deviceId,
      fact_slug,
      category: 'history',
      event_type: 'quiz_answer',
      meta: { correct: true, award_xp: true },
    })),
    // 5 share
    ...sampleSlugs.slice(45, 50).map((fact_slug) => ({
      device_id: deviceId,
      fact_slug,
      category: 'history',
      event_type: 'share',
    })),
  ];

  assert.equal(events.length, 50);

  const res = await POST(makeEventsRequest(deviceId, events));
  assert.equal(res.status, 200);
  const body = await res.json();

  assert.equal(body.ok, true);
  assert.equal(body.processed, 50);
  assert.equal(body.xpAwarded, 150, 'XP must be capped at MAX_XP_PER_BATCH (150)');
  assert.equal(Object.keys(body.likesMap).length, 15);
  assert.ok(
    mockPool.queries.length <= 11,
    `Expected <= 11 SQL queries for 50-event batch, got ${mockPool.queries.length}: ${mockPool.queries
      .map((q) => q.sql.slice(0, 60))
      .join(' | ')}`
  );

  // Verify likes_count incremented for liked slugs and decremented for unliked slugs
  for (const slug of sampleSlugs.slice(0, 10)) {
    assert.equal(body.likesMap[slug], 11);
  }
  for (const slug of sampleSlugs.slice(10, 15)) {
    assert.equal(body.likesMap[slug], 9);
  }
});

test('XP deduplication across like, save, view+card_dwell, quiz_answer, quick_guess, and share', async () => {
  const deviceId = 'dev_xp_dedup_test_02';
  const [slugA, slugB, slugC, slugD, slugE, slugF] = sampleSlugs;
  const mockPool = createStatefulMockPool();
  globalThis.__scrollyPgPool = mockPool as unknown as typeof globalThis.__scrollyPgPool;

  // First batch:
  // - like(A) twice -> +5 XP, processed +2
  // - save(B) twice -> +10 XP, processed +1
  // - view(C) + card_dwell(C) -> +15 XP total, processed +2 (both distinct event_types insert once)
  // - quiz_answer(D) non-qualifying + qualifying + duplicate qualifying -> +15 XP, processed +3
  // - quick_guess(E) with custom xp_awarded=12.9 -> +12 XP, processed +1
  // - share(F) twice -> +15 XP, processed +1
  // Total expected XP = 5 + 10 + 15 + 15 + 12 + 15 = 72
  // Total expected processed = 2 + 1 + 2 + 3 + 1 + 1 = 10
  const batch1 = [
    { fact_slug: slugA, event_type: 'like' },
    { fact_slug: slugA, event_type: 'like' },
    { fact_slug: slugB, event_type: 'save' },
    { fact_slug: slugB, event_type: 'save' },
    { fact_slug: slugC, event_type: 'view' },
    { fact_slug: slugC, event_type: 'card_dwell' },
    { fact_slug: slugD, event_type: 'quiz_answer', meta: { correct: false, award_xp: true } },
    { fact_slug: slugD, event_type: 'quiz_answer', meta: { correct: true, award_xp: true } },
    { fact_slug: slugD, event_type: 'quiz_answer', meta: { correct: true, award_xp: true } },
    { fact_slug: slugE, event_type: 'quick_guess', meta: { xp_awarded: 12.9 } },
    { fact_slug: slugF, event_type: 'share' },
    { fact_slug: slugF, event_type: 'share' },
  ];

  const res1 = await POST(makeEventsRequest(deviceId, batch1));
  const body1 = await res1.json();
  assert.equal(res1.status, 200);
  assert.equal(body1.processed, 10);
  assert.equal(body1.xpAwarded, 72);

  // Second batch replaying all of the same events + quick_guess clamping/fallback on a new slug:
  // - replayed like(A), save(B), view(C), card_dwell(C), quiz_answer(D), quick_guess(E), share(F) -> 0 XP
  // - guess(slugB) with xp_awarded=99 -> clamped to 20 XP
  // - quick_guess(slugC) with invalid xp_awarded=-5 -> fallback 20 XP
  const batch2 = [
    { fact_slug: slugA, event_type: 'unlike' },
    { fact_slug: slugA, event_type: 'like' }, // prior like exists in fact_events -> 0 XP
    { fact_slug: slugB, event_type: 'save' },
    { fact_slug: slugC, event_type: 'view' },
    { fact_slug: slugC, event_type: 'card_dwell' },
    { fact_slug: slugD, event_type: 'quiz_answer', meta: { correct: true, award_xp: true } },
    { fact_slug: slugE, event_type: 'quick_guess', meta: { xp_awarded: 15 } },
    { fact_slug: slugF, event_type: 'share' },
    { fact_slug: slugB, event_type: 'guess', meta: { xp_awarded: 99 } },
    { fact_slug: slugC, event_type: 'quick_guess', meta: { xp_awarded: -5 } },
  ];

  const res2 = await POST(makeEventsRequest(deviceId, batch2));
  const body2 = await res2.json();
  assert.equal(res2.status, 200);
  assert.equal(body2.xpAwarded, 40, 'Only the two new guess/quick_guess events should award 20 + 20 XP');
});

test('intra-batch like/unlike toggling and likesMap keys for both slug and sketch_type', async () => {
  const deviceId = 'dev_toggle_test_03';
  assert.ok(factWithSketch, 'Expected at least one seed fact with a distinct sketchType');

  const slugA = sampleSlugs[0];
  const slugB = sampleSlugs[1];
  const slugC = sampleSlugs[2];
  const sketchInput = factWithSketch.sketchType!;
  const canonicalSlug = factWithSketch.slug;

  const mockPool = createStatefulMockPool({
    initialFacts: [
      { slug: slugA, sketch_type: null, likes_count: 5 },
      { slug: slugB, sketch_type: null, likes_count: 3 },
      { slug: slugC, sketch_type: null, likes_count: 0 },
      { slug: canonicalSlug, sketch_type: sketchInput, likes_count: 7 },
    ],
    initialLikes: [{ device_id: deviceId, fact_slug: slugC }],
  });
  globalThis.__scrollyPgPool = mockPool as unknown as typeof globalThis.__scrollyPgPool;

  const events = [
    // [like(A), unlike(A), like(A)] -> final liked, +1 likes_count (5->6), +5 XP
    { fact_slug: slugA, event_type: 'like' },
    { fact_slug: slugA, event_type: 'unlike' },
    { fact_slug: slugA, event_type: 'like' },
    // [like(B), unlike(B)] on fresh card -> final unliked, likes_count unchanged (3), +5 XP
    { fact_slug: slugB, event_type: 'like' },
    { fact_slug: slugB, event_type: 'unlike' },
    // [unlike(C)] on pre-liked card with likes_count=0 -> clamped at 0, 0 XP
    { fact_slug: slugC, event_type: 'unlike' },
    // [like(sketchInput)] -> updates canonicalSlug (7->8), populates likesMap[sketchInput] AND likesMap[canonicalSlug], +5 XP
    { fact_slug: sketchInput, event_type: 'like' },
  ];

  const res = await POST(makeEventsRequest(deviceId, events));
  const body = await res.json();

  assert.equal(res.status, 200);
  assert.equal(body.processed, 7);
  assert.equal(body.xpAwarded, 15, '5 XP each for slugA, slugB, and sketchInput');
  assert.equal(body.likesMap[slugA], 6);
  assert.equal(body.likesMap[slugB], undefined);
  assert.equal(body.likesMap[slugC], 0);
  assert.equal(body.likesMap[sketchInput], 8);
  assert.equal(body.likesMap[canonicalSlug], 8);
  assert.equal(mockPool.factLikes.has(`${deviceId}\0${slugA}`), true);
  assert.equal(mockPool.factLikes.has(`${deviceId}\0${slugB}`), false);
  assert.equal(mockPool.factLikes.has(`${deviceId}\0${slugC}`), false);
  assert.equal(mockPool.factLikes.has(`${deviceId}\0${sketchInput}`), true);
});

test('concurrent conditional insert race reconciles processed and XP from actually inserted rows', async () => {
  const deviceId = 'dev_race_test_04';
  const [slugA, slugB] = sampleSlugs;

  // Simulate another concurrent request inserting save(slugA) right before our conditional INSERT executes
  const mockPool = createStatefulMockPool({
    conditionalInsertFilter: (slug, eventType) => !(slug === slugA && eventType === 'save'),
  });
  globalThis.__scrollyPgPool = mockPool as unknown as typeof globalThis.__scrollyPgPool;

  const res = await POST(
    makeEventsRequest(deviceId, [
      { fact_slug: slugA, event_type: 'save' },
      { fact_slug: slugB, event_type: 'share' },
    ])
  );
  const body = await res.json();

  assert.equal(res.status, 200);
  assert.equal(body.processed, 1, 'Only share(slugB) was actually inserted');
  assert.equal(body.xpAwarded, 15, 'Only share(slugB) XP should be awarded');
});

test('syncAuthenticatedUserFromEvents locks user row FOR UPDATE and skips UPDATE profiles when skipProfileLinkUpdate is provided', async () => {
  const mockPool = createStatefulMockPool();
  const userId = 'user_sync_test_01';
  const deviceId = 'dev_sync_test_05';
  mockPool.users.set(userId, {
    id: userId,
    email: 'test@example.com',
    nickname: 'Explorer',
    xp: 100,
    weekly_xp: 20,
    daily_best_score: 0,
    last_daily_quiz_date: '',
    streak: 1,
    last_visit_date: '2026-01-01',
    seen_ids: [],
    favorite_ids: [],
    liked_ids: [],
    vocab_notebook: [],
    category_weights: {},
    category_accuracy: {},
    badges: [],
    linked_device_ids: [deviceId],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
  globalThis.__scrollyPgPool = mockPool as unknown as typeof globalThis.__scrollyPgPool;

  const existingUser = {
    id: userId,
    email: 'test@example.com',
    nickname: 'Explorer',
    xp: 100,
    weeklyXp: 20,
    dailyBestScore: 0,
    lastDailyQuizDate: '',
    streak: 1,
    lastVisitDate: '2026-01-01',
    seenIds: [],
    favoriteIds: [],
    likedIds: [],
    vocabNotebook: [],
    categoryWeights: {},
    categoryAccuracy: {},
    badges: [],
    linkedDeviceIds: [deviceId],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  // Fast path (used by POST /api/events)
  mockPool.resetQueryLog();
  await syncAuthenticatedUserFromEvents({
    userId,
    deviceId,
    xpDelta: 25,
    addedLikes: [sampleSlugs[0]],
    existingUser,
    skipProfileLinkUpdate: true,
  });

  assert.equal(
    mockPool.queries.length,
    2,
    'Fast path should run SELECT users FOR UPDATE and UPDATE users without UPDATE profiles'
  );
  assert.ok(mockPool.queries[0].sql.includes('FROM users') && mockPool.queries[0].sql.includes('FOR UPDATE'));
  assert.ok(mockPool.queries[1].sql.startsWith('UPDATE users'));

  // Default path (used by POST /api/leaderboard)
  mockPool.resetQueryLog();
  await syncAuthenticatedUserFromEvents({
    userId,
    deviceId,
    xpDelta: 25,
  });

  assert.equal(
    mockPool.queries.length,
    3,
    'Default path should still run SELECT users, UPDATE users, and UPDATE profiles'
  );
  assert.ok(mockPool.queries[0].sql.includes('FROM users'));
  assert.ok(mockPool.queries[1].sql.startsWith('UPDATE users'));
  assert.ok(mockPool.queries[2].sql.startsWith('UPDATE profiles'));
});

test('lib/db.ts defines composite index idx_fact_events_device_slug_type while preserving idx_fact_events_xp_once and pool max 6', () => {
  const dbSource = fs.readFileSync(path.join(root, 'lib/db.ts'), 'utf8');
  assert.match(
    dbSource,
    /CREATE INDEX IF NOT EXISTS idx_fact_events_device_slug_type\s+ON fact_events \(device_id, fact_slug, event_type\)/
  );
  assert.match(dbSource, /CREATE UNIQUE INDEX IF NOT EXISTS idx_fact_events_xp_once/);
  assert.match(dbSource, /max:\s*isBuildPhase\s*\?\s*2\s*:\s*6/);
});
