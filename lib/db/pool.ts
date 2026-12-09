import { Pool } from 'pg';

declare global {
  var __scrollyPgPool: Pool | undefined;
}

export function resolveSslConfig(connectionString: string) {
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

/**
 * Returns the singleton PostgreSQL Pool (max 6 connections in runtime, 2 during build).
 * Must only be invoked by the PostgreSQL repository adapters or schema initializer.
 */
export function getPool(): Pool {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error('DATABASE_URL environment variable is not configured.');
  }

  if (!globalThis.__scrollyPgPool) {
    const isBuildPhase = process.env.NEXT_PHASE === 'phase-production-build';
    const pool = new Pool({
      connectionString,
      ssl: resolveSslConfig(connectionString),
      max: isBuildPhase ? 2 : 6,
      idleTimeoutMillis: 15_000,
      connectionTimeoutMillis: 10_000,
      allowExitOnIdle: true,
    });
    pool.on('error', (err) => {
      console.error('[lib/db/pool] Unexpected pg pool error:', err);
    });
    globalThis.__scrollyPgPool = pool;
  }

  return globalThis.__scrollyPgPool;
}
