import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { isDateNearUtc, isDateNotInFutureUtc } from '../lib/dateBounds.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

interface FactEntry {
  id: string;
  tr: { quiz: { options: string[]; correctIndex: number } };
  en: { quiz: { options: string[]; correctIndex: number } };
}

function loadFirstFactMap(): Map<string, FactEntry> {
  const raw = fs.readFileSync(path.join(root, 'public/data/facts/facts.json'), 'utf8');
  const facts = JSON.parse(raw) as FactEntry[];
  const map = new Map<string, FactEntry>();
  for (const f of facts) {
    if (f.id) map.set(f.id, f);
  }
  return map;
}

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close();
        reject(new Error('Failed to allocate port'));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function waitForServer(origin: string, timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${origin}/api/leaderboard?tab=daily`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Server at ${origin} did not become ready within ${timeoutMs}ms`);
}

function extractCookies(res: Response): string {
  const setCookies =
    typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : [res.headers.get('set-cookie')].filter((v): v is string => Boolean(v));
  return setCookies
    .map((line) => line.split(';')[0]?.trim())
    .filter(Boolean)
    .join('; ');
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

test('UTC date bounds enforce +/- 1 day tolerance and reject future dates', () => {
  const fixedNow = Date.parse('2026-12-09T12:00:00.000Z');
  assert.equal(isDateNearUtc('2026-12-09', fixedNow), true);
  assert.equal(isDateNearUtc('2026-12-08', fixedNow), true);
  assert.equal(isDateNearUtc('2026-12-10', fixedNow), true);
  assert.equal(isDateNearUtc('2026-12-12', fixedNow), false);
  assert.equal(isDateNearUtc('2099-12-31', fixedNow), false);
  assert.equal(isDateNearUtc('2026-01-01', fixedNow), false);

  assert.equal(isDateNotInFutureUtc('2026-12-09', fixedNow), true);
  assert.equal(isDateNotInFutureUtc('2026-12-10', fixedNow), true);
  assert.equal(isDateNotInFutureUtc('2026-01-01', fixedNow), true);
  assert.equal(isDateNotInFutureUtc('2026-12-11', fixedNow), false);
  assert.equal(isDateNotInFutureUtc('2099-12-31', fixedNow), false);
});

test('Server-side duel round bounds, answer verification, and leaderboard session validation', async (t) => {
  let origin = process.env.TEST_ORIGIN?.trim() || '';
  let child: ChildProcess | null = null;

  if (!origin) {
    const port = await getFreePort();
    origin = `http://127.0.0.1:${port}`;
    const hasBuild = fs.existsSync(path.join(root, '.next/BUILD_ID'));
    const nextCmd = hasBuild ? 'start' : 'dev';
    child = spawn(
      process.execPath,
      [path.join(root, 'node_modules/next/dist/bin/next'), nextCmd, '-H', '127.0.0.1', '-p', String(port)],
      {
        cwd: root,
        env: {
          ...process.env,
          DATABASE_URL: '',
          AUTH_SECRET: 'test-secret-key-for-answer-validation-tests-32chars',
        },
        stdio: 'ignore',
      }
    );
    t.after(() => {
      if (child && !child.killed) {
        child.kill('SIGTERM');
      }
    });
    await waitForServer(origin);
  }

  const factMap = loadFirstFactMap();
  const sampleFacts = Array.from(factMap.values()).slice(0, 3);
  assert.ok(sampleFacts.length >= 3, 'Expected at least 3 facts in public/data/facts/facts.json');

  const postJson = async (
    urlPath: string,
    payload: Record<string, unknown>,
    cookie?: string
  ) => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Origin: origin,
    };
    if (cookie) headers.Cookie = cookie;
    const res = await fetch(`${origin}${urlPath}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const json = (await res.json()) as Record<string, unknown>;
    return { res, json, cookie: extractCookies(res) };
  };

  // 1. Create a duel room, join verify-guest-2, ready both, and start (countdown, currentRound=1)
  const created = await postJson('/api/duels', {
    hostId: 'verify-host-1',
    hostName: 'VerifyHost',
    mode: 'arena',
    category: 'all',
    questionCount: 3,
    cardIds: sampleFacts.map((f) => f.id),
  });
  assert.equal(created.res.status, 200);
  const roomCode = String(created.json.code);
  const hostCookie = created.cookie;
  assert.ok(roomCode.length === 6);

  const joined = await postJson(`/api/duels/${roomCode}`, {
    action: 'join',
    playerId: 'verify-guest-2',
    name: 'VerifyGuest',
  });
  assert.equal(joined.res.status, 200);
  const guestCookie = joined.cookie;

  await postJson(
    `/api/duels/${roomCode}`,
    { action: 'ready', playerId: 'verify-host-1', ready: true },
    hostCookie
  );
  await postJson(
    `/api/duels/${roomCode}`,
    { action: 'ready', playerId: 'verify-guest-2', ready: true },
    guestCookie
  );

  const started = await postJson(
    `/api/duels/${roomCode}`,
    { action: 'start', playerId: 'verify-host-1' },
    hostCookie
  );
  assert.equal(started.res.status, 200);
  const startedRoom = started.json.room as { status: string; currentRound: number; cardIds: string[] };
  assert.equal(startedRoom.status, 'countdown');
  assert.equal(startedRoom.currentRound, 1);

  // 2. Reject round_answer during countdown (including future roundIndex & fabricated correct:true)
  const countdownCheat = await postJson(
    `/api/duels/${roomCode}`,
    {
      action: 'round_answer',
      playerId: 'verify-guest-2',
      roundIndex: 2,
      correct: true,
      elapsedSec: 1,
    },
    guestCookie
  );
  assert.equal(countdownCheat.res.status, 409);
  assert.equal(countdownCheat.json.error, 'match_not_started');
  const afterCheatRoom = countdownCheat.json.room as {
    status: string;
    players: Array<{ id: string; lastAnsweredRound: number | null; score: number | null }>;
  };
  assert.equal(afterCheatRoom.status, 'countdown');
  const guestAfterCheat = afterCheatRoom.players.find((p) => p.id === 'verify-guest-2');
  assert.equal(guestAfterCheat?.lastAnsweredRound, null);
  assert.equal(guestAfterCheat?.score, null);

  // Also reject complete during countdown
  const countdownComplete = await postJson(
    `/api/duels/${roomCode}`,
    {
      action: 'complete',
      playerId: 'verify-guest-2',
      answers: [true, true, true],
      elapsedSec: 1,
    },
    guestCookie
  );
  assert.equal(countdownComplete.res.status, 409);
  assert.equal(countdownComplete.json.error, 'match_not_started');

  // Wait for 5-second countdown to expire so room transitions to started
  await sleep(5200);

  // 3. Reject future roundIndex when active round is 1
  const futureRound = await postJson(
    `/api/duels/${roomCode}`,
    {
      action: 'round_answer',
      playerId: 'verify-guest-2',
      roundIndex: 2,
      optionIndex: 0,
      lang: 'tr',
    },
    guestCookie
  );
  assert.equal(futureRound.res.status, 409);
  assert.equal(futureRound.json.error, 'round_mismatch');

  // 4. Reject out-of-range roundIndex
  const outOfRangeRound = await postJson(
    `/api/duels/${roomCode}`,
    {
      action: 'round_answer',
      playerId: 'verify-guest-2',
      roundIndex: 99,
      optionIndex: 0,
      lang: 'tr',
    },
    guestCookie
  );
  assert.equal(outOfRangeRound.res.status, 400);
  assert.equal(outOfRangeRound.json.error, 'invalid_round');

  // 5. Reject fabricated correct: true with no answer choice
  const missingChoice = await postJson(
    `/api/duels/${roomCode}`,
    {
      action: 'round_answer',
      playerId: 'verify-guest-2',
      roundIndex: 1,
      correct: true,
      elapsedSec: 1,
    },
    guestCookie
  );
  assert.equal(missingChoice.res.status, 400);
  assert.equal(missingChoice.json.error, 'missing_answer');

  // 6. Server grades wrong optionIndex as false even when client sends correct: true
  const round1Card = factMap.get(startedRoom.cardIds[0]);
  assert.ok(round1Card, 'Round 1 card must exist in fact catalog');
  const wrongIdx = (round1Card.tr.quiz.correctIndex + 1) % 3;
  const wrongAnswer = await postJson(
    `/api/duels/${roomCode}`,
    {
      action: 'round_answer',
      playerId: 'verify-guest-2',
      roundIndex: 1,
      optionIndex: wrongIdx,
      correct: true,
      lang: 'tr',
      elapsedSec: 2,
    },
    guestCookie
  );
  assert.equal(wrongAnswer.res.status, 200);
  const wrongRoom = wrongAnswer.json.room as {
    players: Array<{ id: string; score: number | null; answers: boolean[] | null }>;
  };
  const guestAfterWrong = wrongRoom.players.find((p) => p.id === 'verify-guest-2');
  assert.equal(guestAfterWrong?.score, 0);
  assert.deepEqual(guestAfterWrong?.answers, [false]);

  // 7. Server grades genuine correct optionIndex for host as true and awards points
  const correctAnswer = await postJson(
    `/api/duels/${roomCode}`,
    {
      action: 'round_answer',
      playerId: 'verify-host-1',
      roundIndex: 1,
      optionIndex: round1Card.tr.quiz.correctIndex,
      lang: 'tr',
      elapsedSec: 2,
    },
    hostCookie
  );
  assert.equal(correctAnswer.res.status, 200);
  const correctRoom = correctAnswer.json.room as {
    players: Array<{ id: string; score: number | null; answers: boolean[] | null }>;
  };
  const hostAfterCorrect = correctRoom.players.find((p) => p.id === 'verify-host-1');
  assert.ok((hostAfterCorrect?.score ?? 0) >= 100);
  assert.deepEqual(hostAfterCorrect?.answers, [true]);

  // 7b. Create a 1v1 duel room, wait for start, verify complete rejects fabricated answers and grades submissions
  const duel1v1 = await postJson('/api/duels', {
    hostId: 'verify-1v1-host',
    hostName: 'Host1v1',
    mode: '1v1',
    category: 'all',
    questionCount: 3,
    cardIds: sampleFacts.map((f) => f.id),
  });
  assert.equal(duel1v1.res.status, 200);
  const code1v1 = String(duel1v1.json.code);
  const host1v1Cookie = duel1v1.cookie;
  const join1v1 = await postJson(`/api/duels/${code1v1}`, {
    action: 'join',
    playerId: 'verify-1v1-guest',
    name: 'Guest1v1',
  });
  const guest1v1Cookie = join1v1.cookie;
  await postJson(`/api/duels/${code1v1}`, { action: 'ready', playerId: 'verify-1v1-host', ready: true }, host1v1Cookie);
  await postJson(`/api/duels/${code1v1}`, { action: 'ready', playerId: 'verify-1v1-guest', ready: true }, guest1v1Cookie);
  await postJson(`/api/duels/${code1v1}`, { action: 'start', playerId: 'verify-1v1-host' }, host1v1Cookie);
  await sleep(5200);

  // Fabricated answers boolean array without submissions must be rejected
  const forgedComplete = await postJson(
    `/api/duels/${code1v1}`,
    {
      action: 'complete',
      playerId: 'verify-1v1-guest',
      score: 4000,
      answers: [true, true, true],
      elapsedSec: 2,
    },
    guest1v1Cookie
  );
  assert.equal(forgedComplete.res.status, 400);
  assert.equal(forgedComplete.json.error, 'missing_answers');

  // Server-verifiable submissions (2 right, 1 wrong) must be graded accurately
  const duelSubmissions = sampleFacts.map((f, idx) => ({
    cardId: f.id,
    selectedOption:
      idx < 2
        ? f.tr.quiz.options[f.tr.quiz.correctIndex]
        : f.tr.quiz.options[(f.tr.quiz.correctIndex + 1) % 3],
    lang: 'tr' as const,
  }));
  const legitComplete = await postJson(
    `/api/duels/${code1v1}`,
    {
      action: 'complete',
      playerId: 'verify-1v1-guest',
      submissions: duelSubmissions,
      elapsedSec: 10,
      lang: 'tr',
    },
    guest1v1Cookie
  );
  assert.equal(legitComplete.res.status, 200);
  const completed1v1Room = legitComplete.json.room as {
    players: Array<{ id: string; score: number | null; answers: boolean[] | null }>;
  };
  const guest1v1After = completed1v1Room.players.find((p) => p.id === 'verify-1v1-guest');
  assert.deepEqual(guest1v1After?.answers, [true, true, false]);
  assert.ok((guest1v1After?.score ?? 0) > 200);

  // 8. Reject unverified leaderboard POST (raw fabricated booleans/score, no session token)
  const unverifiedLb = await postJson('/api/leaderboard', {
    deviceId: 'verify-device-12345',
    username: 'VerifyPlayer',
    mode: 'daily',
    score: 1500,
    correctCount: 5,
    totalQuestions: 5,
    answers: [true, true, true, true, true],
    durationSec: 5,
  });
  assert.equal(unverifiedLb.res.status, 400);
  assert.equal(unverifiedLb.json.xpAwarded, 0);

  // 9. Legitimate server-issued quiz session + server-graded submission succeeds, and replay is rejected
  const sessionRes = await postJson('/api/quiz/session', {
    deviceId: 'verify-device-legit-1',
    mode: 'daily',
    cardIds: sampleFacts.map((f) => f.id),
    lang: 'tr',
  });
  assert.equal(sessionRes.res.status, 200);
  const sessionToken = String(sessionRes.json.sessionToken);
  const deviceCookie = sessionRes.cookie;
  assert.ok(sessionToken.includes('.'));

  const submissions = sampleFacts.map((f) => ({
    cardId: f.id,
    selectedOption: f.tr.quiz.options[f.tr.quiz.correctIndex],
    lang: 'tr' as const,
  }));
  const legitLb = await postJson(
    '/api/leaderboard',
    {
      deviceId: 'verify-device-legit-1',
      username: 'LegitPlayer',
      mode: 'daily',
      quizSessionToken: sessionToken,
      submissions,
      clientDate: '2099-12-31', // future date should be clamped to UTC today
    },
    deviceCookie
  );
  assert.equal(legitLb.res.status, 200);
  assert.ok(Number(legitLb.json.xpAwarded) > 0);

  // Replay of same session token must be rejected
  const replayLb = await postJson(
    '/api/leaderboard',
    {
      deviceId: 'verify-device-legit-1',
      username: 'LegitPlayer',
      mode: 'daily',
      quizSessionToken: sessionToken,
      submissions,
    },
    deviceCookie
  );
  assert.equal(replayLb.res.status, 400);
  assert.equal(replayLb.json.error, 'quiz_session_replayed');
  assert.equal(replayLb.json.xpAwarded, 0);
});
