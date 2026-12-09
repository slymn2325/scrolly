import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';

const { Pool } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function registerTsAliasLoader() {
  const loaderSource = `
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = ${JSON.stringify(ROOT_DIR)};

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
    pathToFileURL(__filename).href
  );
}

function loadEnvFiles() {
  for (const filename of ['.env.local', '.env']) {
    const envPath = path.join(ROOT_DIR, filename);
    if (!fs.existsSync(envPath)) continue;
    try {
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
        if (!(key in process.env) || !process.env[key]) {
          process.env[key] = val;
        }
      }
    } catch {
      // Optional local env file
    }
  }
}

function resolveSslConfig(connectionString) {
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

async function main() {
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has('--dry-run');
  const skipSeed = args.has('--skip-seed');

  registerTsAliasLoader();
  loadEnvFiles();

  const {
    listMigrationFiles,
    resolveMigrationLockTimeoutMs,
    resolveMigrationStatementTimeoutMs,
    runDatabaseMigrations,
  } = await import('../lib/dbMigrations.ts');

  const migrationsDir = path.join(ROOT_DIR, 'migrations');
  const files = listMigrationFiles(migrationsDir);

  if (dryRun) {
    console.log(
      `[db:migrate] Dry run: found ${files.length} migration(s): ${files.join(', ') || '(none)'}`
    );
    return;
  }

  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    console.error('[db:migrate] DATABASE_URL is not configured.');
    process.exitCode = 1;
    return;
  }

  const lockTimeoutMs = resolveMigrationLockTimeoutMs();
  const statementTimeoutMs = resolveMigrationStatementTimeoutMs();
  const queryTimeoutMs = statementTimeoutMs + 10_000;

  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: resolveSslConfig(databaseUrl),
    max: 2,
    idleTimeoutMillis: 15_000,
    connectionTimeoutMillis: 10_000,
    statement_timeout: statementTimeoutMs,
    query_timeout: queryTimeoutMs,
    lock_timeout: lockTimeoutMs,
    allowExitOnIdle: true,
  });

  pool.on('error', (err) => {
    console.error('[db:migrate] Unexpected pg pool error:', err);
  });

  try {
    const result = await runDatabaseMigrations(pool, {
      migrationsDir,
      lockTimeoutMs,
      statementTimeoutMs,
      skipSeed,
    });
    console.log(
      `[db:migrate] Complete. Applied: ${result.appliedVersions.length} (${result.appliedVersions.join(', ') || 'none'}), skipped: ${result.skippedVersions.length}, factsSeeded: ${result.factsSeeded}, vocabularySeeded: ${result.vocabularySeeded}`
    );
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[db:migrate] Failed:', err);
  process.exitCode = 1;
});
