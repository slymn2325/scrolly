/**
 * Standalone release-phase database migration CLI (`npm run db:migrate`).
 * Applies tracked SQL migrations under a bounded advisory lock, runs idempotent
 * index deduplication and initial content seeding, then closes the pool cleanly.
 */
import { pathToFileURL } from 'node:url';
import { registerTsAliasLoader } from './ts-alias-loader.mjs';

registerTsAliasLoader();

export async function runCli(argv = process.argv.slice(2)) {
  const skipSeed = argv.includes('--skip-seed');
  const { closePool, hasDatabaseUrl } = await import('@/lib/db');
  const { runDatabaseMigrations } = await import('@/lib/dbMigrations');

  if (!hasDatabaseUrl()) {
    console.log('[db:migrate] DATABASE_URL is not configured; skipping migrations.');
    return { applied: [], skipped: [], seeded: false };
  }

  try {
    const result = await runDatabaseMigrations({ skipSeed });
    console.log(
      `[db:migrate] Complete: applied=${result.applied.length} (${result.applied.join(', ') || 'none'}), skipped=${result.skipped.length}, seeded=${result.seeded}`
    );
    return result;
  } finally {
    await closePool();
  }
}

const isDirectExecution =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  runCli()
    .then(() => {
      process.exit(0);
    })
    .catch((err) => {
      console.error(
        '[db:migrate] Fatal error:',
        err instanceof Error ? err.stack || err.message : err
      );
      process.exit(1);
    });
}
