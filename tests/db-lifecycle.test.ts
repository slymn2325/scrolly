import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Pool } from 'pg';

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

register(
  `data:text/javascript,${encodeURIComponent(loaderSource)}`,
  pathToFileURL(import.meta.filename).href
);

const dbMod = await import('../lib/db.ts');
const migrationsMod = await import('../lib/dbMigrations.ts');
const schedulerMod = await import('../lib/herokuCardScheduler.ts');
const instrumentationMod = await import('../instrumentation.ts');

interface MockQueryRecord {
  sql: string;
  values?: unknown[];
}

function createSimulatedDbPool(initialApplied: string[] = []) {
  const applied = new Set<string>(initialApplied);
  const indexes = new Set<string>();
  const queries: MockQueryRecord[] = [];
  let factsSeeded = false;
  let vocabSeeded = false;
  let released = 0;
  let ended = 0;

  const execute = async (sql: string, values?: unknown[]) => {
    queries.push({ sql, values });
    const normalized = sql.trim();

    if (/SELECT version FROM schema_migrations/i.test(normalized)) {
      return {
        rows: [...applied].sort().map((version) => ({ version })),
        rowCount: applied.size,
      };
    }

    if (/INSERT INTO schema_migrations/i.test(normalized) && Array.isArray(values)) {
      applied.add(String(values[0]));
      return { rows: [], rowCount: 1 };
    }

    if (/FROM pg_indexes/i.test(normalized) && Array.isArray(values)) {
      return { rows: [{ exists: indexes.has(String(values[0])) }], rowCount: 1 };
    }

    if (/CREATE UNIQUE INDEX IF NOT EXISTS idx_fact_events_xp_once/i.test(normalized)) {
      indexes.add('idx_fact_events_xp_once');
      return { rows: [], rowCount: 0 };
    }

    if (/CREATE UNIQUE INDEX IF NOT EXISTS idx_quiz_submissions_daily_once/i.test(normalized)) {
      indexes.add('idx_quiz_submissions_daily_once');
      return { rows: [], rowCount: 0 };
    }

    if (/FROM facts/i.test(normalized) && /seeded_static_count/i.test(normalized)) {
      const slugs = Array.isArray(values?.[0]) ? (values[0] as string[]) : [];
      return {
        rows: [
          {
            total: factsSeeded ? slugs.length : 0,
            stats_count: factsSeeded ? 5 : 0,
            seeded_static_count: factsSeeded ? slugs.length : 0,
            missing_static_fields: 0,
          },
        ],
        rowCount: 1,
      };
    }

    if (/INSERT INTO facts/i.test(normalized)) {
      factsSeeded = true;
      return { rows: [], rowCount: 1 };
    }

    if (/FROM vocabulary_cards/i.test(normalized) && /missing_v2_fields/i.test(normalized)) {
      const words = Array.isArray(values?.[0]) ? (values[0] as string[]) : [];
      return {
        rows: [
          {
            seeded_count: vocabSeeded ? words.length : 0,
            missing_v2_fields: 0,
          },
        ],
        rowCount: 1,
      };
    }

    if (/INSERT INTO vocabulary_cards/i.test(normalized)) {
      vocabSeeded = true;
      return { rows: [], rowCount: 1 };
    }

    if (/to_regclass\('public\.schema_migrations'\)/i.test(normalized)) {
      return {
        rows: [
          {
            has_migrations_table: applied.size > 0,
            has_facts: true,
            has_profiles: true,
            has_vocabulary_cards: true,
            has_scheduler_state: true,
            has_stories: true,
          },
        ],
        rowCount: 1,
      };
    }

    return { rows: [], rowCount: 0 };
  };

  const client = {
    query: execute,
    release: () => {
      released += 1;
    },
  };

  const pool = {
    query: execute,
    connect: async () => client,
    end: async () => {
      ended += 1;
    },
  };

  return {
    pool,
    queries,
    applied,
    indexes,
    getReleasedCount: () => released,
    getEndedCount: () => ended,
  };
}

test('Procfile and package.json declare release migration phase and preserve memory limit', () => {
  const procfile = fs.readFileSync(path.join(root, 'Procfile'), 'utf8');
  assert.match(procfile, /^release:\s*npm run db:migrate$/m);
  assert.match(procfile, /^web:\s*npm run start$/m);

  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
  };
  assert.ok(pkg.scripts['db:migrate'], 'package.json must define db:migrate script');
  assert.match(pkg.scripts['db:migrate'], /scripts\/migrate\.mjs/);
  assert.match(pkg.scripts.start, /--max-old-space-size=384/);
});

test('getPool configures bounded default and env-overridable timeouts while preserving max cap', async () => {
  const savedEnv = {
    DATABASE_URL: process.env.DATABASE_URL,
    NEXT_PHASE: process.env.NEXT_PHASE,
    DB_STATEMENT_TIMEOUT_MS: process.env.DB_STATEMENT_TIMEOUT_MS,
    DB_QUERY_TIMEOUT_MS: process.env.DB_QUERY_TIMEOUT_MS,
    DB_LOCK_TIMEOUT_MS: process.env.DB_LOCK_TIMEOUT_MS,
  };

  try {
    await dbMod.closePool();
    process.env.DATABASE_URL = 'postgres://user:pass@localhost:5432/scrolly';
    delete process.env.NEXT_PHASE;
    delete process.env.DB_STATEMENT_TIMEOUT_MS;
    delete process.env.DB_QUERY_TIMEOUT_MS;
    delete process.env.DB_LOCK_TIMEOUT_MS;

    const defaults = dbMod.resolvePoolTimeouts();
    assert.equal(defaults.statement_timeout, dbMod.DEFAULT_STATEMENT_TIMEOUT_MS);
    assert.equal(defaults.query_timeout, dbMod.DEFAULT_QUERY_TIMEOUT_MS);
    assert.equal(defaults.lock_timeout, dbMod.DEFAULT_LOCK_TIMEOUT_MS);

    const runtimePool = dbMod.getPool();
    assert.equal(runtimePool.options.max, 6);
    assert.equal(runtimePool.options.statement_timeout, dbMod.DEFAULT_STATEMENT_TIMEOUT_MS);
    assert.equal(runtimePool.options.query_timeout, dbMod.DEFAULT_QUERY_TIMEOUT_MS);
    assert.equal(runtimePool.options.lock_timeout, dbMod.DEFAULT_LOCK_TIMEOUT_MS);
    await dbMod.closePool();

    process.env.NEXT_PHASE = 'phase-production-build';
    process.env.DB_STATEMENT_TIMEOUT_MS = '9000';
    process.env.DB_QUERY_TIMEOUT_MS = '12000';
    process.env.DB_LOCK_TIMEOUT_MS = '3000';

    const buildPool = dbMod.getPool();
    assert.equal(buildPool.options.max, 2);
    assert.equal(buildPool.options.statement_timeout, 9000);
    assert.equal(buildPool.options.query_timeout, 12000);
    assert.equal(buildPool.options.lock_timeout, 3000);
    await dbMod.closePool();
  } finally {
    await dbMod.closePool();
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('SQL migrations reconcile all core tables and run idempotently twice under bounded advisory lock', async () => {
  const migrationFiles = migrationsMod.listMigrationFiles(path.join(root, 'migrations'));
  assert.deepEqual(migrationFiles, [
    '000_core_schema.sql',
    '001_create_stories.sql',
    '002_b2b_creator_studio.sql',
    '003_embed_access_controls.sql',
    '004_global_i18n_and_language_lab.sql',
    '005_retention_and_games.sql',
    '006_studio_pro.sql',
  ]);

  const combinedSql = migrationFiles
    .map((f) => fs.readFileSync(path.join(root, 'migrations', f), 'utf8'))
    .join('\n');

  for (const requiredObject of [
    'ui_translations',
    'facts',
    'fact_guess_buckets',
    'fact_events',
    'growth_events',
    'users',
    'user_sessions',
    'guest_merges',
    'auth_otps',
    'profiles',
    'user_srs_queue',
    'quiz_submissions',
    'duel_rooms',
    'duel_match_history',
    'vocabulary_cards',
    'contact_messages',
    'fact_likes',
    'scheduler_state',
    'challenges',
    'challenge_attempts',
    'daily_guess_attempts',
    'friend_leagues',
    'friend_league_members',
    'stories',
    'story_usage',
    'story_events',
    'studio_pro_waitlist',
    'ai_daily_usage',
    'fact_engagement_summary',
  ]) {
    assert.ok(
      combinedSql.includes(requiredObject),
      `Reconciled migrations must include ${requiredObject}`
    );
  }

  const sim = createSimulatedDbPool();

  // First run applies all tracked SQL migrations and seeds content
  const firstRun = await migrationsMod.runDatabaseMigrations(sim.pool as unknown as Pool, {
    migrationsDir: path.join(root, 'migrations'),
    lockTimeoutMs: 15_000,
    statementTimeoutMs: 60_000,
  });

  assert.deepEqual(firstRun.appliedVersions, migrationFiles);
  assert.deepEqual(firstRun.skippedVersions, []);
  assert.equal(firstRun.factsSeeded, true);
  assert.equal(firstRun.vocabularySeeded, true);
  assert.equal(sim.getReleasedCount(), 1);

  const lockTimeoutIdx = sim.queries.findIndex((q) => /set_config\('lock_timeout'/i.test(q.sql));
  const advisoryLockIdx = sim.queries.findIndex((q) => /pg_advisory_lock/i.test(q.sql));
  const advisoryUnlockIdx = sim.queries.findIndex((q) => /pg_advisory_unlock/i.test(q.sql));
  assert.ok(lockTimeoutIdx >= 0, 'Migration runner must set lock_timeout');
  assert.ok(
    advisoryLockIdx > lockTimeoutIdx,
    'lock_timeout must be configured before acquiring pg_advisory_lock'
  );
  assert.ok(advisoryUnlockIdx > advisoryLockIdx, 'pg_advisory_unlock must run before release');

  // Second run is a fast idempotent no-op
  const secondRun = await migrationsMod.runDatabaseMigrations(sim.pool as unknown as Pool, {
    migrationsDir: path.join(root, 'migrations'),
  });

  assert.deepEqual(secondRun.appliedVersions, []);
  assert.deepEqual(secondRun.skippedVersions, migrationFiles);
  assert.equal(secondRun.factsSeeded, false);
  assert.equal(secondRun.vocabularySeeded, false);
  assert.equal(sim.getReleasedCount(), 2);
});

test('ensureSchema runs zero DDL and zero advisory locks in production and caches readiness', async () => {
  assert.equal(dbMod.initDb, dbMod.ensureSchema);

  const savedNodeEnv = process.env.NODE_ENV;
  const savedDbUrl = process.env.DATABASE_URL;
  const savedAutoMigrate = process.env.DB_AUTO_MIGRATE_ON_BOOT;

  const migrationFiles = migrationsMod.listMigrationFiles(path.join(root, 'migrations'));
  const sim = createSimulatedDbPool(migrationFiles);

  try {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    process.env.DATABASE_URL = 'postgres://user:pass@localhost:5432/scrolly';
    process.env.DB_AUTO_MIGRATE_ON_BOOT = '1'; // Must be ignored in production

    assert.equal(dbMod.shouldAutoMigrateOnBoot(), false);

    globalThis.__scrollyPgPool = sim.pool as unknown as Pool;
    globalThis.__scrollySchemaReadyPromise = undefined;

    await dbMod.ensureSchema();
    const queryCountAfterFirstCall = sim.queries.length;
    assert.ok(queryCountAfterFirstCall <= 2, 'Readiness check should execute at most 2 read queries');

    for (const q of sim.queries) {
      assert.doesNotMatch(
        q.sql,
        /\b(CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|pg_advisory_lock)\b/i,
        `Production ensureSchema must not execute DDL or advisory locks: ${q.sql}`
      );
    }

    // Second call uses cached promise and executes zero additional queries
    await dbMod.ensureSchema();
    assert.equal(sim.queries.length, queryCountAfterFirstCall);

    // Local development opt-in flag works outside production
    (process.env as Record<string, string | undefined>).NODE_ENV = 'development';
    process.env.DB_AUTO_MIGRATE_ON_BOOT = '1';
    assert.equal(dbMod.shouldAutoMigrateOnBoot(), true);
  } finally {
    globalThis.__scrollyPgPool = undefined;
    globalThis.__scrollySchemaReadyPromise = undefined;
    (process.env as Record<string, string | undefined>).NODE_ENV = savedNodeEnv;
    if (savedDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = savedDbUrl;
    if (savedAutoMigrate === undefined) delete process.env.DB_AUTO_MIGRATE_ON_BOOT;
    else process.env.DB_AUTO_MIGRATE_ON_BOOT = savedAutoMigrate;
  }
});

test('scheduler stop hook and instrumentation graceful shutdown stop timers and drain pool', async () => {
  const savedDbUrl = process.env.DATABASE_URL;
  const savedPhase = process.env.NEXT_PHASE;
  const sim = createSimulatedDbPool();

  try {
    process.env.DATABASE_URL = 'postgres://user:pass@localhost:5432/scrolly';
    delete process.env.NEXT_PHASE;

    globalThis.__scrollyPgPool = sim.pool as unknown as Pool;
    globalThis.__scrollyShutdownPromise = undefined;

    schedulerMod.stopHerokuCardScheduler();
    schedulerMod.startHerokuCardScheduler();
    assert.equal(globalThis.__scrollyHerokuSchedulerStarted, true);
    assert.ok(globalThis.__scrollySchedulerStartupTimer, 'Startup timer should be tracked');
    assert.ok(globalThis.__scrollySchedulerPeriodicTimer, 'Periodic timer should be tracked');

    const beforeSigterm = process.listenerCount('SIGTERM');
    const beforeSigint = process.listenerCount('SIGINT');
    globalThis.__scrollyShutdownHandlersRegistered = false;
    instrumentationMod.registerShutdownHandlers();
    instrumentationMod.registerShutdownHandlers(); // Idempotent guard
    assert.equal(process.listenerCount('SIGTERM'), beforeSigterm + 1);
    assert.equal(process.listenerCount('SIGINT'), beforeSigint + 1);

    await instrumentationMod.runGracefulShutdown('SIGTERM');

    assert.equal(globalThis.__scrollyHerokuSchedulerStarted, false);
    assert.equal(globalThis.__scrollySchedulerStartupTimer, undefined);
    assert.equal(globalThis.__scrollySchedulerPeriodicTimer, undefined);
    assert.equal(sim.getEndedCount(), 1, 'Graceful shutdown must await pool.end()');
    assert.equal(globalThis.__scrollyPgPool, undefined);
  } finally {
    schedulerMod.stopHerokuCardScheduler();
    globalThis.__scrollyPgPool = undefined;
    globalThis.__scrollyShutdownPromise = undefined;
    if (savedDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = savedDbUrl;
    if (savedPhase === undefined) delete process.env.NEXT_PHASE;
    else process.env.NEXT_PHASE = savedPhase;
  }
});
