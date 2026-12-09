import assert from 'node:assert/strict';
import test from 'node:test';
import { registerTsAliasLoader } from './helpers/tsLoader.ts';

registerTsAliasLoader();

const { hashOtpCode, hashSessionToken, canonicalizeEmail, OTP_MAX_ATTEMPTS } = await import(
  '@/lib/auth/crypto'
);
const {
  verifyOtpChallengeStep,
  resolveOrCreateAccountStep,
  mergeGuestProgressStep,
  createAuthSessionStep,
} = await import('@/lib/auth/verifyOtpSteps');
const { createMemoryRepositories } = await import('@/lib/repositories/factory');

test('verifyOtpChallengeStep rejects missing or expired OTP', async () => {
  const { auth } = createMemoryRepositories({ isolated: true });
  const res = await verifyOtpChallengeStep(auth, {
    email: 'missing@example.com',
    code: '123456',
    lang: 'en',
  });
  assert.equal(res.ok, false);
  assert.equal(res.status, 400);
});

test('verifyOtpChallengeStep increments attempts on wrong code and locks out at max attempts', async () => {
  const { auth } = createMemoryRepositories({ isolated: true });
  const email = 'lockout@example.com';
  const canonical = canonicalizeEmail(email);

  await auth.createOtpChallenge({
    id: 'otp-1',
    email,
    canonicalEmail: canonical,
    codeHash: hashOtpCode(email, '654321'),
    expiresAt: new Date(Date.now() + 5 * 60_000),
    ipHash: 'iphash-1',
  });

  for (let i = 0; i < OTP_MAX_ATTEMPTS; i += 1) {
    const wrong = await verifyOtpChallengeStep(auth, {
      email,
      code: '000000',
      lang: 'en',
    });
    assert.equal(wrong.ok, false);
    assert.equal(wrong.status, 400);
  }

  // After max attempts, the OTP is consumed so even the right code is rejected
  const afterLockout = await verifyOtpChallengeStep(auth, {
    email,
    code: '654321',
    lang: 'en',
  });
  assert.equal(afterLockout.ok, false);
});

test('verifyOtpChallengeStep accepts valid code once and consumes it', async () => {
  const { auth } = createMemoryRepositories({ isolated: true });
  const email = 'valid@example.com';
  const canonical = canonicalizeEmail(email);

  await auth.createOtpChallenge({
    id: 'otp-2',
    email,
    canonicalEmail: canonical,
    codeHash: hashOtpCode(email, '246810'),
    expiresAt: new Date(Date.now() + 5 * 60_000),
    ipHash: 'iphash-2',
  });

  const first = await verifyOtpChallengeStep(auth, {
    email,
    code: '246810',
    lang: 'en',
  });
  assert.equal(first.ok, true);
  assert.equal(first.status, 200);

  // Replaying the same OTP must fail
  const replay = await verifyOtpChallengeStep(auth, {
    email,
    code: '246810',
    lang: 'en',
  });
  assert.equal(replay.ok, false);
  assert.equal(replay.status, 400);
});

test('resolveOrCreateAccountStep creates new account once and resolves existing on second call', async () => {
  const { auth } = createMemoryRepositories({ isolated: true });
  const first = await resolveOrCreateAccountStep(auth, { email: 'Explorer+tag@Gmail.com' });
  assert.equal(first.isNewAccount, true);
  assert.ok(first.user.id);

  const second = await resolveOrCreateAccountStep(auth, { email: 'explorer@gmail.com' });
  assert.equal(second.isNewAccount, false);
  assert.equal(second.user.id, first.user.id);
});

test('mergeGuestProgressStep merges guest progress into a new account and removes guest row', async () => {
  const { auth, progress } = createMemoryRepositories({ isolated: true });
  const guestId = 'guest-device-merge-001';

  await progress.upsertProgress({
    deviceId: guestId,
    username: 'Nova',
    streak: 3,
    seenIds: ['fact-1', 'fact-2'],
    favoriteIds: ['fact-1'],
    likedIds: ['fact-2'],
  });
  await progress.applyEventsBatch({
    deviceId: guestId,
    events: [
      { fact_slug: 'fact-1', event_type: 'view', metaJson: '{}' },
      { fact_slug: 'fact-2', event_type: 'save', metaJson: '{}' },
    ],
    knownSlugs: new Set(['fact-1', 'fact-2']),
    xpWeights: { view: 60, save: 60 },
    xpOnceTypes: new Set(['view', 'save']),
    maxXpPerBatch: 150,
    consumeXpBudgetFn: (_k, req) => req,
  });

  const { user, isNewAccount } = await resolveOrCreateAccountStep(auth, {
    email: 'nova@example.com',
  });
  assert.equal(isNewAccount, true);

  const mergeRes = await mergeGuestProgressStep(auth, progress, {
    user,
    isNewAccount,
    guestId,
    boundDeviceId: guestId,
  });

  assert.equal(mergeRes.needsMergeChoice, false);
  assert.equal(mergeRes.resetDeviceId, false);
  assert.equal(mergeRes.user.xp, 120);
  assert.ok(mergeRes.user.favoriteIds.includes('fact-1'));
  assert.ok(mergeRes.user.linkedDeviceIds.includes(guestId));
  assert.ok(mergeRes.user.guestMergedAt);
});

test('mergeGuestProgressStep requests merge choice when existing account and unlinked guest both have progress', async () => {
  const { auth, progress } = createMemoryRepositories({ isolated: true });
  const { user } = await resolveOrCreateAccountStep(auth, { email: 'existing@example.com' });

  // Give existing account progress
  const existingWithProgress = await progress.saveUserCanonicalProgress({
    ...user,
    xp: 300,
    streak: 5,
    favoriteIds: ['fact-existing'],
  });

  // Create a distinct unlinked guest device with progress
  const guestId = 'guest-device-conflict-002';
  await progress.upsertProgress({
    deviceId: guestId,
    username: 'Guest',
    streak: 2,
    favoriteIds: ['fact-guest'],
  });
  await progress.applyEventsBatch({
    deviceId: guestId,
    events: [{ fact_slug: 'fact-guest', event_type: 'save', metaJson: '{}' }],
    knownSlugs: new Set(['fact-guest']),
    xpWeights: { save: 90 },
    xpOnceTypes: new Set(['save']),
    maxXpPerBatch: 150,
    consumeXpBudgetFn: (_k, req) => req,
  });

  const mergeRes = await mergeGuestProgressStep(auth, progress, {
    user: existingWithProgress,
    isNewAccount: false,
    guestId,
    boundDeviceId: guestId,
  });

  assert.equal(mergeRes.needsMergeChoice, true);
  assert.ok(mergeRes.existingAccountSummary);
  assert.equal(mergeRes.existingAccountSummary.xp, 300);
  assert.ok(mergeRes.guestSummary);
  assert.equal(mergeRes.guestSummary.xp, 90);
});

test('mergeGuestProgressStep resets device when boundDeviceId mismatches guestId', async () => {
  const { auth, progress } = createMemoryRepositories({ isolated: true });
  const { user, isNewAccount } = await resolveOrCreateAccountStep(auth, {
    email: 'mismatch@example.com',
  });

  const res = await mergeGuestProgressStep(auth, progress, {
    user,
    isNewAccount,
    guestId: 'device-a-123456',
    boundDeviceId: 'device-b-999999',
  });

  assert.equal(res.replaceLocal, true);
  assert.equal(res.resetDeviceId, true);
  assert.equal(res.needsMergeChoice, false);
});

test('createAuthSessionStep persists hashed session token resolvable by auth repository', async () => {
  const { auth } = createMemoryRepositories({ isolated: true });
  const { user } = await resolveOrCreateAccountStep(auth, { email: 'session@example.com' });

  const { sessionToken, expiresAt } = await createAuthSessionStep(auth, { userId: user.id });
  assert.ok(sessionToken.length >= 32);
  assert.ok(expiresAt.getTime() > Date.now());

  const resolved = await auth.findUserBySessionTokenHash(hashSessionToken(sessionToken));
  assert.ok(resolved);
  assert.equal(resolved.id, user.id);
});
