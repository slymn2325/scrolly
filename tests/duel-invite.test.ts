import assert from 'node:assert/strict';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const loaderSource = `
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
    const target = tryResolveTsFile(path.join(root, specifier.slice(2)));
    if (target) {
      return { url: target, shortCircuit: true };
    }
  }
  if (specifier.startsWith('./') || specifier.startsWith('../')) {
    const parentDir = context.parentURL
      ? path.dirname(new URL(context.parentURL).pathname)
      : root;
    const target = tryResolveTsFile(path.resolve(parentDir, specifier));
    if (target) {
      return { url: target, shortCircuit: true };
    }
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url.endsWith('.json')) {
    const raw = fs.readFileSync(fileURLToPath(url), 'utf8');
    return {
      format: 'module',
      source: 'export default ' + raw + ';',
      shortCircuit: true,
    };
  }
  return nextLoad(url, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`);

const { loadDuelInvite, resolveDuelInviteCopy } = await import(
  pathToFileURL(path.join(root, 'lib/duelInvite.ts')).href
);
const { createScrollaRoomServer, getMemoryDuelMap } = await import(
  pathToFileURL(path.join(root, 'lib/duelServer.ts')).href
);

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

test('loadDuelInvite returns null for invalid room codes', async () => {
  assert.equal(await loadDuelInvite(''), null);
  assert.equal(await loadDuelInvite('SHORT'), null);
  assert.equal(await loadDuelInvite('TOOLONG1'), null);
  assert.equal(await loadDuelInvite('BAD-01'), null);
});

test('loadDuelInvite returns not_found for missing or expired rooms', async () => {
  const snapshot = await loadDuelInvite('zzz999');
  assert.ok(snapshot);
  assert.equal(snapshot.code, 'ZZZ999');
  assert.equal(snapshot.status, 'not_found');
  assert.equal(snapshot.hostName, '');
  assert.equal(snapshot.questionCount, 0);
  assert.equal(snapshot.roomStatus, null);

  const enCopy = resolveDuelInviteCopy(snapshot, 'en');
  assert.equal(enCopy.kicker, 'Room expired');
  assert.equal(enCopy.ogKicker, 'ROOM EXPIRED');
  assert.match(enCopy.title, /expired|closed/i);
  assert.match(enCopy.description, /ZZZ999/);

  const trCopy = resolveDuelInviteCopy(snapshot, 'tr');
  assert.equal(trCopy.kicker, 'Oda süresi doldu');
  assert.equal(trCopy.ogKicker, 'ODA SÜRESİ DOLDU');
  assert.match(trCopy.title, /kapandı|süresi doldu/i);
  assert.match(trCopy.description, /ZZZ999/);
});

test('loadDuelInvite returns Arena metadata without exposing questions or scores', async () => {
  const created = await createScrollaRoomServer({
    hostId: 'host-arena-1',
    hostName: 'Maya',
    hostEmoji: '⚡',
    mode: 'arena',
    maxPlayers: 20,
    roundSeconds: 15,
    category: 'science',
    questionCount: 5,
    cardIds: ['fact-1', 'fact-2', 'fact-3', 'fact-4', 'fact-5'],
  });

  const snapshot = await loadDuelInvite(created.room.code);
  assert.ok(snapshot);
  assert.equal(snapshot.code, created.room.code);
  assert.equal(snapshot.status, 'active');
  assert.equal(snapshot.mode, 'arena');
  assert.equal(snapshot.hostName, 'Maya');
  assert.equal(snapshot.questionCount, 5);
  assert.equal(snapshot.maxPlayers, 20);
  assert.equal(snapshot.playerCount, 1);
  assert.equal(snapshot.roundSeconds, 15);
  assert.equal(snapshot.category, 'science');
  assert.equal(snapshot.roomStatus, 'lobby');

  // Guardrail: never expose questions, answers, or scores
  assert.equal('cardIds' in snapshot, false);
  assert.equal('players' in snapshot, false);
  assert.equal('answers' in snapshot, false);
  assert.equal('score' in snapshot, false);

  const enCopy = resolveDuelInviteCopy(snapshot, 'en');
  assert.equal(enCopy.kicker, 'Scrolla Arena · 3–20 Players');
  assert.equal(enCopy.ogKicker, 'SCROLLA ARENA · 3–20 PLAYERS');
  assert.equal(enCopy.title, 'Maya invited you to Scrolla Arena');
  assert.match(enCopy.description, /5 questions/);
  assert.match(enCopy.description, /1\/20 players/);
  assert.match(enCopy.description, /15s\/round/);
  assert.match(enCopy.ogSubtitle, /1\/20 players/);

  const trCopy = resolveDuelInviteCopy(snapshot, 'tr');
  assert.equal(trCopy.kicker, 'Scrolla Arena · 3–20 Oyuncu');
  assert.equal(trCopy.ogKicker, 'SCROLLA ARENA · 3–20 OYUNCU');
  assert.equal(trCopy.title, 'Maya seni Scrolla Arena odasına çağırdı');
  assert.match(trCopy.description, /5 soru/);
  assert.match(trCopy.description, /1\/20 oyuncu/);
  assert.match(trCopy.description, /15 sn\/tur/);
});

test('loadDuelInvite returns 1v1 metadata for standard duel rooms and normalizes padded lowercase codes', async () => {
  const created = await createScrollaRoomServer({
    hostId: 'host-duel-1',
    hostName: 'Deniz',
    hostEmoji: '🔥',
    mode: '1v1',
    category: 'all',
    questionCount: 5,
    cardIds: ['fact-1', 'fact-2', 'fact-3', 'fact-4', 'fact-5'],
  });

  const snapshot = await loadDuelInvite(`  ${created.room.code.toLowerCase()}  `);
  assert.ok(snapshot);
  assert.equal(snapshot.code, created.room.code);
  assert.equal(snapshot.status, 'active');
  assert.equal(snapshot.mode, '1v1');
  assert.equal(snapshot.maxPlayers, 2);
  assert.equal(snapshot.playerCount, 1);
  assert.equal(snapshot.category, 'all');

  const enCopy = resolveDuelInviteCopy(snapshot, 'en');
  assert.equal(enCopy.kicker, '1v1 duel');
  assert.equal(enCopy.ogKicker, '1V1 DUEL');
  assert.equal(enCopy.title, 'Deniz challenged you to a Scrolly duel');
  assert.equal(enCopy.categoryLabel, null);

  const trCopy = resolveDuelInviteCopy(snapshot, 'tr');
  assert.equal(trCopy.kicker, '1v1 düello');
  assert.equal(trCopy.ogKicker, '1V1 DÜELLO');
  assert.equal(trCopy.title, 'Deniz seni Scrolly düellosuna çağırdı');
  assert.equal(trCopy.categoryLabel, null);
});

test('resolveDuelInviteCopy treats unavailable status as a safe 1v1 fallback', () => {
  const unavailable = {
    code: 'ABC234',
    status: 'unavailable' as const,
    hostName: '',
    questionCount: 0,
    mode: '1v1' as const,
    maxPlayers: 2,
    playerCount: 0,
    roundSeconds: 20,
    category: 'all' as const,
    roomStatus: null,
  };
  const enCopy = resolveDuelInviteCopy(unavailable, 'en');
  assert.equal(enCopy.kicker, '1v1 duel');
  assert.equal(enCopy.ogKicker, '1V1 DUEL');
  assert.equal(enCopy.title, 'You are invited to a Scrolly duel');
});
