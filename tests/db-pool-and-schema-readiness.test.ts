import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Pool, PoolClient } from 'pg';
import './helpers/register-loader.mjs';
import {
  closePool,
  DEFAULT_PG_LOCK_TIMEOUT_MS,
  DEFAULT_PG_QUERY_TIMEOUT_MS,
  DEFAULT_PG_STATEMENT_TIMEOUT_MS,
  ensureSchema,
  getPool,
  resolvePoolTimeouts,
} from '@/lib/db';
import { listMigrationFiles, runDatabaseMigrations } from '@/lib/dbMigrations';
import {
  startHerokuCardScheduler,
  stopHerokuCardScheduler,
} from '@/lib/herokuCardScheduler';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

interface RecordedQuery {
  sql: string;
  params: unknown[];
}

function createFakePool(
  handler: (sql: string, params: unknown[]) => { rows: unknown[]; rowCount?: number }
) {
  const queries: RecordedQuery[] = [];
  let ended = false;

  const client = {
    query: async (sql: string, params: unknown[] = []) => {
      queries.push({ sql, params });
      const res = handler(sql, params);
      return { rows: res.rows, rowCount: res.rowCount ?? res.rows.length };
    },
    release: () => {},
  } as unknown as PoolClient;

  const pool = {
    query: async (sql: string, params: unknown[] = []) => {
      queries.push({ sql, params });
      const res = handler(sql, params);
      return { rows: res.rows, rowCount: res.rowCount ?? res.rows.length };
    },
    connect: async () => client,
    end: async () => {
      ended = true;
    },
  } as unknown as Pool;

  return {
    pool,
    queries,
    isEnded: () => ended,
  };
}

test('resolvePoolTimeouts applies bounded defaults and env overrides', () => {
  const defaults = resolvePoolTimeouts({});
  assert.equal(defaults.statement_timeout, DEFAULT_PG_STATEMENT_TIMEOUT_MS);
  assert.equal(defaults.query_timeout, DEFAULT_PG_QUERY_TIMEOUT_MS);
  assert.equal(defaults.lock_timeout, DEFAULT_PG_LOCK_TIMEOUT_MS);

  const custom = resolvePoolTimeouts({
    PG_STATEMENT_TIMEOUT_MS: '8000',
    PG_QUERY_TIMEOUT_MS: '12000',
    PG_LOCK_TIMEOUT_MS: '2500',
  });
  assert.equal(custom.statement_timeout, 8000);
  assert.equal(custom.query_timeout, 12000);
  assert.equal(custom.lock_timeout, 2500);

  const invalidAndClamped = resolvePoolTimeouts({
    PG_STATEMENT_TIMEOUT_MS: 'not-a-number',
    PG_QUERY_TIMEOUT_MS: '0',
    PG_LOCK_TIMEOUT_MS: '9999999',
  });
  assert.equal(invalidAndClamped.statement_timeout, DEFAULT_PG_STATEMENT_TIMEOUT_MS);
  assert.equal(invalidAndClamped.query_timeout, DEFAULT_PG_QUERY_TIMEOUT_MS);
  assert.equal(invalidAndClamped.lock_timeout, 300_000);
});

test('getPool configures 6-connection cap, timeouts, and closePool drains cleanly', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  const prevStmt = process.env.PG_STATEMENT_TIMEOUT_MS;
  const prevQuery = process.env.PG_QUERY_TIMEOUT_MS;
  const prevLock = process.env.PG_LOCK_TIMEOUT_MS;

  await closePool();
  process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/scrolly_test?sslmode=disable';
  process.env.PG_STATEMENT_TIMEOUT_MS = '9000';
  process.env.PG_QUERY_TIMEOUT_MS = '11000';
  process.env.PG_LOCK_TIMEOUT_MS = '3000';

  try {
    const pool = getPool();
    const opts = pool.options as {
      max?: number;
      statement_timeout?: number;
      query_timeout?: number;
      lock_timeout?: number;
    };
    assert.equal(opts.max, 6);
    assert.equal(opts.statement_timeout, 9000);
    assert.equal(opts.query_timeout, 11000);
    assert.equal(opts.lock_timeout, 3000);

    await closePool();
    assert.equal(globalThis.__scrollyPgPool, undefined);
  } finally {
    await closePool();
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
    if (prevStmt === undefined) delete process.env.PG_STATEMENT_TIMEOUT_MS;
    else process.env.PG_STATEMENT_TIMEOUT_MS = prevStmt;
    if (prevQuery === undefined) delete process.env.PG_QUERY_TIMEOUT_MS;
    else process.env.PG_QUERY_TIMEOUT_MS = prevQuery;
    if (prevLock === undefined) delete process.env.PG_LOCK_TIMEOUT_MS;
    else process.env.PG_LOCK_TIMEOUT_MS = prevLock;
  }
});

test('ensureSchema runs zero DDL and zero advisory locks on normal boot and caches readiness', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  const prevAuto = process.env.AUTO_MIGRATE_ON_BOOT;
  const prevPool = globalThis.__scrollyPgPool;
  const prevReady = globalThis.__scrollySchemaReadyPromise;

  const fake = createFakePool((sql) => {
    if (sql.includes('to_regclass')) {
      return { rows: [{ facts_ready: true, scheduler_ready: true }] };
    }
    return { rows: [] };
  });

  process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/scrolly_test';
  delete process.env.AUTO_MIGRATE_ON_BOOT;
  globalThis.__scrollyPgPool = fake.pool;
  globalThis.__scrollySchemaReadyPromise = undefined;

  try {
    await ensureSchema();
    await ensureSchema(); // second call must hit cached promise

    assert.equal(fake.queries.length, 1);
    const executedSql = fake.queries.map((q) => q.sql).join('\n');
    assert.doesNotMatch(
      executedSql,
      /\b(CREATE|ALTER|DROP|TRUNCATE|INSERT|UPDATE|DELETE|pg_advisory_lock)\b/i,
      'ensureSchema must not execute DDL, DML, or advisory locks on normal boot'
    );
  } finally {
    globalThis.__scrollyPgPool = prevPool;
    globalThis.__scrollySchemaReadyPromise = prevReady;
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
    if (prevAuto === undefined) delete process.env.AUTO_MIGRATE_ON_BOOT;
    else process.env.AUTO_MIGRATE_ON_BOOT = prevAuto;
  }
});

test('cold startup logs report active pool timeouts and zero boot DDL without leaking DATABASE_URL or credentials', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  const prevAuto = process.env.AUTO_MIGRATE_ON_BOOT;
  const prevStmt = process.env.PG_STATEMENT_TIMEOUT_MS;
  const prevQuery = process.env.PG_QUERY_TIMEOUT_MS;
  const prevLock = process.env.PG_LOCK_TIMEOUT_MS;
  const prevConsoleInfo = console.info;

  const infoLogs: string[] = [];
  console.info = (...args: unknown[]) => {
    infoLogs.push(args.map((arg) => String(arg)).join(' '));
  };

  await closePool();
  const secretUser = 'scrolly_secret_user';
  const secretPass = 's3cr3t_p4ssw0rd_99';
  const secretHost = 'db-internal.scrolly.test';
  const secretUrl = `postgresql://${secretUser}:${secretPass}@${secretHost}:5432/scrolly_prod?sslmode=disable`;

  process.env.DATABASE_URL = secretUrl;
  delete process.env.AUTO_MIGRATE_ON_BOOT;
  process.env.PG_STATEMENT_TIMEOUT_MS = '15000';
  process.env.PG_QUERY_TIMEOUT_MS = '20000';
  process.env.PG_LOCK_TIMEOUT_MS = '5000';

  try {
    const pool = getPool();
    // Intercept pool.query for the read-only schema readiness check so no live DB is needed
    (pool as unknown as { query: (sql: string) => Promise<{ rows: unknown[]; rowCount: number }> }).query =
      async (sql: string) => {
        assert.match(sql, /to_regclass/);
        return { rows: [{ facts_ready: true, scheduler_ready: true }], rowCount: 1 };
      };

    await ensureSchema();

    // Repeat calls must reuse singleton pool and cached readiness promise without duplicating cold-start logs
    getPool();
    await ensureSchema();

    const poolLogs = infoLogs.filter((line) => line.includes('[db] Pool initialized'));
    const schemaLogs = infoLogs.filter((line) => line.includes('[db] Schema readiness verified'));

    assert.equal(poolLogs.length, 1, 'should emit exactly one cold-start pool init log');
    assert.equal(
      poolLogs[0],
      '[db] Pool initialized (max=6, statement_timeout=15000ms, query_timeout=20000ms, lock_timeout=5000ms)'
    );

    assert.equal(schemaLogs.length, 1, 'should emit exactly one schema readiness log');
    assert.equal(
      schemaLogs[0],
      '[db] Schema readiness verified (read-only check, 0 boot DDL executed)'
    );

    const combined = infoLogs.join('\n');
    assert.ok(!combined.includes(secretUrl), 'logs must never include DATABASE_URL');
    assert.ok(!combined.includes(secretUser), 'logs must never include DB username');
    assert.ok(!combined.includes(secretPass), 'logs must never include DB password');
    assert.ok(!combined.includes(secretHost), 'logs must never include DB hostname');
    assert.ok(!combined.includes('postgresql://'), 'logs must never include connection URI');
  } finally {
    console.info = prevConsoleInfo;
    await closePool();
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
    if (prevAuto === undefined) delete process.env.AUTO_MIGRATE_ON_BOOT;
    else process.env.AUTO_MIGRATE_ON_BOOT = prevAuto;
    if (prevStmt === undefined) delete process.env.PG_STATEMENT_TIMEOUT_MS;
    else process.env.PG_STATEMENT_TIMEOUT_MS = prevStmt;
    if (prevQuery === undefined) delete process.env.PG_QUERY_TIMEOUT_MS;
    else process.env.PG_QUERY_TIMEOUT_MS = prevQuery;
    if (prevLock === undefined) delete process.env.PG_LOCK_TIMEOUT_MS;
    else process.env.PG_LOCK_TIMEOUT_MS = prevLock;
  }
});

test('runDatabaseMigrations executes tracked SQL migrations idempotently under a bounded advisory lock', async () => {
  const appliedVersions = new Set<string>();
  const fake = createFakePool((sql, params) => {
    if (sql.includes('SELECT version FROM public.schema_migrations')) {
      return { rows: Array.from(appliedVersions).map((version) => ({ version })) };
    }
    if (sql.includes('INSERT INTO public.schema_migrations')) {
      appliedVersions.add(String(params[0]));
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('FROM pg_indexes')) {
      return { rows: [{ exists: true }] };
    }
    return { rows: [] };
  });

  const expectedFiles = await listMigrationFiles(path.join(root, 'migrations'));
  assert.ok(expectedFiles.includes('000_base_schema.sql'));
  assert.ok(expectedFiles.includes('001_create_stories.sql'));
  assert.ok(expectedFiles.includes('006_studio_pro.sql'));
  assert.ok(expectedFiles.includes('007_reconcile_schema_and_scheduler_locks.sql'));

  const firstRun = await runDatabaseMigrations({
    pool: fake.pool,
    migrationsDir: path.join(root, 'migrations'),
    skipSeed: true,
    lockTimeoutMs: 7000,
  });
  assert.deepEqual(firstRun.applied, expectedFiles);
  assert.deepEqual(firstRun.skipped, []);

  // Verify bounded lock_timeout was set before pg_advisory_lock and unlocked afterward
  const lockTimeoutIdx = fake.queries.findIndex((q) => q.sql.includes("SET lock_timeout = '7000ms'"));
  const lockIdx = fake.queries.findIndex((q) => q.sql.includes('pg_advisory_lock'));
  const unlockIdx = fake.queries.findIndex((q) => q.sql.includes('pg_advisory_unlock'));
  assert.ok(lockTimeoutIdx >= 0, 'lock_timeout must be set');
  assert.ok(lockIdx > lockTimeoutIdx, 'pg_advisory_lock must run after lock_timeout is set');
  assert.ok(unlockIdx > lockIdx, 'pg_advisory_unlock must run in finally');

  // Second run must be completely idempotent (0 newly applied files)
  const secondRun = await runDatabaseMigrations({
    pool: fake.pool,
    migrationsDir: path.join(root, 'migrations'),
    skipSeed: true,
  });
  assert.deepEqual(secondRun.applied, []);
  assert.deepEqual(secondRun.skipped, expectedFiles);
});

test('Procfile, package.json, and stopHerokuCardScheduler wire release phase and graceful timer cleanup', () => {
  const procfile = fs.readFileSync(path.join(root, 'Procfile'), 'utf8');
  assert.match(procfile, /^release:\s+npm run db:migrate$/m);
  assert.match(procfile, /^web:\s+npm run start$/m);

  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
  };
  assert.equal(pkg.scripts['db:migrate'], 'node scripts/db-migrate.mjs');
  assert.match(pkg.scripts.start, /--max-old-space-size=384/);

  const prevDbUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/scrolly_test';
  try {
    stopHerokuCardScheduler();
    startHerokuCardScheduler();
    assert.equal(globalThis.__scrollyHerokuSchedulerStarted, true);
    assert.ok(globalThis.__scrollySchedulerStartupTimer);
    assert.ok(globalThis.__scrollySchedulerPeriodicTimer);

    stopHerokuCardScheduler();
    assert.equal(globalThis.__scrollyHerokuSchedulerStarted, false);
    assert.equal(globalThis.__scrollySchedulerStartupTimer, undefined);
    assert.equal(globalThis.__scrollySchedulerPeriodicTimer, undefined);
  } finally {
    stopHerokuCardScheduler();
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
  }
});
