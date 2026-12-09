#!/usr/bin/env node
/**
 * Unified offline asset, script, and locale validation for local dev and CI.
 *
 * Usage:
 *   npm run validate:assets
 *   node scripts/validate-assets.mjs
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const SCRIPT_EXTENSIONS = new Set(['.mjs', '.cjs', '.js']);
const GENERATED_DATA_FILES = [
  'data/factsGenerated.json',
  'data/vocabularyGenerated.json',
];
const DRY_RUN_SCRIPTS = [
  'scripts/generateFacts.mjs',
  'scripts/sync-i18n.mjs',
];

function toRepoPath(absPath) {
  return path.relative(ROOT_DIR, absPath).split(path.sep).join('/');
}

function discoverFiles(dirPath, { recursive = false, predicate }) {
  const results = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      if (recursive) {
        results.push(...discoverFiles(fullPath, { recursive, predicate }));
      }
      continue;
    }
    if (entry.isFile() && predicate(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

function validateScripts(failures) {
  const scriptsDir = path.join(ROOT_DIR, 'scripts');
  const scriptFiles = discoverFiles(scriptsDir, {
    recursive: true,
    predicate: (name) => SCRIPT_EXTENSIONS.has(path.extname(name)),
  });

  if (scriptFiles.length === 0) {
    failures.push('scripts/: no .mjs, .cjs, or .js files found');
    return 0;
  }

  for (const filePath of scriptFiles) {
    const relPath = toRepoPath(filePath);
    const result = spawnSync(process.execPath, ['--check', filePath], {
      cwd: ROOT_DIR,
      encoding: 'utf8',
      shell: false,
    });

    if (result.error || result.status !== 0) {
      const detail =
        result.error?.message ||
        result.stderr?.trim() ||
        result.stdout?.trim() ||
        `exited with code ${result.status}`;
      failures.push(`${relPath}: syntax check failed — ${detail}`);
    }
  }

  console.log(`[validate:assets] Syntax-checked ${scriptFiles.length} script files in scripts/`);
  return scriptFiles.length;
}

function validateFactShards(failures) {
  const factsDir = path.join(ROOT_DIR, 'public', 'data', 'facts');
  const factFiles = discoverFiles(factsDir, {
    recursive: false,
    predicate: (name) => name.endsWith('.json'),
  });

  if (factFiles.length === 0) {
    failures.push('public/data/facts/: no .json files found');
    return 0;
  }

  for (const filePath of factFiles) {
    const relPath = toRepoPath(filePath);
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (!Array.isArray(parsed) || parsed.length === 0) {
        failures.push(`${relPath}: expected a non-empty JSON array`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      failures.push(`${relPath}: invalid JSON — ${message}`);
    }
  }

  console.log(`[validate:assets] Validated ${factFiles.length} fact JSON shards in public/data/facts/`);
  return factFiles.length;
}

function validateGeneratedDataFiles(failures) {
  for (const relPath of GENERATED_DATA_FILES) {
    const filePath = path.join(ROOT_DIR, relPath);
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (!Array.isArray(parsed)) {
        failures.push(`${relPath}: expected a valid JSON array`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      failures.push(`${relPath}: invalid JSON — ${message}`);
    }
  }

  console.log(
    `[validate:assets] Validated ${GENERATED_DATA_FILES.length} generated JSON arrays (${GENERATED_DATA_FILES.join(', ')})`
  );
  return GENERATED_DATA_FILES.length;
}

function validateLocaleFiles(failures) {
  const localesDir = path.join(ROOT_DIR, 'i18n', 'locales');
  const localeFiles = discoverFiles(localesDir, {
    recursive: false,
    predicate: (name) => name.endsWith('.json'),
  });

  if (localeFiles.length === 0) {
    failures.push('i18n/locales/: no .json files found');
    return 0;
  }

  for (const filePath of localeFiles) {
    const relPath = toRepoPath(filePath);
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (
        parsed === null ||
        typeof parsed !== 'object' ||
        Array.isArray(parsed) ||
        Object.keys(parsed).length === 0
      ) {
        failures.push(`${relPath}: expected a non-empty JSON object`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      failures.push(`${relPath}: invalid JSON — ${message}`);
    }
  }

  console.log(`[validate:assets] Validated ${localeFiles.length} locale JSON files in i18n/locales/`);
  return localeFiles.length;
}

function runDryRunChecks(failures) {
  for (const relPath of DRY_RUN_SCRIPTS) {
    const filePath = path.join(ROOT_DIR, relPath);
    console.log(`[validate:assets] Running node ${relPath} --dry-run`);
    const result = spawnSync(process.execPath, [filePath, '--dry-run'], {
      cwd: ROOT_DIR,
      stdio: 'inherit',
      shell: false,
    });

    if (result.error || result.status !== 0) {
      const detail =
        result.error?.message ||
        (result.signal ? `terminated by signal ${result.signal}` : `exited with code ${result.status}`);
      failures.push(`${relPath} --dry-run: failed — ${detail}`);
    }
  }
}

function main() {
  const failures = [];

  validateScripts(failures);
  validateFactShards(failures);
  validateGeneratedDataFiles(failures);
  validateLocaleFiles(failures);
  runDryRunChecks(failures);

  if (failures.length > 0) {
    console.error(`\n[validate:assets] FAILED with ${failures.length} error(s):`);
    for (const failure of failures) {
      console.error(`  - ${failure}`);
    }
    process.exit(1);
  }

  console.log('[validate:assets] All asset, script, and locale validations passed.');
}

main();
