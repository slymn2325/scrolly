import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  computeSm2NextState,
  gradeToQuality,
  isSrsItemDue,
  normalizeSrsItemType,
  SRS_INTERVAL_LADDER,
} from '../lib/srs.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('computeSm2NextState follows canonical 1 -> 3 -> 7 -> 21 ladder and mature growth', () => {
  const baseTime = new Date('2026-06-01T12:00:00.000Z');
  let state = computeSm2NextState({ itemType: 'fact', itemId: 'fact-1' }, 'good', baseTime);
  assert.equal(state.itemType, 'fact');
  assert.equal(state.repetitions, 1);
  assert.equal(state.intervalDays, SRS_INTERVAL_LADDER[0]);
  assert.equal(state.easeFactor, 2.5);
  assert.equal(state.nextReviewAt, '2026-06-02T12:00:00.000Z');

  state = computeSm2NextState(state, 'good', baseTime);
  assert.equal(state.repetitions, 2);
  assert.equal(state.intervalDays, SRS_INTERVAL_LADDER[1]);
  assert.equal(state.nextReviewAt, '2026-06-04T12:00:00.000Z');

  state = computeSm2NextState(state, 'good', baseTime);
  assert.equal(state.repetitions, 3);
  assert.equal(state.intervalDays, SRS_INTERVAL_LADDER[2]);
  assert.equal(state.nextReviewAt, '2026-06-08T12:00:00.000Z');

  state = computeSm2NextState(state, 'good', baseTime);
  assert.equal(state.repetitions, 4);
  assert.equal(state.intervalDays, SRS_INTERVAL_LADDER[3]);
  assert.equal(state.nextReviewAt, '2026-06-22T12:00:00.000Z');

  // Mature card multiplies previous interval by updated ease factor
  state = computeSm2NextState(state, 'easy', baseTime);
  assert.equal(state.repetitions, 5);
  assert.equal(state.easeFactor, 2.6);
  assert.equal(state.intervalDays, Math.round(21 * 2.6));
});

test('computeSm2NextState resets repetitions and schedules 1d on Again grade', () => {
  const baseTime = new Date('2026-06-01T12:00:00.000Z');
  const mature = {
    itemType: 'vocab' as const,
    itemId: 'vocab-ephemeral',
    easeFactor: 2.5,
    intervalDays: 21,
    repetitions: 4,
    nextReviewAt: baseTime.toISOString(),
    lastReviewedAt: null,
  };

  const failed = computeSm2NextState(mature, 'again', baseTime);
  assert.equal(failed.repetitions, 0);
  assert.equal(failed.intervalDays, 1);
  assert.equal(failed.nextReviewAt, '2026-06-02T12:00:00.000Z');
  assert.ok(failed.easeFactor < mature.easeFactor);
  assert.ok(failed.easeFactor >= 1.3);
});

test('normalizeSrsItemType normalizes vocabulary variants to vocab and defaults to fact', () => {
  assert.equal(normalizeSrsItemType('vocab'), 'vocab');
  assert.equal(normalizeSrsItemType('vocabulary'), 'vocab');
  assert.equal(normalizeSrsItemType('WORD'), 'vocab');
  assert.equal(normalizeSrsItemType('fact'), 'fact');
  assert.equal(normalizeSrsItemType(''), 'fact');
  assert.equal(normalizeSrsItemType(undefined), 'fact');
});

test('gradeToQuality maps all 4 review grades consistently', () => {
  assert.equal(gradeToQuality('again'), 1);
  assert.equal(gradeToQuality('hard'), 3);
  assert.equal(gradeToQuality('good'), 4);
  assert.equal(gradeToQuality('easy'), 5);
});

test('isSrsItemDue detects due vs future cards accurately', () => {
  const now = new Date('2026-06-01T12:00:00.000Z');
  assert.equal(isSrsItemDue({ nextReviewAt: '2026-06-01T11:59:59.000Z' }, now), true);
  assert.equal(isSrsItemDue({ nextReviewAt: '2026-06-01T12:00:00.000Z' }, now), true);
  assert.equal(isSrsItemDue({ nextReviewAt: '2026-06-01T12:00:01.000Z' }, now), false);
});

test('no duplicate SM-2 formulas or secondary UPDATE overwrite remain in client/server modules', () => {
  const clilSource = fs.readFileSync(path.join(root, 'components/ClilWordDrawer.tsx'), 'utf8');
  assert.ok(
    clilSource.includes('recordSrsReviewAndSync'),
    'ClilWordDrawer.tsx must delegate to recordSrsReviewAndSync'
  );
  assert.equal(
    clilSource.includes('slice(0, 250)'),
    false,
    'ClilWordDrawer.tsx must not maintain a diverging 250-item localStorage cap'
  );

  const dbSource = fs.readFileSync(path.join(root, 'lib/db.ts'), 'utf8');
  assert.ok(
    dbSource.includes('computeSm2NextState'),
    'lib/db.ts must use canonical computeSm2NextState'
  );
  assert.ok(
    dbSource.includes('normalizeSrsItemType'),
    'lib/db.ts must normalize itemType with normalizeSrsItemType'
  );
  assert.equal(
    dbSource.includes('else if (reps === 1) interval = 6'),
    false,
    'lib/db.ts must not contain legacy 1-6 SM-2 ladder'
  );

  const routeSource = fs.readFileSync(path.join(root, 'app/api/srs/route.ts'), 'utf8');
  assert.equal(
    routeSource.includes('UPDATE user_srs_queue'),
    false,
    'app/api/srs/route.ts must not perform a secondary UPDATE overwrite'
  );
});
