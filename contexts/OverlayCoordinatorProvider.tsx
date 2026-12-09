'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  acquireOverlayBlocker,
  createInitialOverlayState,
  getActiveBlockerCount,
  isOverlayChromeBlocked,
  releaseOverlayBlocker,
  type OverlayCoordinatorState,
} from '@/contexts/overlayCoordinatorCore';

export interface OverlayStateValue {
  chromeBlocked: boolean;
  activeBlockerCount: number;
}

export interface OverlayActionsValue {
  acquireChromeBlock: (token: string) => void;
  releaseChromeBlock: (token: string) => void;
  registerCardOverlayDismiss: (handler: () => void) => () => void;
  dismissAllCardOverlays: () => void;
}

const DEFAULT_OVERLAY_STATE: OverlayStateValue = {
  chromeBlocked: false,
  activeBlockerCount: 0,
};

const DEFAULT_OVERLAY_ACTIONS: OverlayActionsValue = {
  acquireChromeBlock: () => {},
  releaseChromeBlock: () => {},
  registerCardOverlayDismiss: () => () => {},
  dismissAllCardOverlays: () => {},
};

const OverlayStateContext = createContext<OverlayStateValue>(DEFAULT_OVERLAY_STATE);
const OverlayActionsContext = createContext<OverlayActionsValue>(DEFAULT_OVERLAY_ACTIONS);

export function OverlayCoordinatorProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<OverlayCoordinatorState>(createInitialOverlayState);
  const dismissHandlersRef = useRef<Set<() => void>>(new Set());

  const acquireChromeBlock = useCallback((token: string) => {
    setState((prev) => acquireOverlayBlocker(prev, token));
  }, []);

  const releaseChromeBlock = useCallback((token: string) => {
    setState((prev) => releaseOverlayBlocker(prev, token));
  }, []);

  const registerCardOverlayDismiss = useCallback((handler: () => void) => {
    dismissHandlersRef.current.add(handler);
    return () => {
      dismissHandlersRef.current.delete(handler);
    };
  }, []);

  const dismissAllCardOverlays = useCallback(() => {
    dismissHandlersRef.current.forEach((handler) => {
      try {
        handler();
      } catch {
        // Keep dismissing remaining overlays if one handler throws
      }
    });
  }, []);

  const stateValue = useMemo<OverlayStateValue>(
    () => ({
      chromeBlocked: isOverlayChromeBlocked(state),
      activeBlockerCount: getActiveBlockerCount(state),
    }),
    [state]
  );

  const actionsValue = useMemo<OverlayActionsValue>(
    () => ({
      acquireChromeBlock,
      releaseChromeBlock,
      registerCardOverlayDismiss,
      dismissAllCardOverlays,
    }),
    [acquireChromeBlock, releaseChromeBlock, registerCardOverlayDismiss, dismissAllCardOverlays]
  );

  return (
    <OverlayActionsContext.Provider value={actionsValue}>
      <OverlayStateContext.Provider value={stateValue}>
        {children}
      </OverlayStateContext.Provider>
    </OverlayActionsContext.Provider>
  );
}

export function useOverlayState(): OverlayStateValue {
  return useContext(OverlayStateContext);
}

export function useOverlayActions(): OverlayActionsValue {
  return useContext(OverlayActionsContext);
}

/**
 * Reference-counted chrome blocker for modals, sheets, and card flips.
 * Safely releases on deactivation or unmount without affecting other active overlays.
 */
export function useChromeBlock(active: boolean, tokenPrefix = 'overlay'): void {
  const reactId = useId();
  const { acquireChromeBlock, releaseChromeBlock } = useOverlayActions();
  const token = `${tokenPrefix}:${reactId}`;

  useEffect(() => {
    if (!active) return;
    acquireChromeBlock(token);
    return () => {
      releaseChromeBlock(token);
    };
  }, [active, token, acquireChromeBlock, releaseChromeBlock]);
}

/**
 * Registers a callback invoked whenever card-level overlays should close
 * (for example, when swiping to a new card or switching categories/tabs).
 */
export function useCardOverlayDismiss(onDismiss: () => void, active = true): void {
  const { registerCardOverlayDismiss } = useOverlayActions();
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    if (!active) return;
    return registerCardOverlayDismiss(() => {
      onDismissRef.current();
    });
  }, [active, registerCardOverlayDismiss]);
}
