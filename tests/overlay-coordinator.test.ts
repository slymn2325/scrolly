import assert from 'node:assert/strict';
import test from 'node:test';
import {
  acquireOverlayBlocker,
  createInitialOverlayState,
  getActiveBlockerCount,
  isOverlayChromeBlocked,
  releaseOverlayBlocker,
} from '../contexts/overlayCoordinatorCore.ts';

test('stacked overlays remain chrome-blocked until the final blocker releases', () => {
  let state = createInitialOverlayState();
  assert.equal(isOverlayChromeBlocked(state), false);
  assert.equal(getActiveBlockerCount(state), 0);

  // Open first overlay (e.g., NotificationsSheet)
  state = acquireOverlayBlocker(state, 'notifications-sheet-1');
  assert.equal(isOverlayChromeBlocked(state), true);
  assert.equal(getActiveBlockerCount(state), 1);

  // Open second overlay on top (e.g., LazyAuthPrompt)
  state = acquireOverlayBlocker(state, 'lazy-auth-prompt-1');
  assert.equal(isOverlayChromeBlocked(state), true);
  assert.equal(getActiveBlockerCount(state), 2);

  // Close first overlay while second is still open -> must stay blocked!
  state = releaseOverlayBlocker(state, 'notifications-sheet-1');
  assert.equal(isOverlayChromeBlocked(state), true);
  assert.equal(getActiveBlockerCount(state), 1);

  // Close second overlay -> now unblocked
  state = releaseOverlayBlocker(state, 'lazy-auth-prompt-1');
  assert.equal(isOverlayChromeBlocked(state), false);
  assert.equal(getActiveBlockerCount(state), 0);
});

test('acquiring an already-active blocker token is idempotent and returns same reference', () => {
  const s0 = createInitialOverlayState();
  const s1 = acquireOverlayBlocker(s0, 'story-share-modal-1');
  const s2 = acquireOverlayBlocker(s1, 'story-share-modal-1');

  assert.equal(s2, s1);
  assert.equal(getActiveBlockerCount(s2), 1);
  assert.equal(isOverlayChromeBlocked(s2), true);
});

test('releasing an inactive or empty blocker token is a no-op', () => {
  const s0 = createInitialOverlayState();
  assert.equal(releaseOverlayBlocker(s0, 'nonexistent'), s0);
  assert.equal(acquireOverlayBlocker(s0, ''), s0);

  const s1 = acquireOverlayBlocker(s0, 'fact-slide-clil-1');
  const s2 = releaseOverlayBlocker(s1, 'other-token');
  assert.equal(s2, s1);
  assert.equal(isOverlayChromeBlocked(s2), true);

  const s3 = releaseOverlayBlocker(s2, 'fact-slide-clil-1');
  assert.equal(isOverlayChromeBlocked(s3), false);
  // Double-release is safe
  assert.equal(releaseOverlayBlocker(s3, 'fact-slide-clil-1'), s3);
});
