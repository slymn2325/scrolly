import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function fail(message) {
  console.error(`[validate-ci] ERROR: ${message}`);
  process.exit(1);
}

function extractFactShardFiles() {
  const candidates = [
    path.join(root, 'lib', 'dbMigrations.ts'),
    path.join(root, 'lib', 'db.ts'),
  ];
  let match = null;
  let matchedFile = '';
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    const source = fs.readFileSync(candidate, 'utf8');
    const found = /(?:export\s+)?const\s+FACT_SHARD_FILES\s*=\s*\[([\s\S]*?)\]/.exec(source);
    if (found) {
      match = found;
      matchedFile = path.relative(root, candidate);
      break;
    }
  }
  if (!match) {
    fail('Could not locate FACT_SHARD_FILES array in lib/dbMigrations.ts or lib/db.ts');
  }

  const files = [];
  const itemPattern = /['"]([^'"]+\.json)['"]/g;
  for (const m of match[1].matchAll(itemPattern)) {
    files.push(m[1]);
  }

  if (files.length === 0) {
    fail(`FACT_SHARD_FILES in ${matchedFile} resolved to 0 shard entries`);
  }

  return files;
}

function validateFactRecords(relativePath, { allowEmpty = false } = {}) {
  const fullPath = path.join(root, relativePath);
  if (!fs.existsSync(fullPath)) {
    fail(`Missing required fact shard file: ${relativePath}`);
  }

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    fail(`Invalid JSON in ${relativePath}: ${detail}`);
  }

  if (!Array.isArray(parsed)) {
    fail(`${relativePath} must contain a JSON array`);
  }

  if (!allowEmpty && parsed.length === 0) {
    fail(`${relativePath} must be a non-empty array`);
  }

  for (let i = 0; i < parsed.length; i += 1) {
    const record = parsed[i];
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      fail(`${relativePath}[${i}] must be an object`);
    }
    if (typeof record.id !== 'string' || record.id.trim().length === 0) {
      fail(`${relativePath}[${i}] is missing a non-empty string "id" field`);
    }
    if (!record.tr || typeof record.tr !== 'object' || Array.isArray(record.tr)) {
      fail(`${relativePath}[${i}] (id=${record.id}) is missing a valid "tr" object`);
    }
    if (!record.en || typeof record.en !== 'object' || Array.isArray(record.en)) {
      fail(`${relativePath}[${i}] (id=${record.id}) is missing a valid "en" object`);
    }
  }

  return parsed.length;
}

function validateGeneratedJsonArray(relativePath) {
  const fullPath = path.join(root, relativePath);
  if (!fs.existsSync(fullPath)) {
    fail(`Missing required generated data file: ${relativePath}`);
  }

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    fail(`Invalid JSON in ${relativePath}: ${detail}`);
  }

  if (!Array.isArray(parsed)) {
    fail(`${relativePath} must contain a JSON array`);
  }

  return parsed.length;
}

function syntaxCheckScripts() {
  const scriptsDir = path.join(root, 'scripts');
  const scriptFiles = fs
    .readdirSync(scriptsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(?:mjs|cjs|js)$/i.test(entry.name))
    .map((entry) => entry.name)
    .sort();

  if (scriptFiles.length === 0) {
    fail('No script files found in scripts/');
  }

  for (const name of scriptFiles) {
    const relPath = path.join('scripts', name);
    try {
      execFileSync(process.execPath, ['--check', path.join(scriptsDir, name)], {
        cwd: root,
        stdio: 'pipe',
      });
    } catch (err) {
      const stderr = err?.stderr ? String(err.stderr).trim() : String(err);
      fail(`Syntax check failed for ${relPath}:\n${stderr}`);
    }
  }

  return scriptFiles.length;
}

function runGenerateFactsDryRun() {
  try {
    execFileSync(process.execPath, [path.join(root, 'scripts', 'generateFacts.mjs'), '--dry-run'], {
      cwd: root,
      stdio: 'pipe',
    });
  } catch (err) {
    const stderr = err?.stderr ? String(err.stderr).trim() : String(err);
    fail(`scripts/generateFacts.mjs --dry-run failed:\n${stderr}`);
  }
}

const scriptCount = syntaxCheckScripts();
console.log(`[validate-ci] Syntax-checked ${scriptCount} script files in scripts/`);

runGenerateFactsDryRun();
console.log('[validate-ci] scripts/generateFacts.mjs --dry-run passed');

const shardFiles = extractFactShardFiles();
let totalShardRecords = 0;
for (const shardFile of shardFiles) {
  totalShardRecords += validateFactRecords(path.join('public', 'data', 'facts', shardFile));
}
console.log(
  `[validate-ci] Validated all ${shardFiles.length} runtime fact shards (${totalShardRecords} records)`
);

const legacyBundlePath = path.join('public', 'data', 'facts', 'facts.json');
if (fs.existsSync(path.join(root, legacyBundlePath))) {
  const bundleCount = validateFactRecords(legacyBundlePath);
  console.log(`[validate-ci] Validated ${legacyBundlePath} (${bundleCount} records)`);
}

for (const generatedFile of ['data/factsGenerated.json', 'data/vocabularyGenerated.json']) {
  const count = validateGeneratedJsonArray(generatedFile);
  console.log(`[validate-ci] Validated ${generatedFile} (${count} entries)`);
}
