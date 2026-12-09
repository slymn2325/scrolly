import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { FactCard } from '../types/fact.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const loaderSource = `
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = ${JSON.stringify(root)};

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
  if (specifier === 'react') {
    return { url: 'virtual:react-cache-shim', shortCircuit: true };
  }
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
  if (url === 'virtual:react-cache-shim') {
    return {
      format: 'module',
      shortCircuit: true,
      source: 'export function cache(fn) { return fn; }\\nexport default { cache };\\n',
    };
  }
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

register(`data:text/javascript;base64,${Buffer.from(loaderSource).toString('base64')}`, pathToFileURL(root));

interface DbModule {
  loadSeedFactsFromDisk: () => FactCard[];
  invalidateSeedFactsCache: () => void;
  fetchFactsWithSourceServer: () => Promise<{ source: 'postgres' | 'local'; entries: Array<{ fact: FactCard; updatedAt: Date }> }>;
}

async function importDb(): Promise<DbModule> {
  return (await import(pathToFileURL(path.join(root, 'lib', 'db.ts')).href)) as DbModule;
}

function withEnv(key: string, value: string | undefined, fn: () => void | Promise<void>) {
  const prev = process.env[key];
  if (value === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = value;
  }
  const restore = () => {
    if (prev === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = prev;
    }
  };
  try {
    const result = fn();
    if (result && typeof (result as Promise<void>).finally === 'function') {
      return (result as Promise<void>).finally(restore);
    }
    restore();
  } catch (err) {
    restore();
    throw err;
  }
}

test('production mode caches seed facts with zero fs reads on warm calls and preserves output parity', async (t) => {
  const db = await importDb();
  process.chdir(root);

  await withEnv('NODE_ENV', 'production', () => {
    db.invalidateSeedFactsCache();

    const readSpy = t.mock.method(fs, 'readFileSync');
    const existsSpy = t.mock.method(fs, 'existsSync');
    const statSpy = t.mock.method(fs, 'statSync');

    const first = db.loadSeedFactsFromDisk();
    assert.ok(first.length > 0, 'expected non-empty seed facts on cold load');
    const coldReads = readSpy.mock.callCount();
    assert.ok(coldReads >= 17, `expected at least 17 shard reads on cold load, got ${coldReads}`);

    readSpy.mock.resetCalls();
    existsSpy.mock.resetCalls();
    statSpy.mock.resetCalls();

    const second = db.loadSeedFactsFromDisk();
    assert.equal(readSpy.mock.callCount(), 0, 'warm production call must not invoke fs.readFileSync');
    assert.equal(existsSpy.mock.callCount(), 0, 'warm production call must not invoke fs.existsSync');
    assert.equal(statSpy.mock.callCount(), 0, 'warm production call must not invoke fs.statSync');

    assert.notEqual(first, second, 'warm call must return a fresh array copy');
    assert.deepEqual(second, first, 'warm call must return deeply equal FactCard[] with identical ordering');
  });
});

test('mutating the returned array does not corrupt cached seed facts', async () => {
  const db = await importDb();
  process.chdir(root);

  await withEnv('NODE_ENV', 'production', () => {
    db.invalidateSeedFactsCache();

    const baseline = db.loadSeedFactsFromDisk();
    const expectedIds = baseline.map((fact) => fact.id);

    const mutated = db.loadSeedFactsFromDisk();
    mutated.reverse();
    mutated.pop();
    mutated.length = 0;

    const afterMutation = db.loadSeedFactsFromDisk();
    assert.equal(afterMutation.length, expectedIds.length, 'cached array length must remain intact');
    assert.deepEqual(
      afterMutation.map((fact) => fact.id),
      expectedIds,
      'cached array ordering must remain intact after caller mutation'
    );
  });
});

test('invalidateSeedFactsCache forces the next loadSeedFactsFromDisk call to re-read disk files', async (t) => {
  const db = await importDb();
  process.chdir(root);

  await withEnv('NODE_ENV', 'production', () => {
    db.invalidateSeedFactsCache();

    const first = db.loadSeedFactsFromDisk();
    const readSpy = t.mock.method(fs, 'readFileSync');

    // Warm call: 0 reads
    db.loadSeedFactsFromDisk();
    assert.equal(readSpy.mock.callCount(), 0);

    // After invalidation: must re-read disk files and return identical output
    db.invalidateSeedFactsCache();
    const reloaded = db.loadSeedFactsFromDisk();
    assert.ok(readSpy.mock.callCount() >= 17, 'expected disk reads after cache invalidation');
    assert.deepEqual(reloaded, first, 'reloaded seed facts must match previous output');
  });
});

test('non-production mode avoids fs.readFileSync on warm calls when shard mtimes are unchanged', async (t) => {
  const db = await importDb();
  process.chdir(root);

  await withEnv('NODE_ENV', 'development', () => {
    db.invalidateSeedFactsCache();

    const readSpy = t.mock.method(fs, 'readFileSync');
    const first = db.loadSeedFactsFromDisk();
    assert.ok(readSpy.mock.callCount() >= 17, 'expected disk reads on initial development load');

    readSpy.mock.resetCalls();
    const second = db.loadSeedFactsFromDisk();
    assert.equal(readSpy.mock.callCount(), 0, 'warm development call with unchanged mtimes must not call fs.readFileSync');
    assert.deepEqual(second, first);
  });
});

test('fetchFactsWithSourceServer reuses cached static entries without disk reads when DATABASE_URL is unset', async (t) => {
  const db = await importDb();
  process.chdir(root);

  await withEnv('NODE_ENV', 'production', async () => {
    await withEnv('DATABASE_URL', undefined, async () => {
      db.invalidateSeedFactsCache();

      const first = await db.fetchFactsWithSourceServer();
      assert.equal(first.source, 'local');
      assert.ok(first.entries.length > 0);

      const readSpy = t.mock.method(fs, 'readFileSync');
      const second = await db.fetchFactsWithSourceServer();
      assert.equal(readSpy.mock.callCount(), 0, 'warm fetchFactsWithSourceServer must not read disk');
      assert.equal(second.source, 'local');
      assert.deepEqual(second.entries, first.entries);
    });
  });
});
