'use client';

import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const SKIP_INERT_TAGS = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'LINK', 'META']);

interface OverlayEntry {
  panelRef: RefObject<HTMLDivElement | null>;
  layerRef: RefObject<HTMLDivElement | null>;
}

interface InertRecord {
  count: number;
  hadInert: boolean;
  prevAriaHidden: string | null;
}

const overlayStack: OverlayEntry[] = [];
const inertRecords = new WeakMap<HTMLElement, InertRecord>();

function isTopMost(entry: OverlayEntry): boolean {
  return overlayStack.length > 0 && overlayStack[overlayStack.length - 1] === entry;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const candidates = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return candidates.filter((el) => {
    if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') return false;
    if (el.closest('[inert], [hidden]')) return false;
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
    }
    return true;
  });
}

function acquireInert(node: HTMLElement): void {
  const existing = inertRecords.get(node);
  if (existing) {
    existing.count += 1;
    return;
  }
  const hadInert = node.hasAttribute('inert');
  const prevAriaHidden = node.getAttribute('aria-hidden');
  inertRecords.set(node, { count: 1, hadInert, prevAriaHidden });
  if (!hadInert) {
    node.setAttribute('inert', '');
  }
  node.setAttribute('aria-hidden', 'true');
}

function releaseInert(node: HTMLElement): void {
  const existing = inertRecords.get(node);
  if (!existing) return;
  existing.count -= 1;
  if (existing.count > 0) return;
  inertRecords.delete(node);
  if (!existing.hadInert) {
    node.removeAttribute('inert');
  }
  if (existing.prevAriaHidden === null) {
    node.removeAttribute('aria-hidden');
  } else {
    node.setAttribute('aria-hidden', existing.prevAriaHidden);
  }
}

/** Testing helper to inspect active overlay stack depth. */
export function getActiveModalStackDepth(): number {
  return overlayStack.length;
}

export interface UseModalSurfaceOptions {
  /** Whether Escape key dismissal is allowed (defaults to true). */
  dismissible?: boolean;
  /** Optional element ref to focus when the modal opens instead of panelRef. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Whether to restore focus to the previously focused element on close (defaults to true). */
  restoreFocus?: boolean;
}

/**
 * Shared accessible modal surface hook providing:
 * - Module-level overlay stack (only the top-most overlay handles Escape, Tab trap, and focusin recapture)
 * - Reference-counted `inert` and `aria-hidden="true"` on sibling `document.body` elements
 * - Initial focus management and safe focus restoration when closing or handing off to another modal
 */
export function useModalSurface(
  open: boolean,
  onClose: () => void,
  options: UseModalSurfaceOptions = {},
) {
  const { dismissible = true, initialFocusRef, restoreFocus = true } = options;
  const panelRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const dismissibleRef = useRef(dismissible);
  const initialFocusRefHolder = useRef(initialFocusRef);
  const restoreFocusRef = useRef(restoreFocus);

  onCloseRef.current = onClose;
  dismissibleRef.current = dismissible;
  initialFocusRefHolder.current = initialFocusRef;
  restoreFocusRef.current = restoreFocus;

  useEffect(() => {
    if (!open || typeof document === 'undefined') return;

    const entry: OverlayEntry = { panelRef, layerRef };
    overlayStack.push(entry);

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const lockedNodes: HTMLElement[] = [];
    const layer = layerRef.current;
    if (layer) {
      Array.from(document.body.children).forEach((node) => {
        if (!(node instanceof HTMLElement)) return;
        if (SKIP_INERT_TAGS.has(node.tagName)) return;
        if (node === layer || node.contains(layer)) return;
        acquireInert(node);
        lockedNodes.push(node);
      });
    }

    const panel = panelRef.current;
    const targetToFocus = initialFocusRefHolder.current?.current ?? panel;
    targetToFocus?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (!isTopMost(entry)) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (dismissibleRef.current) {
          onCloseRef.current();
        }
        return;
      }

      if (event.key !== 'Tab') return;
      const activePanel = panelRef.current;
      if (!activePanel) return;

      const focusable = getFocusableElements(activePanel);
      if (focusable.length === 0) {
        event.preventDefault();
        activePanel.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;

      if (!(active instanceof Node) || !activePanel.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }

      if (event.shiftKey && (active === first || active === activePanel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    const onFocusIn = (event: FocusEvent) => {
      if (!isTopMost(entry)) return;
      const activePanel = panelRef.current;
      if (!activePanel) return;
      if (event.target instanceof Node && activePanel.contains(event.target)) return;
      activePanel.focus();
    };

    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('focusin', onFocusIn);

    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('focusin', onFocusIn);

      const idx = overlayStack.lastIndexOf(entry);
      if (idx !== -1) {
        overlayStack.splice(idx, 1);
      }

      // Release inert before restoring focus so underlying surfaces become focusable again.
      lockedNodes.forEach(releaseInert);

      if (!restoreFocusRef.current) return;

      const nextTop = overlayStack.length > 0 ? overlayStack[overlayStack.length - 1] : null;
      const nextTopPanel = nextTop?.panelRef.current ?? null;
      const activeEl = document.activeElement;

      if (nextTopPanel) {
        if (
          previouslyFocused &&
          previouslyFocused.isConnected &&
          nextTopPanel.contains(previouslyFocused)
        ) {
          previouslyFocused.focus();
        } else if (!(activeEl instanceof Node) || !nextTopPanel.contains(activeEl)) {
          nextTopPanel.focus();
        }
        return;
      }

      const focusStillInsideOrBody =
        activeEl === document.body ||
        activeEl === null ||
        (panel !== null && activeEl instanceof Node && panel.contains(activeEl));

      if (focusStillInsideOrBody && previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, [open]);

  return { panelRef, layerRef };
}
