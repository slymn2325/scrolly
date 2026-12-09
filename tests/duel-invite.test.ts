import assert from 'node:assert/strict';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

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

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`);

const { loadDuelInvite } = await import('@/lib/duelInvite');
const { createScrollaRoomServer, getMemoryDuelMap } = await import('@/lib/duelServer');

test.describe('loadDuelInvite (in-memory store)', () => {
  const prevDatabaseUrl = process.env.DATABASE_URL;

  test.beforeEach(() => {
    delete process.env.DATABASE_URL;
    getMemoryDuelMap().clear();
  });

  test.after(() => {
    getMemoryDuelMap().clear();
    if (prevDatabaseUrl !== undefined) {
      process.env.DATABASE_URL = prevDatabaseUrl;
    } else {
      delete process.env.DATABASE_URL;
    }
  });

  test('loads a valid duel room and normalizes lowercase/padded codes', async () => {
    const { room } = await createScrollaRoomServer({
      hostId: 'host-duel-1',
      hostName: 'Ada Lovelace',
      mode: 'duel',
      category: 'science',
      questionCount: 5,
      cardIds: ['c1', 'c2', 'c3', 'c4', 'c5'],
    });

    const invite = await loadDuelInvite(`  ${room.code.toLowerCase()}  `);
    assert.deepEqual(invite, {
      code: room.code,
      hostName: 'Ada Lovelace',
      questionCount: 5,
    });
  });

  test('loads a valid arena room created through duelServer', async () => {
    const { room } = await createScrollaRoomServer({
      hostId: 'host-arena-1',
      hostName: 'Arena Captain',
      mode: 'arena',
      maxPlayers: 6,
      roundSeconds: 20,
      category: 'space',
      questionCount: 8,
      cardIds: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'],
    });

    assert.equal(room.mode, 'arena');
    assert.equal(room.maxPlayers, 6);
    assert.equal(room.roundSeconds, 20);

    const invite = await loadDuelInvite(room.code);
    assert.deepEqual(invite, {
      code: room.code,
      hostName: 'Arena Captain',
      questionCount: 8,
    });
  });

  test('returns empty fallback snapshot for a missing room with a valid code', async () => {
    const invite = await loadDuelInvite('ab23cd');
    assert.deepEqual(invite, {
      code: 'AB23CD',
      hostName: '',
      questionCount: 0,
    });
  });

  test('returns null for invalid room codes', async () => {
    assert.equal(await loadDuelInvite(''), null);
    assert.equal(await loadDuelInvite('AB12'), null);
    assert.equal(await loadDuelInvite('TOO-LONG-CODE'), null);
    assert.equal(await loadDuelInvite('AB!@#$'), null);
  });
});
