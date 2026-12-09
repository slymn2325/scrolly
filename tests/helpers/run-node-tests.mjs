import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const testsDir = path.join(rootDir, 'tests');

function findNodeTestFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findNodeTestFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.test.ts')) {
      const content = fs.readFileSync(fullPath, 'utf8');
      if (/from\s+['"]node:test['"]/.test(content)) {
        results.push(path.relative(rootDir, fullPath).replace(/\\/g, '/'));
      }
    }
  }
  return results.sort();
}

const files = findNodeTestFiles(testsDir);
if (files.length === 0) {
  console.log('No node:test files found.');
  process.exit(0);
}

const result = spawnSync(
  process.execPath,
  ['--experimental-strip-types', '--import', './tests/helpers/register-loader.mjs', '--test', ...files],
  {
    cwd: rootDir,
    stdio: 'inherit',
  },
);

process.exit(result.status ?? 1);
