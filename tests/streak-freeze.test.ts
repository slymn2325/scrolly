import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_STREAK_FREEZES,
  applyActivityStreakWithFreezes,
  applyFreezeAwards,
  computeStreakFromDates,
  getXpUntilNextFreeze,
  resolveStreakOnLoad,
} from '../utils/streakFreeze.ts';

test('5-day streak with 1 freeze survives one missed local calendar day and is idempotent on reload', () => {
  const firstLoad = resolveStreakOnLoad({
    streakDays: 5,
    lastActiveDate: '2026-12-07',
    today: '2026-12-09',
    hasRealActivity: true,
    streakFreezes: 1,
    frozenDates: [],
    lastFreezeUsedDate: '',
  });

  assert.equal(firstLoad.streakDays, 5);
  assert.equal(firstLoad.streakFreezes, 0);
  assert.deepEqual(firstLoad.frozenDates, ['2026-12-08']);
  assert.equal(firstLoad.lastFreezeUsedDate, '2026-12-08');
  assert.equal(firstLoad.freezeConsumed, true);

  // Reloading on the same day before earning XP must keep the saved streak without double-consuming
  const secondLoad = resolveStreakOnLoad({
    streakDays: firstLoad.streakDays,
    lastActiveDate: '2026-12-07',
    today: '2026-12-09',
    hasRealActivity: true,
    streakFreezes: firstLoad.streakFreezes,
    frozenDates: firstLoad.frozenDates,
    lastFreezeUsedDate: firstLoad.lastFreezeUsedDate,
  });

  assert.equal(secondLoad.streakDays, 5);
  assert.equal(secondLoad.streakFreezes, 0);
  assert.deepEqual(secondLoad.frozenDates, ['2026-12-08']);
  assert.equal(secondLoad.freezeConsumed, false);

  // Earning XP later today advances streak to 6
  const afterActivity = applyActivityStreakWithFreezes({
    streakDays: secondLoad.streakDays,
    lastActiveDate: '2026-12-07',
    today: '2026-12-09',
    streakFreezes: secondLoad.streakFreezes,
    frozenDates: secondLoad.frozenDates,
    lastFreezeUsedDate: secondLoad.lastFreezeUsedDate,
  });

  assert.equal(afterActivity.streakDays, 6);
  assert.equal(afterActivity.lastActiveDate, '2026-12-09');
  assert.equal(afterActivity.streakFreezes, 0);
  assert.deepEqual(afterActivity.frozenDates, ['2026-12-08']);
});

test('0 freezes with one missed day resets cleanly to 0 on load and restarts at 1 on next XP action', () => {
  const onLoad = resolveStreakOnLoad({
    streakDays: 5,
    lastActiveDate: '2026-12-07',
    today: '2026-12-09',
    hasRealActivity: true,
    streakFreezes: 0,
    frozenDates: [],
    lastFreezeUsedDate: '',
  });

  assert.equal(onLoad.streakDays, 0);
  assert.equal(onLoad.streakFreezes, 0);
  assert.deepEqual(onLoad.frozenDates, []);
  assert.equal(onLoad.freezeConsumed, false);

  const nextAction = applyActivityStreakWithFreezes({
    streakDays: onLoad.streakDays,
    lastActiveDate: '2026-12-07',
    today: '2026-12-09',
    streakFreezes: onLoad.streakFreezes,
    frozenDates: onLoad.frozenDates,
    lastFreezeUsedDate: onLoad.lastFreezeUsedDate,
  });

  assert.equal(nextAction.streakDays, 1);
  assert.equal(nextAction.lastActiveDate, '2026-12-09');
});

test('2 freezes cover at most 2 consecutive missed days; 3 missed days resets streak', () => {
  const twoMissed = resolveStreakOnLoad({
    streakDays: 7,
    lastActiveDate: '2026-12-06',
    today: '2026-12-09',
    hasRealActivity: true,
    streakFreezes: 2,
    frozenDates: [],
    lastFreezeUsedDate: '',
  });

  assert.equal(twoMissed.streakDays, 7);
  assert.equal(twoMissed.streakFreezes, 0);
  assert.deepEqual(twoMissed.frozenDates, ['2026-12-07', '2026-12-08']);
  assert.equal(twoMissed.lastFreezeUsedDate, '2026-12-08');

  const threeMissed = resolveStreakOnLoad({
    streakDays: 7,
    lastActiveDate: '2026-12-05',
    today: '2026-12-09',
    hasRealActivity: true,
    streakFreezes: 2,
    frozenDates: [],
    lastFreezeUsedDate: '',
  });

  assert.equal(threeMissed.streakDays, 0);
  assert.equal(threeMissed.streakFreezes, 2);
});

test('automatic Streak Freeze awards trigger at 3-day streak and every 200 XP, capped at 2', () => {
  const streakMilestone = applyFreezeAwards({
    prevStreak: 2,
    nextStreak: 3,
    nextXp: 80,
    streakFreezes: 0,
    lastFreezeEarnedAtXp: 0,
  });
  assert.equal(streakMilestone.streakFreezes, 1);
  assert.equal(streakMilestone.earnedCount, 1);

  const xpMilestone = applyFreezeAwards({
    prevStreak: 3,
    nextStreak: 3,
    nextXp: 215,
    streakFreezes: 1,
    lastFreezeEarnedAtXp: 0,
  });
  assert.equal(xpMilestone.streakFreezes, MAX_STREAK_FREEZES);
  assert.equal(xpMilestone.lastFreezeEarnedAtXp, 200);
  assert.equal(xpMilestone.earnedCount, 1);

  // Capped at 2 even when earning another 200 XP
  const capped = applyFreezeAwards({
    prevStreak: 4,
    nextStreak: 5,
    nextXp: 450,
    streakFreezes: 2,
    lastFreezeEarnedAtXp: 200,
  });
  assert.equal(capped.streakFreezes, MAX_STREAK_FREEZES);
  assert.equal(capped.lastFreezeEarnedAtXp, 400);
  assert.equal(capped.earnedCount, 0);

  assert.equal(getXpUntilNextFreeze(1, 280, 200), 120);
  assert.equal(getXpUntilNextFreeze(2, 280, 200), 0);
});

test('computeStreakFromDates bridges frozen dates without breaking Daily Triple streak', () => {
  const played = ['2026-12-09', '2026-12-07', '2026-12-06', '2026-12-05', '2026-12-04'];
  // Without frozen date, streak stops at 1
  assert.equal(computeStreakFromDates(played, '2026-12-09'), 1);
  // With 2026-12-08 frozen, streak bridges cleanly to 5
  assert.equal(computeStreakFromDates(played, '2026-12-09', ['2026-12-08']), 5);
  // Before playing today, yesterday frozen bridges back to Dec 7 (4 days)
  assert.equal(
    computeStreakFromDates(['2026-12-07', '2026-12-06', '2026-12-05', '2026-12-04'], '2026-12-09', ['2026-12-08']),
    4
  );
});
