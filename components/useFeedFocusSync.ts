'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

interface UseFeedFocusSyncOptions {
  containerRef: RefObject<HTMLElement | null>;
  activeIndex: number;
  enabled: boolean;
}

/**
 * Keeps keyboard focus synchronized with the active virtualized feed slide.
 * Only transfers focus when document.activeElement already resides inside the
 * feed container during a keyboard slide change, preventing focus from dropping
 * to document.body when out-of-window slides unmount while never stealing focus
 * from external controls or pointer scrolling.
 */
export function useFeedFocusSync({
  containerRef,
  activeIndex,
  enabled,
}: UseFeedFocusSyncOptions) {
  const pendingKeyboardFocusRef = useRef(false);

  const notifyKeyboardNavigation = useCallback(() => {
    const container = containerRef.current;
    if (!container || typeof document === 'undefined') {
      pendingKeyboardFocusRef.current = false;
      return;
    }
    const active = document.activeElement;
    pendingKeyboardFocusRef.current =
      active instanceof Node && container.contains(active);
  }, [containerRef]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const clearPending = () => {
      pendingKeyboardFocusRef.current = false;
    };
    container.addEventListener('pointerdown', clearPending, { passive: true });
    container.addEventListener('wheel', clearPending, { passive: true });
    return () => {
      container.removeEventListener('pointerdown', clearPending);
      container.removeEventListener('wheel', clearPending);
    };
  }, [containerRef]);

  useIsomorphicLayoutEffect(() => {
    if (!enabled) {
      pendingKeyboardFocusRef.current = false;
      return;
    }
    const container = containerRef.current;
    if (!container || typeof document === 'undefined') return;

    const activeEl = document.activeElement;
    const isFocusInFeed = activeEl instanceof Node && container.contains(activeEl);
    const shouldMoveFocus = pendingKeyboardFocusRef.current || isFocusInFeed;
    pendingKeyboardFocusRef.current = false;

    if (!shouldMoveFocus) return;

    const activeSlide = container.querySelector<HTMLElement>(
      `[data-slide-index="${activeIndex}"]`
    );
    if (!activeSlide) return;

    // If focus is already on or inside the active slide, preserve it.
    if (activeEl instanceof Node && activeSlide.contains(activeEl)) {
      return;
    }

    activeSlide.focus({ preventScroll: true });
  }, [activeIndex, containerRef, enabled]);

  return { notifyKeyboardNavigation };
}
