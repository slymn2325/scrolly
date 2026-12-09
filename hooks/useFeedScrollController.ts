'use client';

import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type {
  FeedRenderSlideItem,
  FeedSlideItem,
  TikTokFeedHandle,
  VocabLevelFilter,
} from '@/components/TikTokFeed';
import {
  preloadFactCardMedia,
  preloadVocabCardMedia,
} from '@/components/TikTokFactSlide';
import type { CategoryFilter } from '@/i18n/translations';
import type { FactCard } from '@/types/fact';
import { markFactSeenInStorage } from '@/utils/seenFacts';

const GESTURE_LOCK_MS = 450;
const WHEEL_THRESHOLD_PX = 50;

function normalizeWheelDelta(event: WheelEvent): number {
  if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) return event.deltaY * WHEEL_THRESHOLD_PX;
  if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) {
    return Math.sign(event.deltaY) * WHEEL_THRESHOLD_PX;
  }
  return event.deltaY;
}

const isBlockingOverlayDomOpen = (): boolean =>
  typeof document !== 'undefined' &&
  Boolean(
    document.querySelector(
      '[aria-modal="true"], [data-testid="desktop-category-drawer"], [data-testid="category-drawer"], [role="menu"]'
    )
  );

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export interface UseFeedScrollControllerOptions {
  ref: React.ForwardedRef<TikTokFeedHandle>;
  slides: FeedRenderSlideItem[];
  activeCategory: CategoryFilter;
  vocabLevelFilter: VocabLevelFilter;
  initialSlideIndex: number;
  isExploreVisible: boolean;
  overlayLocked: boolean;
  suppressUrlSync: boolean;
  onBeforeSlideNavigate?: () => void;
  onSlideIndexChange?: (slideIndex: number) => void;
  onActiveSlideChange?: (slide: FeedSlideItem | null) => void;
  onMarkFactSeen?: (fact: FactCard) => void;
}

export function useFeedScrollController({
  ref,
  slides,
  activeCategory,
  vocabLevelFilter,
  initialSlideIndex,
  isExploreVisible,
  overlayLocked,
  suppressUrlSync,
  onBeforeSlideNavigate,
  onSlideIndexChange,
  onActiveSlideChange,
  onMarkFactSeen,
}: UseFeedScrollControllerOptions) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const safeInitialIndex = Math.max(0, initialSlideIndex);
  const activeIndexRef = useRef<number>(safeInitialIndex);
  const prevSafeInitialIndexRef = useRef<number>(safeInitialIndex);
  const hasRestoredInitialScrollRef = useRef<boolean>(false);
  const prevTrackedSlideIdxRef = useRef<number | null>(null);
  const lastProgrammaticStepRef = useRef<{ index: number; at: number } | null>(null);
  const programmaticTargetRef = useRef<{ index: number; until: number } | null>(null);
  const snapVerifyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const snapScrollEndCleanupRef = useRef<(() => void) | null>(null);
  const prevCategoryRef = useRef<CategoryFilter>(activeCategory);
  const gestureLockUntilRef = useRef<number>(0);
  const wheelAccumRef = useRef<number>(0);
  const wheelAccumAtRef = useRef<number>(0);
  const scrollAnimRef = useRef<{ raf: number; velocity: number } | null>(null);
  const touchDrawerRef = useRef<{
    startX: number;
    startY: number;
    startScrollTop: number;
    insideSheet: boolean;
    closedDuringGesture: boolean;
    lockedVertical: boolean;
  } | null>(null);

  const onSlideIndexChangeRef = useRef(onSlideIndexChange);
  onSlideIndexChangeRef.current = onSlideIndexChange;
  const onActiveSlideChangeRef = useRef(onActiveSlideChange);
  onActiveSlideChangeRef.current = onActiveSlideChange;
  const onMarkFactSeenRef = useRef(onMarkFactSeen);
  onMarkFactSeenRef.current = onMarkFactSeen;
  const isExploreVisibleRef = useRef(isExploreVisible);
  isExploreVisibleRef.current = isExploreVisible;
  const suppressUrlSyncRef = useRef(suppressUrlSync);
  suppressUrlSyncRef.current = suppressUrlSync;
  const onBeforeSlideNavigateRef = useRef(onBeforeSlideNavigate);
  onBeforeSlideNavigateRef.current = onBeforeSlideNavigate;
  const overlayLockedRef = useRef(overlayLocked);
  overlayLockedRef.current = overlayLocked;

  const slidesRef = useRef<FeedSlideItem[]>(slides);
  slidesRef.current = slides;

  const [activeIndex, setActiveIndex] = useState<number>(safeInitialIndex);
  const [hudTraveling, setHudTraveling] = useState(false);

  // Restore exact scrollTop when returning or resolving deep-linked ?vocab= / ?slide index
  useIsomorphicLayoutEffect(() => {
    const initialChanged = prevSafeInitialIndexRef.current !== safeInitialIndex;
    prevSafeInitialIndexRef.current = safeInitialIndex;
    if (
      hasRestoredInitialScrollRef.current &&
      !(initialChanged && safeInitialIndex > 0 && activeIndexRef.current === 0)
    ) {
      return;
    }
    const container = scrollRef.current;
    if (!container || slides.length === 0) return;
    hasRestoredInitialScrollRef.current = true;
    const clamped = Math.max(0, Math.min(safeInitialIndex, slides.length - 1));
    if (clamped > 0) {
      activeIndexRef.current = clamped;
      prevTrackedSlideIdxRef.current = clamped;
      setActiveIndex(clamped);
      const targetNode = container.querySelector<HTMLElement>(`[data-slide-index="${clamped}"]`);
      const slideHeight = container.clientHeight || window.innerHeight;
      const targetTop = targetNode ? targetNode.offsetTop : clamped * slideHeight;
      const prevBehavior = container.style.scrollBehavior;
      container.style.scrollBehavior = 'auto';
      container.scrollTop = targetTop;
      container.style.scrollBehavior = prevBehavior;
    }
  }, [safeInitialIndex, slides.length]);

  // Preserve active slide scrollTop when returning from full-page subviews
  useIsomorphicLayoutEffect(() => {
    if (!isExploreVisible) return;
    const container = scrollRef.current;
    if (!container || slides.length === 0) return;
    const currentIdx = Math.max(0, Math.min(activeIndexRef.current, slides.length - 1));
    if (currentIdx === 0) return;
    const targetNode = container.querySelector<HTMLElement>(`[data-slide-index="${currentIdx}"]`);
    const slideHeight = container.clientHeight || window.innerHeight;
    const targetTop = targetNode ? targetNode.offsetTop : currentIdx * slideHeight;
    if (Math.abs(container.scrollTop - targetTop) > 12) {
      const prevBehavior = container.style.scrollBehavior;
      container.style.scrollBehavior = 'auto';
      container.scrollTop = targetTop;
      container.style.scrollBehavior = prevBehavior;
    }
  }, [isExploreVisible, slides.length]);

  // Mark swiped-past fact cards as seen immediately
  useEffect(() => {
    const prevIdx = prevTrackedSlideIdxRef.current;
    prevTrackedSlideIdxRef.current = activeIndex;
    if (prevIdx !== null && prevIdx !== activeIndex) {
      const prevSlide = slides[prevIdx];
      if (prevSlide?.type === 'fact') {
        markFactSeenInStorage(prevSlide.fact);
        onMarkFactSeenRef.current?.(prevSlide.fact);
      }
    }
  }, [activeIndex, slides]);

  const syncSlideUrl = useCallback(
    (settledIdx: number) => {
      if (
        !isExploreVisibleRef.current ||
        suppressUrlSyncRef.current ||
        typeof window === 'undefined'
      ) {
        return;
      }
      try {
        const currentUrl = new URL(window.location.href);
        const before = `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`;

        if (activeCategory === 'all') {
          currentUrl.searchParams.delete('category');
        } else {
          currentUrl.searchParams.set('category', activeCategory);
        }

        const settledSlide = slides[settledIdx];
        if (settledSlide?.type === 'fact') {
          currentUrl.searchParams.delete('vocab');
          currentUrl.searchParams.delete('level');
          currentUrl.searchParams.delete('fact');
        } else if (settledSlide?.type === 'vocabulary') {
          currentUrl.searchParams.delete('fact');
          currentUrl.searchParams.set('vocab', settledSlide.card.id);
          if (vocabLevelFilter === 'all') {
            currentUrl.searchParams.delete('level');
          } else {
            currentUrl.searchParams.set('level', vocabLevelFilter);
          }
        } else {
          currentUrl.searchParams.delete('fact');
          currentUrl.searchParams.delete('vocab');
          currentUrl.searchParams.delete('level');
        }

        const after = `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`;
        if (after !== before) {
          window.history.replaceState(window.history.state, '', after);
        }
      } catch {
        // Ignore history API errors in restricted webviews
      }
    },
    [activeCategory, slides, vocabLevelFilter]
  );

  const scheduleSlideSettle = useCallback(
    (settledIdx: number) => {
      if (settleTimerRef.current) {
        clearTimeout(settleTimerRef.current);
      }
      settleTimerRef.current = setTimeout(() => {
        settleTimerRef.current = null;
        onSlideIndexChangeRef.current?.(settledIdx);
        syncSlideUrl(settledIdx);
      }, 150);
    },
    [syncSlideUrl]
  );

  // Reset scroll position on category change or clamp if deck shrinks
  useEffect(() => {
    const categoryChanged = prevCategoryRef.current !== activeCategory;
    prevCategoryRef.current = activeCategory;

    if (categoryChanged) {
      activeIndexRef.current = 0;
      prevTrackedSlideIdxRef.current = 0;
      lastProgrammaticStepRef.current = null;
      setActiveIndex(0);
      const container = scrollRef.current;
      if (container) {
        container.scrollTo({ top: 0, behavior: 'auto' });
      }
      syncSlideUrl(0);
      return;
    }

    if (slides.length > 0 && activeIndexRef.current >= slides.length) {
      const clamped = slides.length - 1;
      activeIndexRef.current = clamped;
      setActiveIndex(clamped);
    }
  }, [activeCategory, slides.length, syncSlideUrl]);

  // IntersectionObserver for active slide detection
  useEffect(() => {
    const container = scrollRef.current;
    if (!container || slides.length === 0) return;

    const slideNodes = Array.from(container.querySelectorAll<HTMLElement>('[data-slide-index]'));
    if (slideNodes.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        let bestIdx: number | null = null;
        let bestRatio = 0;

        for (const entry of entries) {
          if (
            entry.isIntersecting &&
            entry.intersectionRatio >= 0.55 &&
            entry.intersectionRatio >= bestRatio
          ) {
            const parsed = Number((entry.target as HTMLElement).dataset.slideIndex);
            if (Number.isFinite(parsed)) {
              bestIdx = parsed;
              bestRatio = entry.intersectionRatio;
            }
          }
        }

        if (bestIdx === null) return;
        const pendingTarget = programmaticTargetRef.current;
        if (pendingTarget && Date.now() < pendingTarget.until) {
          if (bestIdx !== pendingTarget.index) return;
          programmaticTargetRef.current = null;
        }
        const settledIdx = bestIdx;
        activeIndexRef.current = settledIdx;
        setActiveIndex((prev) => (prev === settledIdx ? prev : settledIdx));
        scheduleSlideSettle(settledIdx);
      },
      {
        root: container,
        threshold: [0.55, 0.75],
      }
    );

    slideNodes.forEach((node) => observer.observe(node));

    return () => {
      observer.disconnect();
      if (settleTimerRef.current) {
        clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
    };
  }, [slides, scheduleSlideSettle]);

  const getStepAnchorIndex = useCallback(() => {
    const recent = lastProgrammaticStepRef.current;
    if (recent && Date.now() - recent.at < GESTURE_LOCK_MS + 70) {
      return recent.index;
    }
    return activeIndexRef.current;
  }, []);

  const getSlideScrollTop = useCallback((container: HTMLElement, index: number): number => {
    const targetNode = container.querySelector<HTMLElement>(`[data-slide-index="${index}"]`);
    if (targetNode) {
      return targetNode.offsetTop;
    }
    return index * (container.clientHeight || window.innerHeight || 1);
  }, []);

  const findNearestSlideIndex = useCallback((container: HTMLElement): number => {
    const count = slidesRef.current.length;
    if (count === 0) return 0;
    const scrollTop = container.scrollTop;
    const nodes = container.querySelectorAll<HTMLElement>('[data-slide-index]');
    if (nodes.length > 0) {
      let bestIdx = -1;
      let bestDist = Infinity;
      nodes.forEach((node) => {
        const parsed = Number(node.dataset.slideIndex);
        if (!Number.isFinite(parsed)) return;
        const dist = Math.abs(node.offsetTop - scrollTop);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = parsed;
        }
      });
      if (bestIdx >= 0) {
        return Math.max(0, Math.min(count - 1, bestIdx));
      }
    }
    const height = container.clientHeight || 1;
    return Math.max(0, Math.min(count - 1, Math.round(scrollTop / height)));
  }, []);

  const clearProgrammaticScrollSync = useCallback(() => {
    if (snapVerifyTimerRef.current) {
      clearTimeout(snapVerifyTimerRef.current);
      snapVerifyTimerRef.current = null;
    }
    if (snapScrollEndCleanupRef.current) {
      snapScrollEndCleanupRef.current();
      snapScrollEndCleanupRef.current = null;
    }
  }, []);

  const scrollToSlide = useCallback(
    (targetIndex: number) => {
      onBeforeSlideNavigateRef.current?.();
      const container = scrollRef.current;
      if (!container || slides.length === 0) return;
      const clamped = Math.max(0, Math.min(targetIndex, slides.length - 1));
      activeIndexRef.current = clamped;
      lastProgrammaticStepRef.current = { index: clamped, at: Date.now() };
      setActiveIndex((prev) => (prev === clamped ? prev : clamped));

      if (scrollAnimRef.current) {
        cancelAnimationFrame(scrollAnimRef.current.raf);
        scrollAnimRef.current = null;
      }
      clearProgrammaticScrollSync();

      const reduced =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      programmaticTargetRef.current = {
        index: clamped,
        until: Date.now() + (reduced ? 150 : 750),
      };

      const targetTop = getSlideScrollTop(container, clamped);
      container.scrollTo({
        top: targetTop,
        behavior: reduced ? 'auto' : 'smooth',
      });

      const reconcileAlignment = () => {
        clearProgrammaticScrollSync();
        const currentEl = scrollRef.current;
        if (currentEl) {
          const exactTop = getSlideScrollTop(currentEl, clamped);
          if (Math.abs(currentEl.scrollTop - exactTop) > 1) {
            currentEl.scrollTo({ top: exactTop, behavior: 'auto' });
          }
        }
        programmaticTargetRef.current = null;
      };

      const onScrollEnd = () => {
        reconcileAlignment();
      };
      container.addEventListener('scrollend', onScrollEnd, { once: true });
      snapScrollEndCleanupRef.current = () => {
        container.removeEventListener('scrollend', onScrollEnd);
      };
      snapVerifyTimerRef.current = setTimeout(reconcileAlignment, reduced ? 80 : 700);

      scheduleSlideSettle(clamped);
    },
    [slides.length, scheduleSlideSettle, getSlideScrollTop, clearProgrammaticScrollSync]
  );

  const resetToTopImmediate = useCallback(() => {
    activeIndexRef.current = 0;
    setActiveIndex(0);
    const container = scrollRef.current;
    if (container) container.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      scrollToTop: () => {
        onBeforeSlideNavigateRef.current?.();
        if (scrollAnimRef.current) cancelAnimationFrame(scrollAnimRef.current.raf);
        scrollAnimRef.current = null;
        activeIndexRef.current = 0;
        lastProgrammaticStepRef.current = { index: 0, at: Date.now() };
        setActiveIndex(0);
        const container = scrollRef.current;
        if (container) {
          container.style.scrollSnapType = '';
          container.scrollTop = 0;
        }
        scheduleSlideSettle(0);
      },
      scrollToNext: (fromSlideIdx?: number) => {
        const current =
          typeof fromSlideIdx === 'number' ? fromSlideIdx : getStepAnchorIndex();
        scrollToSlide(current + 1);
      },
      scrollToPrev: (fromSlideIdx?: number) => {
        const current =
          typeof fromSlideIdx === 'number' ? fromSlideIdx : getStepAnchorIndex();
        scrollToSlide(current - 1);
      },
      scrollToFactId: (factId: string) => {
        const idx = slides.findIndex((s) => s.type === 'fact' && s.fact.id === factId);
        if (idx < 0) return false;
        scrollToSlide(idx);
        return true;
      },
    }),
    [getStepAnchorIndex, scheduleSlideSettle, scrollToSlide, slides]
  );

  const stepOneCard = useCallback(
    (direction: 1 | -1) => {
      const now = Date.now();
      if (now < gestureLockUntilRef.current) return;
      gestureLockUntilRef.current = now + GESTURE_LOCK_MS;
      scrollToSlide(getStepAnchorIndex() + direction);
    },
    [getStepAnchorIndex, scrollToSlide]
  );

  // Preload poster & video metadata for next 2 slides
  useEffect(() => {
    if (!isExploreVisible || slides.length === 0) return;
    for (const offset of [1, 2]) {
      const nextSlide = slides[activeIndex + offset];
      if (!nextSlide) continue;
      if (nextSlide.type === 'fact') {
        preloadFactCardMedia(nextSlide.fact);
      } else if (nextSlide.type === 'vocabulary') {
        preloadVocabCardMedia(nextSlide.card);
      }
    }
  }, [activeIndex, slides, isExploreVisible]);

  // Keyboard navigation (Arrow / J / K / PageUp / PageDown / Space)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isExploreVisibleRef.current) return;
      if (overlayLockedRef.current || isBlockingOverlayDomOpen()) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)
      ) {
        return;
      }

      const key = e.key.toLowerCase();
      const isVerticalArrow = key === 'arrowdown' || key === 'arrowup';
      if (
        target &&
        target.closest('button, a, [role="button"]') &&
        (!isVerticalArrow ||
          Boolean(
            target.closest(
              '[role="menu"], [role="tablist"], [role="radiogroup"], [role="listbox"], [role="slider"]'
            )
          ))
      ) {
        return;
      }

      if (key === ' ' && !e.shiftKey) {
        const currentSlide = slidesRef.current[activeIndexRef.current];
        if (currentSlide?.type === 'fact') {
          e.preventDefault();
          window.dispatchEvent(
            new CustomEvent('scrolly-card-action', {
              detail: { factId: currentSlide.fact.id, action: 'flip' },
            })
          );
        } else if (currentSlide?.type === 'vocabulary') {
          e.preventDefault();
          window.dispatchEvent(
            new CustomEvent('scrolly-card-action', {
              detail: { vocabId: currentSlide.card.id, action: 'detail' },
            })
          );
        }
        return;
      }

      const forward = key === 'arrowdown' || key === 'pagedown' || key === 'j';
      const backward =
        key === 'arrowup' || key === 'pageup' || key === 'k' || (key === ' ' && e.shiftKey);
      if (!forward && !backward) return;
      e.preventDefault();
      stepOneCard(forward ? 1 : -1);
    };

    const handleFeedStep = (event: Event) => {
      if (!isExploreVisibleRef.current) return;
      if (overlayLockedRef.current || isBlockingOverlayDomOpen()) return;
      const direction = (event as CustomEvent<{ direction?: number }>).detail?.direction;
      if (direction !== 1 && direction !== -1) return;
      stepOneCard(direction);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scrolly-feed-step', handleFeedStep);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scrolly-feed-step', handleFeedStep);
    };
  }, [stepOneCard]);

  const getActiveExpandedSheet = useCallback((): HTMLElement | null => {
    const container = scrollRef.current;
    if (!container) return null;
    return container.querySelector<HTMLElement>(
      '[data-testid="fact-card"][data-active="true"] [data-testid="fact-bottom-sheet"][data-expanded="true"]'
    );
  }, []);

  // Wheel & trackpad handling
  useEffect(() => {
    const handleWheel = (e: WheelEvent) => {
      if (!isExploreVisibleRef.current) return;
      const targetEl = e.target as HTMLElement | null;
      const insideOverlayContainer = Boolean(
        targetEl?.closest(
          '[role="menu"], [data-testid="desktop-category-drawer"], [data-testid="category-drawer"], [aria-modal="true"]'
        )
      );
      if (insideOverlayContainer) {
        return;
      }
      if (overlayLockedRef.current || isBlockingOverlayDomOpen()) {
        if (
          targetEl?.closest(
            '[data-testid="reels-desktop-shell"], [data-testid="tiktok-feed-container"]'
          )
        ) {
          e.preventDefault();
        }
        return;
      }
      if (
        !targetEl?.closest(
          '[data-testid="reels-desktop-shell"], [data-testid="tiktok-feed-container"]'
        )
      ) {
        return;
      }
      if (targetEl.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (targetEl.closest('[data-testid="language-lab-overlay"], [data-testid="fact-card-back"]')) {
        return;
      }

      const vocabScroll = targetEl.closest('[data-vocab-scroll="true"]') as HTMLElement | null;
      if (vocabScroll && vocabScroll.scrollHeight > vocabScroll.clientHeight + 2) {
        const d = normalizeWheelDelta(e);
        const canInnerDown =
          d > 0 && vocabScroll.scrollTop + vocabScroll.clientHeight < vocabScroll.scrollHeight - 2;
        const canInnerUp = d < 0 && vocabScroll.scrollTop > 2;
        if (!canInnerDown && !canInnerUp) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }

      const nested = targetEl.closest(
        '[data-scroll-contain="true"], [data-choice-scroll="true"]'
      ) as HTMLElement | null;
      if (nested && nested.scrollHeight > nested.clientHeight + 1) return;

      const otherStoryScroll = targetEl.closest('[data-story-scroll="true"]') as HTMLElement | null;
      if (
        otherStoryScroll &&
        !otherStoryScroll.matches('[data-testid="fact-bottom-sheet"]') &&
        otherStoryScroll.scrollHeight > otherStoryScroll.clientHeight + 1
      ) {
        return;
      }

      const delta = normalizeWheelDelta(e);
      if (delta === 0) return;

      const expandedSheet = getActiveExpandedSheet();
      if (expandedSheet) {
        const insideSheet = expandedSheet.contains(targetEl);
        const canScrollInnerDown =
          delta > 0 &&
          expandedSheet.scrollTop + expandedSheet.clientHeight < expandedSheet.scrollHeight - 2;
        const canScrollInnerUp = delta < 0 && expandedSheet.scrollTop > 2;
        if (insideSheet && (canScrollInnerDown || canScrollInnerUp)) {
          return;
        }

        e.preventDefault();
        const now = Date.now();
        if (now < gestureLockUntilRef.current) {
          wheelAccumRef.current = 0;
          return;
        }
        if (now - wheelAccumAtRef.current > 160) wheelAccumRef.current = 0;
        if (
          Math.sign(wheelAccumRef.current) !== 0 &&
          Math.sign(wheelAccumRef.current) !== Math.sign(delta)
        ) {
          wheelAccumRef.current = 0;
        }
        wheelAccumRef.current += delta;
        wheelAccumAtRef.current = now;
        if (Math.abs(wheelAccumRef.current) < WHEEL_THRESHOLD_PX) return;
        wheelAccumRef.current = 0;
        gestureLockUntilRef.current = now + GESTURE_LOCK_MS;
        window.dispatchEvent(new CustomEvent('scrolly-collapse-active-drawer'));
        return;
      }

      e.preventDefault();

      const now = Date.now();
      if (now < gestureLockUntilRef.current) {
        wheelAccumRef.current = 0;
        return;
      }
      if (now - wheelAccumAtRef.current > 160) wheelAccumRef.current = 0;
      if (
        Math.sign(wheelAccumRef.current) !== 0 &&
        Math.sign(wheelAccumRef.current) !== Math.sign(delta)
      ) {
        wheelAccumRef.current = 0;
      }
      wheelAccumRef.current += delta;
      wheelAccumAtRef.current = now;
      if (Math.abs(wheelAccumRef.current) < WHEEL_THRESHOLD_PX) return;
      const direction: 1 | -1 = wheelAccumRef.current > 0 ? 1 : -1;
      wheelAccumRef.current = 0;
      stepOneCard(direction);
    };

    window.addEventListener('wheel', handleWheel, { capture: true, passive: false });
    return () => {
      window.removeEventListener('wheel', handleWheel, { capture: true });
      if (scrollAnimRef.current) cancelAnimationFrame(scrollAnimRef.current.raf);
    };
  }, [getActiveExpandedSheet, stepOneCard]);

  // Touch swipe down when drawer is open
  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || !isExploreVisibleRef.current) {
        touchDrawerRef.current = null;
        return;
      }
      if (overlayLockedRef.current || isBlockingOverlayDomOpen()) {
        touchDrawerRef.current = null;
        return;
      }
      const targetEl = e.target as HTMLElement | null;
      if (
        targetEl?.closest(
          '[role="menu"], [data-testid="desktop-category-drawer"], [data-testid="category-drawer"]'
        )
      ) {
        touchDrawerRef.current = null;
        return;
      }
      if (
        targetEl?.closest(
          'input, textarea, select, [contenteditable="true"], [data-testid="guess-slider-input"]'
        )
      ) {
        touchDrawerRef.current = null;
        return;
      }
      const expandedSheet = getActiveExpandedSheet();
      if (!expandedSheet) {
        touchDrawerRef.current = null;
        return;
      }
      const touch = e.touches[0];
      touchDrawerRef.current = {
        startX: touch.clientX,
        startY: touch.clientY,
        startScrollTop: expandedSheet.scrollTop,
        insideSheet: expandedSheet.contains(targetEl),
        closedDuringGesture: false,
        lockedVertical: false,
      };
    };

    const handleTouchMove = (e: TouchEvent) => {
      const state = touchDrawerRef.current;
      if (!state || e.touches.length !== 1) return;
      if (state.closedDuringGesture) {
        e.preventDefault();
        return;
      }
      const expandedSheet = getActiveExpandedSheet();
      if (!expandedSheet) {
        touchDrawerRef.current = null;
        return;
      }
      const touch = e.touches[0];
      const dx = touch.clientX - state.startX;
      const dy = touch.clientY - state.startY;
      if (!state.lockedVertical && Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 10) {
        touchDrawerRef.current = null;
        return;
      }
      const atSheetTop = state.startScrollTop <= 2 && expandedSheet.scrollTop <= 0;
      if (dy > 0 && (!state.insideSheet || atSheetTop)) {
        state.lockedVertical = true;
        e.preventDefault();
        if (dy > 45) {
          state.closedDuringGesture = true;
          gestureLockUntilRef.current = Date.now() + GESTURE_LOCK_MS;
          window.dispatchEvent(new CustomEvent('scrolly-collapse-active-drawer'));
        }
      }
    };

    const clearTouchDrawer = () => {
      touchDrawerRef.current = null;
    };

    container.addEventListener('touchstart', handleTouchStart, { capture: true, passive: true });
    container.addEventListener('touchmove', handleTouchMove, { capture: true, passive: false });
    container.addEventListener('touchend', clearTouchDrawer, { capture: true, passive: true });
    container.addEventListener('touchcancel', clearTouchDrawer, { capture: true, passive: true });
    return () => {
      container.removeEventListener('touchstart', handleTouchStart, { capture: true });
      container.removeEventListener('touchmove', handleTouchMove, { capture: true });
      container.removeEventListener('touchend', clearTouchDrawer, { capture: true });
      container.removeEventListener('touchcancel', clearTouchDrawer, { capture: true });
    };
  }, [getActiveExpandedSheet]);

  // Manual scroll settle + resize alignment + HUD travel deference
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let frame = 0;
    let settleSnapTimer: ReturnType<typeof setTimeout> | null = null;

    const snapManualSettle = () => {
      if (settleSnapTimer) {
        clearTimeout(settleSnapTimer);
        settleSnapTimer = null;
      }
      const pendingTarget = programmaticTargetRef.current;
      if (pendingTarget && Date.now() < pendingTarget.until) {
        return;
      }
      const count = slidesRef.current.length;
      if (count === 0) return;
      const nearest = findNearestSlideIndex(el);
      const targetTop = getSlideScrollTop(el, nearest);
      if (Math.abs(el.scrollTop - targetTop) > 2) {
        el.scrollTo({ top: targetTop, behavior: 'auto' });
      }
      if (nearest !== activeIndexRef.current) {
        activeIndexRef.current = nearest;
        setActiveIndex(nearest);
        scheduleSlideSettle(nearest);
      }
    };

    const update = () => {
      frame = 0;
      const height = el.clientHeight || 1;
      const offset = el.scrollTop % height;
      const traveling = offset > 8 && height - offset > 8;
      setHudTraveling((prev) => (prev === traveling ? prev : traveling));

      const pendingTarget = programmaticTargetRef.current;
      if (pendingTarget && Date.now() < pendingTarget.until) {
        const expectedTop = getSlideScrollTop(el, pendingTarget.index);
        if (Math.abs(el.scrollTop - expectedTop) <= 2) {
          programmaticTargetRef.current = null;
        }
        return;
      }

      const count = slidesRef.current.length;
      if (count > 0) {
        const nearest = findNearestSlideIndex(el);
        if (nearest !== activeIndexRef.current) {
          activeIndexRef.current = nearest;
          setActiveIndex((prev) => (prev === nearest ? prev : nearest));
          scheduleSlideSettle(nearest);
        }
      }
    };

    const onScroll = () => {
      if (!frame) {
        frame = window.requestAnimationFrame(update);
      }
      const pendingTarget = programmaticTargetRef.current;
      if (pendingTarget && Date.now() < pendingTarget.until) {
        return;
      }
      if (settleSnapTimer) clearTimeout(settleSnapTimer);
      settleSnapTimer = setTimeout(snapManualSettle, 240);
    };

    const onResize = () => {
      const pendingTarget = programmaticTargetRef.current;
      const alignIdx =
        pendingTarget && Date.now() < pendingTarget.until
          ? pendingTarget.index
          : activeIndexRef.current;
      const exactTop = getSlideScrollTop(el, alignIdx);
      if (Math.abs(el.scrollTop - exactTop) > 1) {
        el.scrollTo({ top: exactTop, behavior: 'auto' });
      }
    };

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    ro?.observe(el);
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('scrollend', snapManualSettle, { passive: true });
    return () => {
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('scrollend', snapManualSettle);
      ro?.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      if (settleSnapTimer) clearTimeout(settleSnapTimer);
      clearProgrammaticScrollSync();
    };
  }, [scheduleSlideSettle, findNearestSlideIndex, getSlideScrollTop, clearProgrammaticScrollSync]);

  // Ambient accent + active slide notification
  useEffect(() => {
    const slide = slides[activeIndex] ?? null;
    onActiveSlideChangeRef.current?.(slide);
    let accent = '#818CF8';
    if (slide?.type === 'fact') accent = slide.fact.accentColor || accent;
    else if (slide?.type === 'vocabulary') accent = '#818CF8';
    else if (slide?.type === 'quizCta') accent = '#F59E0B';
    else if (slide?.type === 'ad') accent = '#0EA5E9';
    window.dispatchEvent(new CustomEvent('scrolly-ambient-accent', { detail: { accent } }));
  }, [activeIndex, slides]);

  return {
    scrollRef,
    activeIndex,
    hudTraveling,
    scrollToSlide,
    resetToTopImmediate,
  };
}
