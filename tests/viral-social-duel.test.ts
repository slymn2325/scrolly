import assert from 'node:assert/strict';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ScrollaRoom } from '../lib/duelStore.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const loaderSource = `
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = ${JSON.stringify(root)};
const requireFromRoot = createRequire(pathToFileURL(path.join(root, 'package.json')).href);
const ts = requireFromRoot('typescript');
const reactUrl = pathToFileURL(requireFromRoot.resolve('react')).href;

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
  if (specifier === 'next/link') {
    return { url: 'virtual:next-link', shortCircuit: true };
  }
  if (specifier === 'next/navigation') {
    return { url: 'virtual:next-navigation', shortCircuit: true };
  }
  if (specifier.startsWith('@/')) {
    const target = path.resolve(root, specifier.slice(2));
    const resolved = tryResolveTsFile(target);
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
    const parentDir = path.dirname(fileURLToPath(context.parentURL));
    const target = path.resolve(parentDir, specifier);
    const resolved = tryResolveTsFile(target);
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url === 'virtual:next-link') {
    return {
      format: 'module',
      shortCircuit: true,
      source: \`
        import React from \${JSON.stringify(reactUrl)};
        export default function Link({ href, children, ...rest }) {
          return React.createElement('a', { href: typeof href === 'string' ? href : String(href), ...rest }, children);
        }
      \`,
    };
  }
  if (url === 'virtual:next-navigation') {
    return {
      format: 'module',
      shortCircuit: true,
      source: \`
        export function notFound() {
          const err = new Error('NEXT_NOT_FOUND');
          err.digest = 'NEXT_NOT_FOUND';
          throw err;
        }
      \`,
    };
  }
  if (url.endsWith('.json') && url.startsWith('file:')) {
    const filePath = fileURLToPath(url);
    return {
      format: 'module',
      shortCircuit: true,
      source: 'export default ' + fs.readFileSync(filePath, 'utf8') + ';',
    };
  }
  if (url.endsWith('.tsx') && url.startsWith('file:')) {
    const filePath = fileURLToPath(url);
    const raw = fs.readFileSync(filePath, 'utf8');
    const transpiled = ts.transpileModule(raw, {
      fileName: filePath,
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    });
    return {
      format: 'module',
      shortCircuit: true,
      source: transpiled.outputText,
    };
  }
  return nextLoad(url, context);
}
`;

register(`data:text/javascript;base64,${Buffer.from(loaderSource).toString('base64')}`);

function makeRoom(overrides: Partial<ScrollaRoom> = {}): ScrollaRoom {
  return {
    code: 'K8M2P9',
    mode: '1v1',
    category: 'all',
    questionCount: 5,
    cardIds: ['c1', 'c2', 'c3', 'c4', 'c5'],
    hostId: 'host-1',
    players: [
      {
        id: 'host-1',
        name: 'Ada',
        emoji: '⚡',
        ready: true,
        score: null,
        finishedAt: null,
        joinedAt: '2026-12-09T10:00:00.000Z',
      },
    ],
    kickedIds: [],
    status: 'lobby',
    startsAt: null,
    createdAt: '2026-12-09T10:00:00.000Z',
    updatedAt: '2026-12-09T10:00:00.000Z',
    ...overrides,
  };
}

test('buildDailyResultShareText includes https:// protocol while preserving grid and timer', async () => {
  const { buildDailyResultShareText } = await import('@/utils/viralShare');

  const enText = buildDailyResultShareText({
    lang: 'en',
    isoDate: '2026-12-09',
    results: [true, false, true, true, true],
    elapsedSec: 34.4,
  });
  assert.equal(
    enText,
    'Scrolly Daily #145 🟩🟥🟩🟩🟩 4/5 ⏱ 34s https://scrolly.live/en/daily/2026-12-09'
  );

  const trText = buildDailyResultShareText({
    lang: 'tr',
    isoDate: '2026-12-09',
    results: [true, true, true, false, true],
    elapsedSec: 27.6,
  });
  assert.equal(
    trText,
    'Scrolly Günlük #145 🟩🟩🟩🟥🟩 4/5 ⏱ 28 sn https://scrolly.live/gunluk/2026-12-09'
  );
});

test('loadDuelInvite classifies invalid, expired, started, full, open 1v1, open Arena, and DB errors', async () => {
  const { loadDuelInvite } = await import('@/lib/duelInvite');

  // Invalid code returns null (404)
  assert.equal(await loadDuelInvite('bad'), null);

  // Missing room returns expired
  const expired = await loadDuelInvite('ABCDEF', async () => null);
  assert.deepEqual(expired, {
    code: 'ABCDEF',
    status: 'not_found',
    hostName: '',
    questionCount: 0,
    roomState: 'expired',
    mode: '1v1',
    maxPlayers: 2,
    playerCount: 0,
    roundSeconds: 20,
    category: 'all',
    roomStatus: null,
  });

  // Started / countdown room returns started
  const started = await loadDuelInvite('K8M2P9', async () => ({
    room: makeRoom({ status: 'started' }),
    serverNow: '2026-12-09T10:01:00.000Z',
  }));
  assert.equal(started?.roomState, 'started');
  assert.equal(started?.hostName, 'Ada');

  const countdown = await loadDuelInvite('K8M2P9', async () => ({
    room: makeRoom({ status: 'countdown' }),
    serverNow: '2026-12-09T10:01:00.000Z',
  }));
  assert.equal(countdown?.roomState, 'started');

  // Full 1v1 room (2/2 players) returns full
  const full1v1 = await loadDuelInvite('K8M2P9', async () => ({
    room: makeRoom({
      players: [
        makeRoom().players[0],
        {
          id: 'p2',
          name: 'Bora',
          emoji: '🔥',
          ready: true,
          score: null,
          finishedAt: null,
          joinedAt: '2026-12-09T10:00:30.000Z',
        },
      ],
    }),
    serverNow: '2026-12-09T10:01:00.000Z',
  }));
  assert.equal(full1v1?.roomState, 'full');
  assert.equal(full1v1?.playerCount, 2);
  assert.equal(full1v1?.maxPlayers, 2);

  // Open Arena room returns Arena metadata
  const openArena = await loadDuelInvite('ARENA9', async () => ({
    room: makeRoom({
      code: 'ARENA9',
      mode: 'arena',
      maxPlayers: 25,
      roundSeconds: 15,
      questionCount: 8,
    }),
    serverNow: '2026-12-09T10:01:00.000Z',
  }));
  assert.deepEqual(openArena, {
    code: 'ARENA9',
    status: 'active',
    hostName: 'Ada',
    questionCount: 8,
    roomState: 'open',
    mode: 'arena',
    maxPlayers: 25,
    playerCount: 1,
    roundSeconds: 15,
    category: 'all',
    roomStatus: 'lobby',
  });

  // Full Arena room returns full
  const fullArena = await loadDuelInvite('ARENA9', async () => ({
    room: makeRoom({
      code: 'ARENA9',
      mode: 'arena',
      maxPlayers: 3,
      players: [
        makeRoom().players[0],
        { ...makeRoom().players[0], id: 'p2', name: 'P2' },
        { ...makeRoom().players[0], id: 'p3', name: 'P3' },
      ],
    }),
    serverNow: '2026-12-09T10:01:00.000Z',
  }));
  assert.equal(fullArena?.roomState, 'full');

  // Transient DB error falls back to open so valid joins are not blocked
  const transient = await loadDuelInvite('K8M2P9', async () => {
    throw new Error('ECONNRESET');
  });
  assert.deepEqual(transient, {
    code: 'K8M2P9',
    status: 'unavailable',
    hostName: '',
    questionCount: 0,
    roomState: 'open',
    mode: '1v1',
    maxPlayers: 2,
    playerCount: 0,
    roundSeconds: 20,
    category: 'all',
    roomStatus: null,
  });
});

test('DuelInviteLanding renders fallback UI for expired/started/full and keeps open join flow', async () => {
  const { default: DuelInviteLanding } = await import('@/components/DuelInviteLanding');

  const expiredEnHtml = renderToStaticMarkup(
    React.createElement(DuelInviteLanding, {
      code: 'ABCDEF',
      hostName: '',
      lang: 'en',
      roomState: 'expired',
    })
  );
  assert.match(expiredEnHtml, /This duel room has expired/);
  assert.match(expiredEnHtml, /Room ABCDEF · Closed/);
  assert.match(expiredEnHtml, /href="\/\?tab=duel&amp;lang=en"/);
  assert.match(expiredEnHtml, /Start a new duel/);
  assert.match(expiredEnHtml, /Play today&#x27;s Daily Sprint/);
  assert.match(expiredEnHtml, /openQuiz=daily/);
  assert.doesNotMatch(expiredEnHtml, /data-testid="duel-join-cta"/);

  const expiredTrHtml = renderToStaticMarkup(
    React.createElement(DuelInviteLanding, {
      code: 'ABCDEF',
      hostName: '',
      lang: 'tr',
      roomState: 'expired',
    })
  );
  assert.match(expiredTrHtml, /Bu düello odasının süresi doldu/);
  assert.match(expiredTrHtml, /Oda ABCDEF · Kapalı/);
  assert.match(expiredTrHtml, /href="\/\?tab=duel"/);
  assert.match(expiredTrHtml, /Yeni düello başlat/);
  assert.doesNotMatch(expiredTrHtml, /data-testid="duel-join-cta"/);

  const startedHtml = renderToStaticMarkup(
    React.createElement(DuelInviteLanding, {
      code: 'K8M2P9',
      hostName: 'Ada',
      lang: 'en',
      roomState: 'started',
    })
  );
  assert.match(startedHtml, /This duel has already started/);
  assert.doesNotMatch(startedHtml, /data-testid="duel-join-cta"/);

  const fullArenaHtml = renderToStaticMarkup(
    React.createElement(DuelInviteLanding, {
      code: 'ARENA9',
      hostName: 'Ada',
      lang: 'en',
      roomState: 'full',
      mode: 'arena',
      maxPlayers: 10,
      playerCount: 10,
    })
  );
  assert.match(fullArenaHtml, /This Arena room is full/);
  assert.match(fullArenaHtml, /Full \(10\/10\)/);
  assert.doesNotMatch(fullArenaHtml, /data-testid="duel-join-cta"/);

  const openHtml = renderToStaticMarkup(
    React.createElement(DuelInviteLanding, {
      code: 'K8M2P9',
      hostName: 'Ada',
      lang: 'en',
      questionCount: 5,
      roomState: 'open',
    })
  );
  assert.match(openHtml, /data-testid="duel-join-cta"/);
  assert.match(openHtml, /Join the duel/);
  assert.match(openHtml, /The questions stay hidden until you join/);
});

test('generateMetadata emits route-specific Twitter cards on all four duel and daily routes', async () => {
  const [trDuel, enDuel, trDaily, enDaily] = await Promise.all([
    import('@/app/duello/[code]/page'),
    import('@/app/en/duel/[code]/page'),
    import('@/app/gunluk/[tarih]/page'),
    import('@/app/en/daily/[date]/page'),
  ]);

  const trDuelMeta = await trDuel.generateMetadata({ params: Promise.resolve({ code: 'ABCDEF' }) });
  assert.deepEqual(trDuelMeta.robots, { index: false, follow: true });
  assert.equal((trDuelMeta.twitter as { card?: string })?.card, 'summary_large_image');
  assert.equal(trDuelMeta.twitter?.title, trDuelMeta.title);
  assert.equal(trDuelMeta.twitter?.description, trDuelMeta.description);
  assert.deepEqual(trDuelMeta.twitter?.images, [
    'https://scrolly.live/duello/ABCDEF/opengraph-image',
  ]);

  const enDuelMeta = await enDuel.generateMetadata({ params: Promise.resolve({ code: 'ABCDEF' }) });
  assert.deepEqual(enDuelMeta.robots, { index: false, follow: true });
  assert.equal((enDuelMeta.twitter as { card?: string })?.card, 'summary_large_image');
  assert.equal(enDuelMeta.twitter?.title, enDuelMeta.title);
  assert.equal(enDuelMeta.twitter?.description, enDuelMeta.description);
  assert.match(String(enDuelMeta.twitter?.description), /ABCDEF/);
  assert.deepEqual(enDuelMeta.twitter?.images, [
    'https://scrolly.live/en/duel/ABCDEF/opengraph-image',
  ]);

  const trDailyMeta = await trDaily.generateMetadata({
    params: Promise.resolve({ tarih: '2026-12-09' }),
  });
  assert.equal((trDailyMeta.twitter as { card?: string })?.card, 'summary_large_image');
  assert.equal(trDailyMeta.twitter?.title, 'Scrolly Günlük #145');
  assert.equal(
    trDailyMeta.twitter?.description,
    '5 kaynaklı soru. Cevap yok — sen de oyna ve ızgaranı paylaş.'
  );
  assert.deepEqual(trDailyMeta.twitter?.images, [
    'https://scrolly.live/gunluk/2026-12-09/opengraph-image',
  ]);

  const enDailyMeta = await enDaily.generateMetadata({
    params: Promise.resolve({ date: '2026-12-09' }),
  });
  assert.equal((enDailyMeta.twitter as { card?: string })?.card, 'summary_large_image');
  assert.equal(enDailyMeta.twitter?.title, 'Scrolly Daily #145');
  assert.equal(
    enDailyMeta.twitter?.description,
    '5 sourced questions. No spoilers — play and share your grid.'
  );
  assert.deepEqual(enDailyMeta.twitter?.images, [
    'https://scrolly.live/en/daily/2026-12-09/opengraph-image',
  ]);
});
