export interface OverlayCoordinatorState {
  activeBlockers: ReadonlySet<string>;
}

export function createInitialOverlayState(): OverlayCoordinatorState {
  return {
    activeBlockers: new Set<string>(),
  };
}

export function acquireOverlayBlocker(
  state: OverlayCoordinatorState,
  token: string
): OverlayCoordinatorState {
  if (!token || state.activeBlockers.has(token)) {
    return state;
  }
  const next = new Set(state.activeBlockers);
  next.add(token);
  return { activeBlockers: next };
}

export function releaseOverlayBlocker(
  state: OverlayCoordinatorState,
  token: string
): OverlayCoordinatorState {
  if (!token || !state.activeBlockers.has(token)) {
    return state;
  }
  const next = new Set(state.activeBlockers);
  next.delete(token);
  return { activeBlockers: next };
}

export function getActiveBlockerCount(state: OverlayCoordinatorState): number {
  return state.activeBlockers.size;
}

export function isOverlayChromeBlocked(state: OverlayCoordinatorState): boolean {
  return state.activeBlockers.size > 0;
}
