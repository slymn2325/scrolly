import assert from 'node:assert/strict';
import test from 'node:test';
import { createPgTestHarness } from './helpers/pgTestHarness.ts';
import { registerTsAliasLoader } from './helpers/tsLoader.ts';

registerTsAliasLoader();

const { hashOtpCode, hashSessionToken, canonicalizeEmail } = await import('@/lib/auth/crypto');
const { createMemoryRepositories, createPostgresRepositories } = await import(
  '@/lib/repositories/factory'
);
const { computeSm2NextState } = await import('@/lib/srs');

import type { DomainRepositories } from '../lib/repositories/types.ts';

type AdapterFactory = {
  name: 'memory' | 'postgres';
  create: () => DomainRepositories;
};

const adapters: AdapterFactory[] = [
  {
    name: 'memory',
    create: () => createMemoryRepositories({ isolated: true }),
  },
  {
    name: 'postgres',
    create: () => createPostgresRepositories(createPgTestHarness()),
  },
];

for (const adapter of adapters) {
  test(`[${adapter.name}] AuthRepository: user creation, canonical email lookup, OTP lifecycle, sessions & device linking`, async () => {
    const { auth } = adapter.create();
    assert.equal(auth.mode, adapter.name);

    // 1. Create & resolve user by canonical email
    const email = 'Alice+test@Gmail.com';
    const canonical = canonicalizeEmail(email);
    const created = await auth.createOrGetUserByEmail(email, canonical);
    assert.equal(created.isNewAccount, true);
    assert.ok(created.user.id);

    const fetched = await auth.findUserByCanonicalEmail(canonical);
    assert.ok(fetched);
    assert.equal(fetched.id, created.user.id);

    const second = await auth.createOrGetUserByEmail('alice@gmail.com', canonical);
    assert.equal(second.isNewAccount, false);
    assert.equal(second.user.id, created.user.id);

    // 2. OTP lifecycle
    const codeHash = hashOtpCode(email, '123456');
    await auth.createOtpChallenge({
      id: 'otp-contract-1',
      email: email.toLowerCase(),
      canonicalEmail: canonical,
      codeHash,
      expiresAt: new Date(Date.now() + 10 * 60_000),
      ipHash: 'ip-hash-1',
    });

    const activeOtp = await auth.getLatestActiveOtp(email.toLowerCase(), canonical);
    assert.ok(activeOtp);
    assert.equal(activeOtp.codeHash, codeHash);
    assert.equal(activeOtp.attempts, 0);

    const attemptsAfterInc = await auth.incrementOtpAttempts(activeOtp.id);
    assert.equal(attemptsAfterInc, 1);

    await auth.consumeOtp(activeOtp.id);
    const afterConsume = await auth.getLatestActiveOtp(email.toLowerCase(), canonical);
    assert.equal(afterConsume, null);

    // 3. Session lifecycle
    const tokenHash = hashSessionToken('raw-secret-token-for-contract-test');
    await auth.createSession({
      id: 'sess-contract-1',
      userId: created.user.id,
      tokenHash,
      expiresAt: new Date(Date.now() + 60 * 60_000),
    });

    const sessionUser = await auth.findUserBySessionTokenHash(tokenHash);
    assert.ok(sessionUser);
    assert.equal(sessionUser.id, created.user.id);

    await auth.deleteSessionByTokenHash(tokenHash);
    const afterLogout = await auth.findUserBySessionTokenHash(tokenHash);
    assert.equal(afterLogout, null);

    // 4. Device linking & ownership protection
    const devId = 'dev-contract-auth-01';
    const linked = await auth.linkDeviceToUser(devId, created.user.id);
    assert.equal(linked, true);
    assert.equal(await auth.getLinkedUserIdForDevice(devId), created.user.id);
    assert.equal(await auth.isDeviceLinkedToAnotherUser(devId, 'other-user-id'), true);
    assert.equal(await auth.isDeviceLinkedToAnotherUser(devId, created.user.id), false);
    assert.equal(await auth.linkDeviceToUser(devId, 'other-user-id'), false);
  });

  test(`[${adapter.name}] ProgressRepository: upsert, canonical user_progress save, events batch, quiz & leaderboard`, async () => {
    const { auth, progress } = adapter.create();
    assert.equal(progress.mode, adapter.name);

    // 1. Guest progress upsert & read (client-supplied XP is ignored by anti-cheat)
    const deviceId = `dev-contract-prog-${adapter.name}`;
    const upserted = await progress.upsertProgress({
      deviceId,
      username: 'Galileo',
      xp: 150,
      weeklyXp: 150,
      streak: 4,
      seenIds: ['fact-space-1'],
      favoriteIds: ['fact-space-1'],
      likedIds: ['fact-space-1'],
    });
    assert.ok(upserted.profile);
    assert.equal(upserted.profile.username, 'Galileo');
    assert.equal(upserted.profile.xp, 0);

    const loaded = await progress.getProgressByDeviceId(deviceId);
    assert.ok(loaded.profile);
    assert.equal(loaded.profile.username, 'Galileo');
    assert.deepEqual(loaded.profile.favoriteIds, ['fact-space-1']);

    // 2. Canonical user progress save (single source of truth)
    const { user } = await auth.createOrGetUserByEmail('galileo@example.com', 'galileo@example.com');
    const savedUser = await progress.saveUserCanonicalProgress(
      {
        ...user,
        nickname: 'Galileo',
        xp: 250,
        weeklyXp: 250,
        streak: 5,
        favoriteIds: ['fact-space-1', 'fact-space-2'],
        linkedDeviceIds: [deviceId],
      },
      deviceId,
      { deleteGuestRow: true }
    );
    assert.equal(savedUser.xp, 250);

    const byUser = await progress.getProgressByUserId(user.id);
    assert.ok(byUser.profile);
    assert.equal(byUser.profile.xp, 250);

    // 3. Apply events batch (idempotent XP-once + state updates)
    const batch1 = await progress.applyEventsBatch({
      deviceId,
      userId: user.id,
      events: [
        { fact_slug: 'fact-space-3', event_type: 'like', metaJson: '{}' },
        { fact_slug: 'fact-space-3', event_type: 'save', metaJson: '{}' },
      ],
      knownSlugs: new Set(['fact-space-3']),
      xpWeights: { like: 5, save: 10 },
      xpOnceTypes: new Set(['save']),
      maxXpPerBatch: 150,
      consumeXpBudgetFn: (_k, req) => req,
    });
    assert.equal(batch1.xpAwarded, 15);
    assert.equal(batch1.source, adapter.name);

    // 4. Quiz submission & leaderboard
    const quizRes = await progress.recordQuizSubmission({
      deviceId,
      userId: user.id,
      username: 'Galileo',
      mode: 'daily',
      score: 92,
      correctCount: 9,
      totalQuestions: 10,
      quizDate: '2026-12-09',
    });
    assert.equal(quizRes.safeScore, 92);
    assert.ok(quizRes.xpAwarded > 0);

    const lb = await progress.getLeaderboardRows('daily', 10, '2026-12-09');
    assert.equal(lb.source, adapter.name);
    assert.ok(lb.rows.length >= 1);
    assert.equal(lb.rows[0].score, 92);

    // 5. Contact message persistence (returns true only when backed by Postgres)
    const savedContact = await progress.saveContactMessage({
      name: 'Ada',
      email: 'ada@example.com',
      subject: 'Hello',
      message: 'Great app!',
      lang: 'en',
    });
    assert.equal(savedContact, adapter.name === 'postgres');
  });

  test(`[${adapter.name}] ContentRepository: facts/vocab reads, translations, guess histograms & status report`, async () => {
    const { content } = adapter.create();
    assert.equal(content.mode, adapter.name);
    assert.equal(content.isPersistent(), adapter.name === 'postgres');

    const factsRes = await content.fetchFacts();
    assert.ok(factsRes.entries.length > 0);

    const vocabRes = await content.fetchVocabulary();
    assert.ok(vocabRes.vocabulary.length > 0);

    // UI translations round-trip
    const savedUi = await content.upsertUiTranslations('de', { hello: 'Hallo' });
    assert.equal(savedUi, true);
    const loadedUi = await content.getUiTranslations('de');
    assert.deepEqual(loadedUi, { hello: 'Hallo' });

    // Fact translations round-trip
    const savedFactTr = await content.upsertFactTranslations('venus-day', 'de', {
      title: 'Ein Tag auf der Venus',
    });
    assert.equal(savedFactTr, true);
    const loadedFactTr = await content.getFactTranslations('venus-day');
    assert.ok(loadedFactTr);
    assert.equal((loadedFactTr.de as { title?: string })?.title, 'Ein Tag auf der Venus');

    // Guess histogram increment + read
    const inc1 = await content.incrementFactGuessBucket({
      factSlug: 'venus-day',
      bucketIndex: 4,
      bucketMin: 40,
      bucketMax: 50,
    });
    assert.equal(inc1.source, adapter.name);
    assert.equal(inc1.buckets.length, 1);
    assert.equal(inc1.buckets[0].count, 1);

    const inc2 = await content.incrementFactGuessBucket({
      factSlug: 'venus-day',
      bucketIndex: 4,
      bucketMin: 40,
      bucketMax: 50,
    });
    assert.equal(inc2.buckets[0].count, 2);

    const status = await content.getDatabaseStatusReport();
    assert.equal(status.ok, true);
    assert.equal(status.databaseConfigured, adapter.name === 'postgres');
  });

  test(`[${adapter.name}] GamesRepository: daily guess, daily triple, SRS queue, duel rooms & challenges`, async () => {
    const { games } = adapter.create();
    assert.equal(games.mode, adapter.name);

    // 1. Daily Guess
    await games.recordDailyGuessAttempt({
      guessDate: '2026-12-09',
      factId: 'fact-1',
      deviceId: 'dev-game-01',
      accuracyPct: 88,
    });
    const dailyAttempts = await games.listDailyGuessAttemptsForDate('2026-12-09');
    assert.equal(dailyAttempts.source, adapter.name);
    assert.equal(dailyAttempts.attempts.length, 1);
    assert.equal(dailyAttempts.attempts[0].accuracyPct, 88);

    // 2. Daily Triple
    await games.submitDailyTriple({
      date: '2026-12-09',
      deviceId: 'dev-game-01',
      summaryFactId: JSON.stringify({ p: 42, e: '🟩🟩🟨', s: [] }),
      intuitionScore: 84,
      attempt: {
        date: '2026-12-09',
        puzzleNumber: 42,
        intuitionScore: 84,
        emojis: ['🟩', '🟩', '🟨'],
        steps: [],
        streak: 1,
        completedAt: new Date().toISOString(),
      },
    });
    const triple = await games.getDailyTriple('2026-12-09', 'dev-game-01');
    assert.equal(triple.source, adapter.name);
    assert.equal(triple.totalParticipants, 1);
    assert.equal(triple.avgIntuition, 84);
    assert.ok(triple.rawEntry);
    assert.equal(triple.rawEntry.accuracyPct, 84);
    assert.deepEqual(triple.completedDates, ['2026-12-09']);

    // 3. SRS Queue
    const sm2 = computeSm2NextState({ itemType: 'fact', itemId: 'fact-srs-1' }, 4);
    const srsUpsert = await games.upsertSrsReview({
      deviceId: 'dev-game-01',
      itemType: 'fact',
      itemId: 'fact-srs-1',
      quality: 4,
      sm2State: sm2,
    });
    assert.equal(srsUpsert.source, adapter.name);
    assert.ok(srsUpsert.item);
    assert.equal(srsUpsert.item.itemId, 'fact-srs-1');

    const srsList = await games.getDueSrsItems('dev-game-01', {
      itemType: 'fact',
      includeFuture: true,
      limit: 10,
    });
    assert.equal(srsList.source, adapter.name);
    assert.equal(srsList.items.length, 1);
    assert.equal(srsList.items[0].itemId, 'fact-srs-1');

    // 4. Duel room create + get + mutate
    const createdRoom = await games.createScrollaRoom({
      hostId: 'dev-game-01',
      hostName: 'Host',
      category: 'all',
      questionCount: 5,
      cardIds: ['c1', 'c2', 'c3', 'c4', 'c5'],
    });
    assert.equal(createdRoom.source, adapter.name);
    assert.ok(createdRoom.room.code);

    const fetchedRoom = await games.getScrollaRoom(createdRoom.room.code);
    assert.ok(fetchedRoom);
    assert.equal(fetchedRoom.room.hostId, 'dev-game-01');

    const mutated = await games.mutateScrollaRoom(createdRoom.room.code, (room) => ({
      next: { ...room, status: 'started' },
    }));
    assert.equal(mutated.ok, true);
    assert.equal(mutated.room?.status, 'started');

    // 5. Challenge create + get
    const challenge = await games.createChallenge({
      code: 'CHAL01',
      creatorNickname: 'Tester',
      creatorScore: 80,
      creatorCorrect: 4,
      totalQuestions: 5,
      questionIds: ['q1', 'q2', 'q3', 'q4', 'q5'],
      questionsSnapshot: [],
      category: 'science',
      lang: 'en',
      createdAt: new Date().toISOString(),
    });
    assert.equal(challenge.source, adapter.name);
    const loadedChallenge = await games.getChallengeByCode('CHAL01');
    assert.ok(loadedChallenge?.record);
    assert.equal(loadedChallenge.record.creatorScore, 80);
  });

  test(`[${adapter.name}] SocialRepository: mode & persistence contract`, () => {
    const { social } = adapter.create();
    assert.equal(social.mode, adapter.name);
    assert.equal(social.isPersistent(), adapter.name === 'postgres');
  });
}
