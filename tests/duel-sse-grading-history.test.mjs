import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { TextDecoder } from 'node:util';

const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3099';
const SHARED_NAT_IP = '203.0.113.10';

function loadFactCorrectIndexMap() {
  const dir = path.join(process.cwd(), 'public', 'data', 'facts');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'facts.json');
  const map = new Map();
  for (const f of files) {
    const arr = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    for (const card of arr) {
      if (card?.id && card?.tr?.quiz && card?.en?.quiz) {
        map.set(card.id, {
          tr: card.tr.quiz.correctIndex,
          en: card.en.quiz.correctIndex,
          card,
        });
      }
    }
  }
  return map;
}

const FACT_MAP = loadFactCorrectIndexMap();

function extractCookieHeader(res, existingCookie = '') {
  const setCookies =
    typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : res.headers.get('set-cookie')
        ? [res.headers.get('set-cookie')]
        : [];
  const jar = new Map();
  if (existingCookie) {
    for (const part of existingCookie.split(';')) {
      const [k, ...rest] = part.trim().split('=');
      if (k) jar.set(k, rest.join('='));
    }
  }
  for (const header of setCookies) {
    const first = header.split(';')[0]?.trim();
    if (!first) continue;
    const eq = first.indexOf('=');
    if (eq > 0) {
      jar.set(first.slice(0, eq), first.slice(eq + 1));
    }
  }
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

async function apiFetch(pathname, options = {}) {
  const headers = {
    Origin: BASE_URL,
    'X-Forwarded-For': options.ip || SHARED_NAT_IP,
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.cookie ? { Cookie: options.cookie } : {}),
    ...(options.headers || {}),
  };
  const res = await fetch(`${BASE_URL}${pathname}`, {
    method: options.method || 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });
  const cookie = extractCookieHeader(res, options.cookie || '');
  return { res, cookie };
}

async function openSseReader(code, playerId, cookie, ip = SHARED_NAT_IP) {
  const controller = new AbortController();
  const res = await fetch(
    `${BASE_URL}/api/duels/${encodeURIComponent(code)}/stream?playerId=${encodeURIComponent(playerId)}`,
    {
      headers: {
        Origin: BASE_URL,
        'X-Forwarded-For': ip,
        ...(cookie ? { Cookie: cookie } : {}),
      },
      signal: controller.signal,
    }
  );
  assert.equal(res.status, 200, `SSE stream should return 200, got ${res.status}`);
  assert.match(res.headers.get('content-type') || '', /text\/event-stream/i);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const events = [];

  const readUntil = async (predicate, timeoutMs = 4000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const match = events.find(predicate);
      if (match) return match;
      const remaining = Math.max(50, deadline - Date.now());
      const chunkRes = await Promise.race([
        reader.read(),
        new Promise((resolve) => setTimeout(() => resolve({ timeout: true }), remaining)),
      ]);
      if (chunkRes.timeout) break;
      if (chunkRes.done) break;
      buffer += decoder.decode(chunkRes.value, { stream: true });
      let idx;
      while ((idx = buffer.indexOf('\n\n')) !== -1) {
        const block = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        let eventName = 'message';
        let dataLine = '';
        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          if (line.startsWith('data:')) dataLine += line.slice(5).trim();
        }
        if (dataLine) {
          try {
            events.push({ event: eventName, data: JSON.parse(dataLine) });
          } catch {
            // ignore non-json
          }
        }
      }
    }
    return events.find(predicate) || null;
  };

  return {
    res,
    events,
    readUntil,
    close: () => {
      controller.abort();
      reader.cancel().catch(() => {});
    },
  };
}

test('1. 40 simulated clients behind one NAT IP complete 5 Arena rounds via SSE with zero 429s', async () => {
  let count429 = 0;
  const trackStatus = (status) => {
    if (status === 429) count429 += 1;
  };

  // Host creates 40-player Arena room with 5 questions
  const hostId = `host_${Date.now()}`;
  const createCall = await apiFetch('/api/duels', {
    method: 'POST',
    body: {
      hostId,
      hostName: 'Teacher',
      mode: 'arena',
      maxPlayers: 40,
      roundSeconds: 20,
      category: 'all',
      questionCount: 5,
    },
  });
  trackStatus(createCall.res.status);
  assert.equal(createCall.res.status, 200);
  const createJson = await createCall.res.json();
  assert.equal(createJson.ok, true);
  assert.equal('answerKey' in createJson.room, false, 'Public room must strip answerKey');
  const code = createJson.code;
  const cardIds = createJson.room.cardIds;
  assert.equal(cardIds.length, 5);

  const clients = [{ id: hostId, cookie: createCall.cookie }];

  // 39 students join behind the exact same NAT IP
  for (let i = 1; i < 40; i += 1) {
    const pid = `student_${i}_${Date.now()}`;
    const joinCall = await apiFetch(`/api/duels/${code}`, {
      method: 'POST',
      body: {
        action: 'join',
        playerId: pid,
        name: `Student ${i}`,
      },
    });
    trackStatus(joinCall.res.status);
    assert.equal(joinCall.res.status, 200, `Student ${i} join failed with ${joinCall.res.status}`);
    assert.match(
      joinCall.cookie,
      /scrolly_actor=/,
      'Each student must receive signed actor cookie'
    );
    clients.push({ id: pid, cookie: joinCall.cookie });
  }

  // Open SSE streams for all 40 clients simultaneously behind the same NAT IP
  const streams = await Promise.all(
    clients.map((c) => openSseReader(code, c.id, c.cookie, SHARED_NAT_IP))
  );
  try {
    // Verify initial SSE snapshot arrives for all 40 clients
    const initialEvents = await Promise.all(
      streams.map((s) =>
        s.readUntil((e) => e.event === 'room' && e.data?.room?.players?.length === 40)
      )
    );
    assert.equal(
      initialEvents.every(Boolean),
      true,
      'All 40 SSE clients should receive initial room snapshot'
    );

    // Host starts the match
    const startCall = await apiFetch(`/api/duels/${code}`, {
      method: 'POST',
      cookie: clients[0].cookie,
      body: { action: 'start', playerId: hostId },
    });
    trackStatus(startCall.res.status);
    assert.equal(startCall.res.status, 200);

    // Verify SSE pushes countdown status to a student stream within 250ms-2s
    const pushedStart = await streams[1].readUntil(
      (e) => e.event === 'room' && e.data?.room?.status === 'countdown'
    );
    assert.ok(pushedStart, 'SSE should push match start update to connected students');

    // Complete 5 rounds across all 40 clients
    for (let round = 1; round <= 5; round += 1) {
      const cardMeta = FACT_MAP.get(cardIds[round - 1]);
      const correctIdx = cardMeta ? cardMeta.tr : 0;

      // All 40 clients answer this round
      const roundResponses = await Promise.all(
        clients.map((c, idx) =>
          apiFetch(`/api/duels/${code}`, {
            method: 'POST',
            cookie: c.cookie,
            body: {
              action: 'round_answer',
              playerId: c.id,
              roundIndex: round,
              selectedOptionIndex: idx % 2 === 0 ? correctIdx : (correctIdx + 1) % 3,
              lang: 'tr',
              elapsedSec: 4,
            },
          })
        )
      );
      for (const r of roundResponses) {
        trackStatus(r.res.status);
        assert.equal(r.res.status, 200);
      }

      // Host advances round
      const nextCall = await apiFetch(`/api/duels/${code}`, {
        method: 'POST',
        cookie: clients[0].cookie,
        body: { action: 'next_round', playerId: hostId },
      });
      trackStatus(nextCall.res.status);
      assert.equal(nextCall.res.status, 200);
    }

    assert.equal(count429, 0, `Expected 0 HTTP 429 responses, got ${count429}`);

    // Verify ETag 304 behavior on GET /api/duels/[code]
    const get1 = await apiFetch(`/api/duels/${code}?playerId=${hostId}`, {
      cookie: clients[0].cookie,
    });
    assert.equal(get1.res.status, 200);
    const etag = get1.res.headers.get('etag');
    assert.ok(etag, 'GET /api/duels/[code] should return ETag header');

    const get2 = await apiFetch(`/api/duels/${code}?playerId=${hostId}`, {
      cookie: clients[0].cookie,
      headers: { 'If-None-Match': etag },
    });
    assert.equal(get2.res.status, 304, 'Matching If-None-Match should return 304 Not Modified');
  } finally {
    for (const s of streams) s.close();
  }
});

test('2. Server rejects forged correct:true and forged answers:[true,true,true] payloads', async () => {
  // --- Part A: Arena round_answer anti-cheat ---
  const hostId = `ac_host_${Date.now()}`;
  const guestId = `ac_guest_${Date.now()}`;
  const createRes = await apiFetch('/api/duels', {
    method: 'POST',
    body: {
      hostId,
      hostName: 'HostAC',
      mode: 'arena',
      maxPlayers: 10,
      category: 'all',
      questionCount: 3,
    },
  });
  const created = await createRes.res.json();
  const arenaCode = created.code;
  const arenaCardIds = created.room.cardIds;

  const joinRes = await apiFetch(`/api/duels/${arenaCode}`, {
    method: 'POST',
    body: { action: 'join', playerId: guestId, name: 'Cheater' },
  });
  await apiFetch(`/api/duels/${arenaCode}`, {
    method: 'POST',
    cookie: createRes.cookie,
    body: { action: 'start', playerId: hostId },
  });

  // Cheater sends forged `correct: true` without selectedOptionIndex
  const forgedRound = await apiFetch(`/api/duels/${arenaCode}`, {
    method: 'POST',
    cookie: joinRes.cookie,
    body: {
      action: 'round_answer',
      playerId: guestId,
      roundIndex: 1,
      correct: true,
      elapsedSec: 2,
    },
  });
  const forgedJson = await forgedRound.res.json();
  const cheater = forgedJson.room.players.find((p) => p.id === guestId);
  assert.equal(
    cheater.score,
    0,
    'Forged correct:true without valid option index must award 0 points'
  );
  assert.equal(cheater.answers[0], false);

  // Honest host sends the real selectedOptionIndex
  const correctIdx0 = FACT_MAP.get(arenaCardIds[0]).tr;
  const honestRound = await apiFetch(`/api/duels/${arenaCode}`, {
    method: 'POST',
    cookie: createRes.cookie,
    body: {
      action: 'round_answer',
      playerId: hostId,
      roundIndex: 1,
      selectedOptionIndex: correctIdx0,
      lang: 'tr',
      elapsedSec: 2,
    },
  });
  const honestJson = await honestRound.res.json();
  const honestHost = honestJson.room.players.find((p) => p.id === hostId);
  assert.ok(honestHost.score >= 100, 'Valid selectedOptionIndex must award >= 100 points');
  assert.equal(honestHost.answers[0], true);

  // --- Part B: 1v1 complete anti-cheat & match history archiving ---
  const p1 = `duel_p1_${Date.now()}`;
  const p2 = `duel_p2_${Date.now()}`;
  const duelCreate = await apiFetch('/api/duels', {
    method: 'POST',
    body: {
      hostId: p1,
      hostName: 'HonestP1',
      mode: '1v1',
      category: 'all',
      questionCount: 3,
    },
  });
  const duelCreated = await duelCreate.res.json();
  const duelCode = duelCreated.code;
  const duelCards = duelCreated.room.cardIds;

  const duelJoin = await apiFetch(`/api/duels/${duelCode}`, {
    method: 'POST',
    body: { action: 'join', playerId: p2, name: 'CheaterP2' },
  });
  await apiFetch(`/api/duels/${duelCode}`, {
    method: 'POST',
    cookie: duelCreate.cookie,
    body: { action: 'ready', playerId: p1, ready: true },
  });
  await apiFetch(`/api/duels/${duelCode}`, {
    method: 'POST',
    cookie: duelJoin.cookie,
    body: { action: 'ready', playerId: p2, ready: true },
  });
  await apiFetch(`/api/duels/${duelCode}`, {
    method: 'POST',
    cookie: duelCreate.cookie,
    body: { action: 'start', playerId: p1 },
  });

  // Wait for 5s countdown to elapse so complete is accepted
  await new Promise((r) => setTimeout(r, 4200));

  // CheaterP2 sends forged answers:[true,true,true] and score:5000
  const forgedComplete = await apiFetch(`/api/duels/${duelCode}`, {
    method: 'POST',
    cookie: duelJoin.cookie,
    body: {
      action: 'complete',
      playerId: p2,
      score: 5000,
      answers: [true, true, true],
      elapsedSec: 5,
    },
  });
  const forgedCompleteJson = await forgedComplete.res.json();
  const p2State = forgedCompleteJson.room.players.find((p) => p.id === p2);
  assert.equal(
    p2State.score,
    0,
    'Forged answers:[true,true,true] without selectedOptionIndices must award 0'
  );

  // HonestP1 sends valid selectedOptionIndices
  const validIndices = duelCards.map((id) => FACT_MAP.get(id).tr);
  const honestComplete = await apiFetch(`/api/duels/${duelCode}`, {
    method: 'POST',
    cookie: duelCreate.cookie,
    body: {
      action: 'complete',
      playerId: p1,
      selectedOptionIndices: validIndices,
      lang: 'tr',
      elapsedSec: 12,
    },
  });
  const honestCompleteJson = await honestComplete.res.json();
  const p1State = honestCompleteJson.room.players.find((p) => p.id === p1);
  assert.ok(p1State.score > 300, 'Honest selectedOptionIndices must earn server-computed score');
  assert.deepEqual(p1State.answers, [true, true, true]);

  // Both players leave so duel_rooms deletes the active room
  await apiFetch(`/api/duels/${duelCode}`, {
    method: 'POST',
    cookie: duelCreate.cookie,
    body: { action: 'leave', playerId: p1 },
  });
  await apiFetch(`/api/duels/${duelCode}`, {
    method: 'POST',
    cookie: duelJoin.cookie,
    body: { action: 'leave', playerId: p2 },
  });

  // Active room should be gone (404)
  const gone = await apiFetch(`/api/duels/${duelCode}`, { cookie: duelCreate.cookie });
  assert.equal(gone.res.status, 404, 'Empty active room should be deleted');

  // History endpoint must still return the archived match
  const histCall = await apiFetch(`/api/duels/history?playerId=${p1}`, {
    cookie: duelCreate.cookie,
  });
  assert.equal(histCall.res.status, 200);
  const histJson = await histCall.res.json();
  assert.equal(histJson.ok, true);
  const archived = histJson.history.find((h) => h.roomCode === duelCode);
  assert.ok(archived, 'Archived match must exist in GET /api/duels/history after room deletion');
  assert.equal(archived.winnerId, p1);
  assert.equal(archived.participants.length, 2);
});

test('3. Public quick-match lobbies allow joining without a room code', async () => {
  const hostId = `pub_host_${Date.now()}`;
  const guestId = `pub_guest_${Date.now()}`;

  // Create one private room and one public room
  const privCall = await apiFetch('/api/duels', {
    method: 'POST',
    body: { hostId: `${hostId}_priv`, hostName: 'PrivateHost', mode: '1v1', isPublic: false },
  });
  const privCode = (await privCall.res.json()).code;

  const pubCall = await apiFetch('/api/duels', {
    method: 'POST',
    body: { hostId, hostName: 'PublicHost', mode: '1v1', isPublic: true },
  });
  const pubCode = (await pubCall.res.json()).code;

  // Player without a room code discovers open public lobbies
  const listCall = await apiFetch('/api/duels?public=true');
  assert.equal(listCall.res.status, 200);
  const listJson = await listCall.res.json();
  assert.equal(listJson.ok, true);
  assert.ok(
    listJson.rooms.some((r) => r.code === pubCode),
    'Public lobby must appear in GET /api/duels?public=true'
  );
  assert.equal(
    listJson.rooms.some((r) => r.code === privCode),
    false,
    'Private room must NOT appear in GET /api/duels?public=true'
  );

  // Guest joins discovered public lobby, both ready, host starts
  const joinCall = await apiFetch(`/api/duels/${pubCode}`, {
    method: 'POST',
    body: { action: 'join', playerId: guestId, name: 'QuickMatcher' },
  });
  assert.equal(joinCall.res.status, 200);
  await apiFetch(`/api/duels/${pubCode}`, {
    method: 'POST',
    cookie: pubCall.cookie,
    body: { action: 'ready', playerId: hostId, ready: true },
  });
  await apiFetch(`/api/duels/${pubCode}`, {
    method: 'POST',
    cookie: joinCall.cookie,
    body: { action: 'ready', playerId: guestId, ready: true },
  });
  const startCall = await apiFetch(`/api/duels/${pubCode}`, {
    method: 'POST',
    cookie: pubCall.cookie,
    body: { action: 'start', playerId: hostId },
  });
  assert.equal(startCall.res.status, 200);
  assert.equal((await startCall.res.json()).room.status, 'countdown');
});

test('4. Async challenge attempts are server-graded, persisted, and returned in GET standings', async () => {
  const sampleCards = Array.from(FACT_MAP.values())
    .slice(0, 3)
    .map((x) => x.card);
  const snapshots = sampleCards.map((c) => ({
    id: c.id,
    category: c.category,
    tr: {
      title: c.tr.title,
      factText: c.tr.factText,
      quiz: c.tr.quiz,
    },
    en: {
      title: c.en.title,
      factText: c.en.factText,
      quiz: c.en.quiz,
    },
  }));

  const createCall = await apiFetch('/api/challenges', {
    method: 'POST',
    body: {
      creatorNickname: 'CreatorAlice',
      creatorScore: 420,
      creatorCorrect: 2,
      totalQuestions: 3,
      questionIds: sampleCards.map((c) => c.id),
      questionsSnapshot: snapshots,
      category: 'all',
      lang: 'tr',
    },
  });
  assert.equal(createCall.res.status, 201);
  const created = await createCall.res.json();
  const code = created.code;

  // Attempt 1: all wrong indices -> must score 0
  const wrongIndices = snapshots.map((s) => (s.tr.quiz.correctIndex + 1) % 3);
  const wrongAttempt = await apiFetch(`/api/challenges/${code}/attempts`, {
    method: 'POST',
    body: {
      challengerNickname: 'MissedAllBob',
      selectedOptionIndices: wrongIndices,
      elapsedSec: 15,
      lang: 'tr',
    },
  });
  assert.equal(wrongAttempt.res.status, 201);
  const wrongJson = await wrongAttempt.res.json();
  assert.equal(wrongJson.attempt.score, 0);
  assert.equal(wrongJson.attempt.correctCount, 0);

  // Attempt 2: all correct indices -> server grades high score
  const rightIndices = snapshots.map((s) => s.tr.quiz.correctIndex);
  const rightAttempt = await apiFetch(`/api/challenges/${code}/attempts`, {
    method: 'POST',
    body: {
      challengerNickname: 'AceCharlie',
      selectedOptionIndices: rightIndices,
      elapsedSec: 10,
      lang: 'tr',
    },
  });
  assert.equal(rightAttempt.res.status, 201);
  const rightJson = await rightAttempt.res.json();
  assert.equal(rightJson.attempt.correctCount, 3);
  assert.ok(rightJson.attempt.score > 400);

  // Reload GET /api/challenges/[code] -> standings ordered by score DESC
  const getCall = await apiFetch(`/api/challenges/${code}`);
  assert.equal(getCall.res.status, 200);
  const getJson = await getCall.res.json();
  assert.equal(getJson.ok, true);
  assert.equal(getJson.attempts.length, 2);
  assert.equal(getJson.attempts[0].challengerNickname, 'AceCharlie');
  assert.equal(getJson.attempts[1].challengerNickname, 'MissedAllBob');
});
