#!/usr/bin/env node
/**
 * SQL-first versioned PostgreSQL migration runner for Scrolly.
 *
 * Features:
 * - Tracks applied versions and SHA-256 checksums in `public.schema_migrations`.
 * - Coordinates concurrent deploys under a Postgres advisory lock (`pg_advisory_lock`).
 * - Safely baselines pre-existing databases provisioned by legacy `ensureSchema`.
 * - Works with Heroku Postgres SSL (`DATABASE_CA_CERT` or `rejectUnauthorized: false`)
 *   and local Postgres without SSL.
 * - Never executes during `NEXT_PHASE === 'phase-production-build'`.
 *
 * Usage:
 *   node scripts/db-migrate.mjs           # Apply pending migrations
 *   node scripts/db-migrate.mjs --status  # Print applied/pending migration status
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const MIGRATIONS_DIR = path.join(ROOT_DIR, 'migrations');

/** Stable Postgres advisory-lock key dedicated to release-phase SQL migrations. */
const MIGRATION_LOCK_KEY = 87201401;

const CANONICAL_APP_TABLES = [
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
  'ai_daily_usage',
  'story_events',
  'studio_pro_waitlist',
];

function loadEnvFiles() {
  if (process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0) {
    return;
  }
  for (const envName of ['.env.local', '.env']) {
    const envPath = path.join(ROOT_DIR, envName);
    if (!fs.existsSync(envPath)) continue;
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!(key in process.env)) {
        process.env[key] = val;
      }
    }
  }
}

export function resolveSslConfig(connectionString) {
  if (process.env.DATABASE_CA_CERT) {
    return { rejectUnauthorized: true, ca: process.env.DATABASE_CA_CERT };
  }
  const lower = connectionString.toLowerCase();
  const isLocalHost =
    lower.includes('@localhost:') ||
    lower.includes('@localhost/') ||
    lower.includes('@127.0.0.1:') ||
    lower.includes('@127.0.0.1/');
  if (lower.includes('sslmode=disable') || (isLocalHost && !lower.includes('sslmode=require'))) {
    return false;
  }
  return { rejectUnauthorized: false };
}

function discoverMigrations() {
  if (!fs.existsSync(MIGRATIONS_DIR)) {
    throw new Error(`Migrations directory not found: ${MIGRATIONS_DIR}`);
  }
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((file) => /^\d+_[a-zA-Z0-9_-]+\.sql$/.test(file))
    .sort((a, b) => a.localeCompare(b, 'en'));

  return files.map((filename) => {
    const fullPath = path.join(MIGRATIONS_DIR, filename);
    const sql = fs.readFileSync(fullPath, 'utf8');
    const version = filename.split('_')[0];
    const checksum = crypto.createHash('sha256').update(sql, 'utf8').digest('hex');
    return {
      version,
      name: filename,
      fullPath,
      sql,
      checksum,
    };
  });
}

async function detectExistingAppTables(client) {
  const res = await client.query(
    `SELECT tablename
     FROM pg_tables
     WHERE schemaname = 'public'
       AND tablename = ANY($1::text[])
     ORDER BY tablename`,
    [CANONICAL_APP_TABLES]
  );
  return res.rows.map((row) => row.tablename);
}

async function schemaMigrationsTableExists(client) {
  const res = await client.query(
    `SELECT to_regclass('public.schema_migrations') IS NOT NULL AS exists`
  );
  return Boolean(res.rows[0]?.exists);
}

async function ensureSchemaMigrationsTable(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS public.schema_migrations (
      version TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      execution_ms INT NOT NULL DEFAULT 0
    );
  `);
}

async function runStatus(pool, migrations) {
  const client = await pool.connect();
  try {
    const hasTracker = await schemaMigrationsTableExists(client);
    const appliedMap = new Map();
    if (hasTracker) {
      const res = await client.query(
        `SELECT version, name, checksum, applied_at, execution_ms
         FROM public.schema_migrations
         ORDER BY version ASC`
      );
      for (const row of res.rows) {
        appliedMap.set(row.version, row);
      }
    }

    const existingTables = await detectExistingAppTables(client);
    console.log(
      `[db:migrate:status] Found ${migrations.length} migration file(s); tracker=${hasTracker ? 'present' : 'not initialized'}; existing app tables=${existingTables.length}/${CANONICAL_APP_TABLES.length}`
    );

    let hasChecksumMismatch = false;
    let pendingCount = 0;
    for (const migration of migrations) {
      const record = appliedMap.get(migration.version);
      if (!record) {
        pendingCount += 1;
        console.log(`  [PENDING] ${migration.name}`);
      } else if (record.checksum !== migration.checksum) {
        hasChecksumMismatch = true;
        console.log(
          `  [DRIFT]   ${migration.name} (recorded checksum ${record.checksum.slice(0, 12)} != file ${migration.checksum.slice(0, 12)})`
        );
      } else {
        const appliedIso =
          record.applied_at instanceof Date
            ? record.applied_at.toISOString()
            : String(record.applied_at);
        console.log(`  [APPLIED] ${migration.name} (${appliedIso}, ${record.execution_ms}ms)`);
      }
    }

    if (hasChecksumMismatch) {
      throw new Error('One or more applied migrations have a checksum mismatch.');
    }
    console.log(`[db:migrate:status] Summary: ${migrations.length - pendingCount} applied, ${pendingCount} pending.`);
  } finally {
    client.release();
  }
}

async function runMigrate(pool, migrations) {
  const client = await pool.connect();
  let lockAcquired = false;
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    lockAcquired = true;

    await ensureSchemaMigrationsTable(client);

    const appliedRes = await client.query(
      `SELECT version, name, checksum
       FROM public.schema_migrations
       ORDER BY version ASC`
    );
    const appliedMap = new Map(appliedRes.rows.map((row) => [row.version, row]));

    for (const migration of migrations) {
      const existing = appliedMap.get(migration.version);
      if (existing && existing.checksum !== migration.checksum) {
        throw new Error(
          `Checksum mismatch for already-applied migration ${migration.name}: ` +
            `database has ${existing.checksum}, file has ${migration.checksum}. ` +
            `Create a new numbered migration instead of editing an applied migration.`
        );
      }
    }

    const pending = migrations.filter((m) => !appliedMap.has(m.version));
    if (pending.length === 0) {
      console.log('[db:migrate] Database is up to date (0 pending migrations).');
      return;
    }

    const existingTables = await detectExistingAppTables(client);
    const isLegacyBaseline = appliedMap.size === 0 && existingTables.length > 0;
    if (isLegacyBaseline) {
      console.log(
        `[db:migrate] Detected pre-existing legacy database (${existingTables.length}/${CANONICAL_APP_TABLES.length} app tables present, 0 recorded migrations). Safely reconciling and baselining...`
      );
    }

    for (const migration of pending) {
      const startMs = Date.now();
      await client.query('BEGIN');
      try {
        await client.query(migration.sql);
        const executionMs = Math.max(0, Date.now() - startMs);
        await client.query(
          `INSERT INTO public.schema_migrations (version, name, checksum, execution_ms)
           VALUES ($1, $2, $3, $4)`,
          [migration.version, migration.name, migration.checksum, executionMs]
        );
        await client.query('COMMIT');
        console.log(
          `[db:migrate] Applied ${migration.name} in ${executionMs}ms` +
            (isLegacyBaseline && migration.version === '001' ? ' (baselined legacy database)' : '')
        );
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw new Error(
          `Migration ${migration.name} failed and was rolled back: ${err instanceof Error ? err.message : String(err)}`,
          { cause: err }
        );
      }
    }

    console.log(`[db:migrate] Completed successfully (${pending.length} migration(s) applied).`);
  } finally {
    if (lockAcquired) {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]).catch(() => {});
    }
    client.release();
  }
}

async function main() {
  if (process.env.NEXT_PHASE === 'phase-production-build') {
    console.log('[db:migrate] Skipping migrations during Next.js production build phase.');
    return;
  }

  loadEnvFiles();

  const args = new Set(process.argv.slice(2));
  const statusOnly = args.has('--status');
  const databaseUrl = String(process.env.DATABASE_URL || '').trim();

  if (!databaseUrl) {
    throw new Error(
      'DATABASE_URL environment variable is not configured. Set DATABASE_URL to run migrations.'
    );
  }

  const migrations = discoverMigrations();
  if (migrations.length === 0) {
    console.log('[db:migrate] No SQL migration files found in migrations/.');
    return;
  }

  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: resolveSslConfig(databaseUrl),
    max: 2,
    idleTimeoutMillis: 15_000,
    connectionTimeoutMillis: 10_000,
    allowExitOnIdle: true,
  });

  try {
    if (statusOnly) {
      await runStatus(pool, migrations);
    } else {
      await runMigrate(pool, migrations);
    }
  } finally {
    await pool.end();
  }
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution) {
  main().catch((err) => {
    console.error('[db:migrate] Fatal:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
