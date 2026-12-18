import fs from 'node:fs/promises';
import path from 'node:path';
import type { Pool, PoolClient } from 'pg';
import {
  getPool,
  hasDatabaseUrl,
  seedInitialFactsIfEmpty,
  seedInitialVocabularyIfMissing,
} from '@/lib/db';

/** Stable Postgres advisory-lock key shared across deploys/dynos for migrations. */
export const SCHEMA_MIGRATION_LOCK_KEY = 87201401;
export const DEFAULT_MIGRATION_LOCK_TIMEOUT_MS = 15_000;
export const DEFAULT_MIGRATION_STATEMENT_TIMEOUT_MS = 120_000;

export interface RunMigrationsOptions {
  pool?: Pool;
  migrationsDir?: string;
  skipSeed?: boolean;
  lockTimeoutMs?: number;
  statementTimeoutMs?: number;
}

export interface RunMigrationsResult {
  applied: string[];
  skipped: string[];
  seeded: boolean;
}

function parseBoundedMs(
  raw: string | undefined,
  fallback: number,
  minMs: number,
  maxMs: number
): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < minMs) {
    return fallback;
  }
  return Math.min(maxMs, Math.floor(parsed));
}

export function resolveMigrationLockTimeoutMs(
  env: Record<string, string | undefined> = process.env
): number {
  return parseBoundedMs(
    env.PG_MIGRATION_LOCK_TIMEOUT_MS,
    DEFAULT_MIGRATION_LOCK_TIMEOUT_MS,
    500,
    300_000
  );
}

export function resolveMigrationStatementTimeoutMs(
  env: Record<string, string | undefined> = process.env
): number {
  return parseBoundedMs(
    env.PG_MIGRATION_STATEMENT_TIMEOUT_MS,
    DEFAULT_MIGRATION_STATEMENT_TIMEOUT_MS,
    1_000,
    600_000
  );
}

export async function listMigrationFiles(
  migrationsDir: string = path.join(process.cwd(), 'migrations')
): Promise<string[]> {
  const entries = await fs.readdir(/* turbopackIgnore: true */ migrationsDir, {
    withFileTypes: true,
  });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));
}

async function indexExists(client: PoolClient, indexName: string): Promise<boolean> {
  const res = await client.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = $1
     ) AS exists`,
    [indexName]
  );
  return Boolean(res.rows[0]?.exists);
}

async function ensureFactEventsXpOnceIndex(client: PoolClient): Promise<void> {
  if (await indexExists(client, 'idx_fact_events_xp_once')) return;

  await client.query(`
    DELETE FROM fact_events a
    USING fact_events b
    WHERE a.ctid > b.ctid
      AND a.device_id = b.device_id
      AND a.fact_slug = b.fact_slug
      AND a.event_type = b.event_type;
  `);

  await client.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_fact_events_xp_once
      ON fact_events (device_id, fact_slug, event_type)
      WHERE event_type IN ('quick_guess', 'detail_open', 'share', 'card_dwell', 'duel')
        AND device_id IS NOT NULL
        AND TRIM(device_id) <> ''
        AND fact_slug IS NOT NULL
        AND TRIM(fact_slug) <> '';
  `);
}

async function ensureQuizSubmissionsDailyOnceIndex(client: PoolClient): Promise<void> {
  if (await indexExists(client, 'idx_quiz_submissions_daily_once')) return;

  await client.query(`
    DELETE FROM quiz_submissions a
    USING quiz_submissions b
    WHERE a.ctid > b.ctid
      AND a.device_id = b.device_id
      AND a.mode = b.mode
      AND a.quiz_date = b.quiz_date
      AND a.mode = 'daily';
  `);

  await client.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_quiz_submissions_daily_once
      ON quiz_submissions (device_id, mode, quiz_date)
      WHERE mode = 'daily' AND quiz_date IS NOT NULL AND TRIM(quiz_date) <> '';
  `);
}

/**
 * Applies tracked SQL migrations from `migrations/*.sql` under a bounded
 * advisory lock, ensures deduplicated unique indexes, and runs idempotent seeds.
 */
export async function runDatabaseMigrations(
  options?: RunMigrationsOptions
): Promise<RunMigrationsResult> {
  if (!options?.pool && !hasDatabaseUrl()) {
    return { applied: [], skipped: [], seeded: false };
  }

  const pool = options?.pool ?? getPool();
  const migrationsDir = options?.migrationsDir ?? path.join(process.cwd(), 'migrations');
  const lockTimeoutMs = options?.lockTimeoutMs ?? resolveMigrationLockTimeoutMs();
  const statementTimeoutMs =
    options?.statementTimeoutMs ?? resolveMigrationStatementTimeoutMs();

  const files = await listMigrationFiles(migrationsDir);
  const applied: string[] = [];
  const skipped: string[] = [];

  const lockClient = await pool.connect();
  let lockAcquired = false;
  try {
    await lockClient.query(`SET lock_timeout = '${Math.floor(lockTimeoutMs)}ms'`);
    await lockClient.query(`SET statement_timeout = '${Math.floor(statementTimeoutMs)}ms'`);
    await lockClient.query('SELECT pg_advisory_lock($1)', [SCHEMA_MIGRATION_LOCK_KEY]);
    lockAcquired = true;

    await lockClient.query(`
      CREATE TABLE IF NOT EXISTS public.schema_migrations (
        version TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const existingRes = await lockClient.query<{ version: string }>(
      'SELECT version FROM public.schema_migrations'
    );
    const appliedSet = new Set(existingRes.rows.map((row) => row.version));

    for (const fileName of files) {
      if (appliedSet.has(fileName)) {
        skipped.push(fileName);
        continue;
      }

      const sqlPath = path.join(/* turbopackIgnore: true */ migrationsDir, fileName);
      const sql = await fs.readFile(/* turbopackIgnore: true */ sqlPath, 'utf8');
      await lockClient.query('BEGIN');
      try {
        await lockClient.query(sql);
        await lockClient.query(
          `INSERT INTO public.schema_migrations (version)
           VALUES ($1)
           ON CONFLICT (version) DO NOTHING`,
          [fileName]
        );
        await lockClient.query('COMMIT');
        applied.push(fileName);
      } catch (err) {
        await lockClient.query('ROLLBACK').catch(() => {});
        throw new Error(
          `Migration ${fileName} failed: ${err instanceof Error ? err.message : String(err)}`,
          { cause: err }
        );
      }
    }

    await ensureFactEventsXpOnceIndex(lockClient);
    await ensureQuizSubmissionsDailyOnceIndex(lockClient);

    let seeded = false;
    if (!options?.skipSeed) {
      await seedInitialFactsIfEmpty(pool);
      await seedInitialVocabularyIfMissing(pool);
      seeded = true;
    }

    return { applied, skipped, seeded };
  } finally {
    if (lockAcquired) {
      await lockClient
        .query('SELECT pg_advisory_unlock($1)', [SCHEMA_MIGRATION_LOCK_KEY])
        .catch(() => {});
    }
    await lockClient.query('RESET lock_timeout').catch(() => {});
    await lockClient.query('RESET statement_timeout').catch(() => {});
    lockClient.release();
  }
}
