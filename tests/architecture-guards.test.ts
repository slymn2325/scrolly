import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkTsFiles(full));
    } else if (/\.(ts|tsx|mjs|js)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function rel(filePath: string): string {
  return path.relative(root, filePath).replace(/\\/g, '/');
}

test('hasDatabaseUrl() is confined strictly to lib/repositories/factory.ts', () => {
  const files = [...walkTsFiles(path.join(root, 'lib')), ...walkTsFiles(path.join(root, 'app'))];
  const offenders: string[] = [];
  for (const file of files) {
    const r = rel(file);
    if (r === 'lib/repositories/factory.ts') continue;
    const content = fs.readFileSync(file, 'utf8');
    if (/\bhasDatabaseUrl\b/.test(content)) {
      offenders.push(r);
    }
  }
  assert.deepEqual(offenders, [], `Scattered hasDatabaseUrl() found in: ${offenders.join(', ')}`);
});

test('all __scrollyMemory* globals live exclusively inside lib/repositories/memory/', () => {
  const files = [...walkTsFiles(path.join(root, 'lib')), ...walkTsFiles(path.join(root, 'app'))];
  const offenders: string[] = [];
  for (const file of files) {
    const r = rel(file);
    if (r.startsWith('lib/repositories/memory/')) continue;
    const content = fs.readFileSync(file, 'utf8');
    if (/__scrollyMemory\w*/.test(content)) {
      offenders.push(r);
    }
  }
  assert.deepEqual(
    offenders,
    [],
    `__scrollyMemory* globals found outside lib/repositories/memory/: ${offenders.join(', ')}`
  );
});

test('zero globalThis.__scrolly* stores or caches remain inside app/api/', () => {
  const apiFiles = walkTsFiles(path.join(root, 'app', 'api'));
  const offenders: string[] = [];
  for (const file of apiFiles) {
    const content = fs.readFileSync(file, 'utf8');
    if (/__scrolly\w*/.test(content)) {
      offenders.push(rel(file));
    }
  }
  assert.deepEqual(offenders, [], `Inline __scrolly* globals found in app/api/: ${offenders.join(', ')}`);
});

test('bidirectional users/profiles sync helpers have been completely removed', () => {
  const files = [...walkTsFiles(path.join(root, 'lib')), ...walkTsFiles(path.join(root, 'app'))];
  const forbidden = /\b(saveMergedUserToDb|syncAuthenticatedUserFromProfile|syncAuthenticatedUserFromEvents)\b/;
  const offenders: string[] = [];
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    if (forbidden.test(content)) {
      offenders.push(rel(file));
    }
  }
  assert.deepEqual(offenders, [], `Legacy bidirectional sync helper found in: ${offenders.join(', ')}`);
});

test('monolithic lib/db.ts, lib/auth.ts, and lib/dbActions.ts are slim facades (< 250 lines)', () => {
  for (const relPath of ['lib/db.ts', 'lib/auth.ts', 'lib/dbActions.ts']) {
    const lines = fs.readFileSync(path.join(root, relPath), 'utf8').split('\n').length;
    assert.ok(lines < 250, `Expected ${relPath} to be < 250 lines, got ${lines}`);
  }
});

test('migration 007 creates user_progress & user_devices, backfills safely, then drops duplicated users columns', () => {
  const sqlPath = path.join(root, 'migrations', '007_unify_user_progress.sql');
  assert.ok(fs.existsSync(sqlPath), 'migrations/007_unify_user_progress.sql must exist');
  const sql = fs.readFileSync(sqlPath, 'utf8');

  const createProgressIdx = sql.indexOf('CREATE TABLE IF NOT EXISTS user_progress');
  const createDevicesIdx = sql.indexOf('CREATE TABLE IF NOT EXISTS user_devices');
  const backfillIdx = sql.indexOf('INSERT INTO user_progress');
  const dropIdx = sql.indexOf('DROP COLUMN IF EXISTS');

  assert.ok(createProgressIdx >= 0, 'migration must create user_progress');
  assert.ok(createDevicesIdx >= 0, 'migration must create user_devices');
  assert.ok(backfillIdx > createProgressIdx, 'migration must backfill user_progress after creating it');
  assert.ok(dropIdx > backfillIdx, 'migration must backfill BEFORE dropping duplicated columns from users');
});
