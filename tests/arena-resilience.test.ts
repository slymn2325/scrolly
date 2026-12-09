import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Resolve Next.js `@/` path aliases and JSON imports when running directly via Node `--experimental-strip-types`
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const rel = specifier.slice(2);
      const candidates = [
        path.join(root, `${rel}.ts`),
        path.join(root, `${rel}.tsx`),
        path.join(root, rel, 'index.ts'),
        path.join(root, rel),
      ];
      for (const candidate of candidates) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return {
            url: pathToFileURL(candidate).href,
            shortCircuit: true,
          };
        }
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.json')) {
      const filePath = fileURLToPath(url);
      const raw = fs.readFileSync(filePath, 'utf8');
      return {
        format: 'module',
        source: `export default ${raw};`,
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  },
});

const {
  ARENA_REVEAL_SECONDS,
  getArenaRevealRemainingSec,
  getArenaRoundRemainingSec,
  resolveEffectiveRoom,
} = await import('../lib/duelStore.ts');

const { parseRetryAfterSec } = await import('../utils/duelLobby.ts');

function makeArenaRoom(overrides: Record<string, unknown> = {}) {
  const baseStart = '2026-01-01T12:00:00.000Z';
  return {
    code: 'K8M2P9',
    mode: 'arena' as const,
    category: 'all' as const,
    questionCount: 3,
    cardIds: ['space-1', 'space-2', 'space-3'],
    hostId: 'host-1',
    players: [
      {
        id: 'host-1',
        name: 'Teacher',
        emoji: '⚡',
        ready: true,
        score: 120,
        finishedAt: null,
        joinedAt: baseStart,
        lastAnsweredRound: 1,
      },
      {
        id: 'student-1',
        name: 'Maya',
        emoji: '⚡',
        ready: true,
        score: null,
        finishedAt: null,
        joinedAt: baseStart,
        lastAnsweredRound: null,
      },
    ],
    kickedIds: [],
    status: 'started' as const,
    startsAt: baseStart,
    maxPlayers: 40,
    roundSeconds: 20,
    currentRound: 1,
    createdAt: baseStart,
    updatedAt: baseStart,
    ...overrides,
  };
}

test('ARENA_REVEAL_SECONDS is fixed at 5 seconds', () => {
  assert.equal(ARENA_REVEAL_SECONDS, 5);
});

test('resolveEffectiveRoom keeps round active during roundSeconds and enters 5s reveal at 0s', () => {
  const room = makeArenaRoom();
  const startMs = Date.parse(room.startsAt);

  // Mid-round (10s elapsed of 20s)
  const mid = resolveEffectiveRoom(room, startMs + 10_000);
  assert.equal(mid.currentRound, 1);
  assert.equal(getArenaRoundRemainingSec(mid, startMs + 10_000), 10);
  assert.equal(getArenaRevealRemainingSec(mid, startMs + 10_000), 0);

  // Exactly at 20s -> roundRemainingSec hits 0, revealRemainingSec starts at 5s
  const revealStart = resolveEffectiveRoom(room, startMs + 20_000);
  assert.equal(revealStart.currentRound, 1);
  assert.equal(getArenaRoundRemainingSec(revealStart, startMs + 20_000), 0);
  assert.equal(getArenaRevealRemainingSec(revealStart, startMs + 20_000), 5);

  // At 23.1s -> 2s left in reveal
  const revealMid = resolveEffectiveRoom(room, startMs + 23_100);
  assert.equal(revealMid.currentRound, 1);
  assert.equal(getArenaRoundRemainingSec(revealMid, startMs + 23_100), 0);
  assert.equal(getArenaRevealRemainingSec(revealMid, startMs + 23_100), 2);
});

test('resolveEffectiveRoom deterministically auto-advances Arena rounds and finalizes podium without host action', () => {
  const room = makeArenaRoom({ questionCount: 3, roundSeconds: 20 });
  const startMs = Date.parse(room.startsAt);

  // At 25s (20s round + 5s reveal) -> advances to Round 2 with startsAt = startMs + 25s
  const round2 = resolveEffectiveRoom(room, startMs + 25_000);
  assert.equal(round2.currentRound, 2);
  assert.equal(round2.startsAt, new Date(startMs + 25_000).toISOString());
  assert.equal(getArenaRoundRemainingSec(round2, startMs + 25_000), 20);
  assert.equal(getArenaRevealRemainingSec(round2, startMs + 25_000), 0);

  // At 50s -> advances to Round 3
  const round3 = resolveEffectiveRoom(room, startMs + 50_000);
  assert.equal(round3.currentRound, 3);
  assert.equal(round3.startsAt, new Date(startMs + 50_000).toISOString());

  // At 75s -> advances past Round 3 to final podium (currentRound === 4) and finalizes players
  const podium = resolveEffectiveRoom(room, startMs + 75_000);
  assert.equal(podium.currentRound, 4);
  assert.equal(getArenaRoundRemainingSec(podium, startMs + 75_000), 0);
  assert.equal(getArenaRevealRemainingSec(podium, startMs + 75_000), 0);
  assert.equal(podium.players[0].score, 120);
  assert.equal(podium.players[1].score, 0);
  assert.ok(podium.players[0].finishedAt);
  assert.ok(podium.players[1].finishedAt);

  // Even far in the future (10 minutes later), currentRound stays clamped at questionCount + 1
  const later = resolveEffectiveRoom(room, startMs + 600_000);
  assert.equal(later.currentRound, 4);
});

test('resolveEffectiveRoom transitions countdown -> started and auto-advances if multiple rounds elapsed', () => {
  const room = makeArenaRoom({
    status: 'countdown',
    currentRound: 1,
    questionCount: 3,
    roundSeconds: 10,
  });
  const startMs = Date.parse(room.startsAt);

  // Before startsAt -> still countdown
  const before = resolveEffectiveRoom(room, startMs - 2_000);
  assert.equal(before.status, 'countdown');
  assert.equal(before.currentRound, 1);

  // 16s after startsAt (10s round + 5s reveal = 15s per slot) -> Round 2, 9s remaining
  const afterSlot1 = resolveEffectiveRoom(room, startMs + 16_000);
  assert.equal(afterSlot1.status, 'started');
  assert.equal(afterSlot1.currentRound, 2);
  assert.equal(getArenaRoundRemainingSec(afterSlot1, startMs + 16_000), 9);
});

test('resolveEffectiveRoom leaves 1v1 Duel mode unchanged', () => {
  const duelRoom = makeArenaRoom({
    mode: '1v1',
    maxPlayers: 2,
    questionCount: 5,
    roundSeconds: 20,
    currentRound: 1,
  });
  const startMs = Date.parse(duelRoom.startsAt);
  const resolved = resolveEffectiveRoom(duelRoom, startMs + 120_000);
  assert.equal(resolved.mode, '1v1');
  assert.equal(resolved.currentRound, 1);
  assert.equal(resolved.startsAt, duelRoom.startsAt);
  assert.equal(getArenaRevealRemainingSec(resolved, startMs + 120_000), 0);
});

test('parseRetryAfterSec parses numeric seconds and HTTP dates', () => {
  assert.equal(parseRetryAfterSec('3'), 3);
  assert.equal(parseRetryAfterSec('2.2'), 3);
  assert.equal(parseRetryAfterSec('0'), undefined);
  assert.equal(parseRetryAfterSec(null), undefined);
  assert.equal(parseRetryAfterSec('invalid'), undefined);

  const futureDate = new Date(Date.now() + 4_200).toUTCString();
  const parsed = parseRetryAfterSec(futureDate);
  assert.ok(typeof parsed === 'number' && parsed >= 3 && parsed <= 6);
});
