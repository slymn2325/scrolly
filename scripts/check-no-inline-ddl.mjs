#!/usr/bin/env node
/**
 * CI guardrail: fails if any inline DDL (`CREATE TABLE`, `ALTER TABLE`,
 * `CREATE [UNIQUE] INDEX`, `CREATE [OR REPLACE] VIEW`) appears in application
 * or script source files outside `migrations/`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const IGNORED_DIRS = new Set([
  '.git',
  '.next',
  'node_modules',
  'migrations',
  'public',
  'data',
  'tests',
]);

/** Only the migration runner itself may bootstrap `public.schema_migrations`. */
const ALLOWED_FILES = new Set([
  path.normalize('scripts/db-migrate.mjs'),
  path.normalize('scripts/check-no-inline-ddl.mjs'),
]);

const CODE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);

const INLINE_DDL_PATTERNS = [
  /\bCREATE\s+TABLE\b/i,
  /\bALTER\s+TABLE\b/i,
  /\bCREATE\s+(?:UNIQUE\s+)?INDEX\b/i,
  /\bCREATE\s+(?:OR\s+REPLACE\s+)?VIEW\b/i,
];

function walkFiles(dir, results = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      walkFiles(path.join(dir, entry.name), results);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!CODE_EXTENSIONS.has(ext)) continue;
      const rel = path.normalize(path.relative(ROOT_DIR, path.join(dir, entry.name)));
      if (ALLOWED_FILES.has(rel)) continue;
      results.push({ rel, fullPath: path.join(dir, entry.name) });
    }
  }
  return results;
}

function main() {
  const files = walkFiles(ROOT_DIR);
  const violations = [];

  for (const { rel, fullPath } of files) {
    const content = fs.readFileSync(fullPath, 'utf8');
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (INLINE_DDL_PATTERNS.some((pattern) => pattern.test(line))) {
        violations.push(`${rel}:${i + 1}: ${line.trim()}`);
      }
    }
  }

  if (violations.length > 0) {
    console.error('[db:check-ddl] Inline DDL found outside migrations/:');
    for (const v of violations) {
      console.error(`  ${v}`);
    }
    process.exit(1);
  }

  console.log(`[db:check-ddl] OK: Scanned ${files.length} source files; 0 inline DDL statements found outside migrations/.`);
}

main();
