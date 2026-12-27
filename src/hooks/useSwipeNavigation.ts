/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';

export interface SwipeTarget {
  tab: string;
  label: string;
  isBack?: boolean;
  onTrigger: () => void;
}

/**
 * Discrete preview state — only updates React once per swipe direction lock
 * (NOT per touchmove pixel). Transforms are driven purely on GPU via rAF.
 */
export interface SwipePreviewState {
  active: boolean;
  direction: 'prev' | 'next' | null;
  tab: string;
  label: string;
  isBack: boolean;
}

interface UseSwipeNavigationOptions {
  enabled: boolean;
  /** Scroll container listening to touch gestures */
  containerRef: React.RefObject<HTMLElement | null>;
  /** Current screen content element translated 1:1 with finger drag */
  contentRef?: React.RefObject<HTMLElement | null>;
  /** Adjacent incoming screen preview element pushed/drawn in 1:1 with finger drag */
  previewRef?: React.RefObject<HTMLElement | null>;
  getPrevTarget: (info: { fromLeftEdge: boolean }) => SwipeTarget | null;
  getNextTarget: () => SwipeTarget | null;
  /** Minimum fraction of viewport width (or fixed px) to commit without a fast flick */
  thresholdRatio?: number;
  /** Minimum px from left screen edge treated as an edge-back swipe */
  edgeZonePx?: number;
}

const IDLE_PREVIEW: SwipePreviewState = {
  active: false,
  direction: null,
  tab: '',
  label: '',
  isBack: false,
};

const SETTLE_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const SETTLE_MS = 210;

function isEditableOrInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'input, textarea, select, [contenteditable="true"], [role="dialog"], [aria-modal="true"], [role="menu"], [data-swipe-ignore="true"], [data-flashcards-study="true"]'
    )
  );
}

/**
 * Returns true if the touch started inside a horizontally scrollable container
 * that still has room to scroll in the intended swipe direction.
 */
function canAncestorScrollHorizontally(
  target: EventTarget | null,
  boundary: HTMLElement | null,
  dx: number
): boolean {
  if (!(target instanceof HTMLElement)) return false;
  let el: HTMLElement | null = target;
  while (el && el !== boundary && el !== document.body) {
    if (el.scrollWidth > el.clientWidth + 6) {
      const style = window.getComputedStyle(el);
      const ox = style.overflowX;
      if (ox === 'auto' || ox === 'scroll') {
        const atLeft = el.scrollLeft <= 1;
        const atRight = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
        if (dx > 0 && !atLeft) return true;
        if (dx < 0 && !atRight) return true;
      }
    }
    el = el.parentElement;
  }
  return false;
}

function rubberBand(distance: number, maxVisual = 22): number {
  const abs = Math.abs(distance);
  return Math.sign(distance) * maxVisual * (1 - Math.exp(-abs / 110));
}

/**
 * Native-grade 1:1 push-pull pager swipe hook.
 * Translates both the outgoing current screen and the incoming adjacent screen
 * directly via requestAnimationFrame with ZERO React re-renders during drag.
 */
export function useSwipeNavigation({
  enabled,
  containerRef,
  contentRef,
  previewRef,
  getPrevTarget,
  getNextTarget,
  thresholdRatio = 0.24,
  edgeZonePx = 36,
}: UseSwipeNavigationOptions): SwipePreviewState {
  const [preview, setPreview] = useState<SwipePreviewState>(IDLE_PREVIEW);

  const getPrevRef = useRef(getPrevTarget);
  const getNextRef = useRef(getNextTarget);
  useEffect(() => {
    getPrevRef.current = getPrevTarget;
    getNextRef.current = getNextTarget;
  }, [getPrevTarget, getNextTarget]);

  const previewStateRef = useRef<SwipePreviewState>(IDLE_PREVIEW);

  useEffect(() => {
    let rafId: number | null = null;
    let settleTimer: number | null = null;
    let committing = false;

    const cancelRaf = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const cancelSettleTimer = () => {
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer);
        settleTimer = null;
      }
    };

    const pushPreview = (next: SwipePreviewState) => {
      const prev = previewStateRef.current;
      if (
        prev.active === next.active &&
        prev.direction === next.direction &&
        prev.tab === next.tab &&
        prev.label === next.label &&
        prev.isBack === next.isBack
      ) {
        return;
      }
      previewStateRef.current = next;
      setPreview(next);
    };

    const clearStylesImmediate = () => {
      const content = contentRef?.current;
      if (content) {
        content.style.transition = '';
        content.style.transform = '';
        content.style.willChange = '';
      }
      const pane = previewRef?.current;
      if (pane) {
        pane.style.transition = '';
        pane.style.transform = 'translate3d(100%, 0px, 0px)';
        pane.style.willChange = '';
        pane.style.visibility = 'hidden';
      }
    };

    if (!enabled || typeof window === 'undefined') {
      clearStylesImmediate();
      pushPreview(IDLE_PREVIEW);
      return;
    }

    const container = containerRef.current;
    if (!container) return;

    const g = {
      active: false,
      locked: null as 'horizontal' | 'vertical' | null,
      startX: 0,
      startY: 0,
      startTime: 0,
      lastX: 0,
      dx: 0,
      width: 390,
      fromLeftEdge: false,
      target: null as EventTarget | null,
      activeDirection: null as 'prev' | 'next' | null,
      activeTarget: null as SwipeTarget | null,
    };

    const applyFrame = () => {
      rafId = null;
      if (!g.active || g.locked !== 'horizontal' || committing) return;

      const dx = g.dx;
      const direction: 'prev' | 'next' = dx > 0 ? 'prev' : 'next';
      const resolved =
        direction === 'prev'
          ? getPrevRef.current({ fromLeftEdge: g.fromLeftEdge })
          : getNextRef.current();

      g.activeDirection = direction;
      g.activeTarget = resolved;

      const content = contentRef?.current;
      const pane = previewRef?.current;

      if (!resolved) {
        // Gentle edge resistance when there is no screen in that direction
        if (content) {
          content.style.transition = 'none';
          content.style.willChange = 'transform';
          content.style.transform = `translate3d(${rubberBand(dx, 18)}px, 0px, 0px)`;
        }
        if (pane) {
          pane.style.transition = 'none';
          pane.style.visibility = 'hidden';
          pane.style.transform = direction === 'prev'
            ? 'translate3d(-100%, 0px, 0px)'
            : 'translate3d(100%, 0px, 0px)';
        }
        pushPreview(IDLE_PREVIEW);
        return;
      }

      // Clamp drag to container width so panes never over-travel past opposite edge
      const clampedDx =
        direction === 'prev'
          ? Math.max(0, Math.min(g.width, dx))
          : Math.min(0, Math.max(-g.width, dx));

      // Push incoming pane in 1:1 with the finger from left (-100%) or right (+100%)
      const incomingStartX = direction === 'prev' ? -g.width : g.width;
      const incomingX = incomingStartX + clampedDx;

      if (content) {
        content.style.transition = 'none';
        content.style.willChange = 'transform';
        content.style.transform = `translate3d(${clampedDx}px, 0px, 0px)`;
      }

      if (pane) {
        pane.style.transition = 'none';
        pane.style.willChange = 'transform';
        pane.style.visibility = 'visible';
        pane.style.transform = `translate3d(${incomingX}px, 0px, 0px)`;
      }

      pushPreview({
        active: true,
        direction,
        tab: resolved.tab,
        label: resolved.label,
        isBack: Boolean(resolved.isBack),
      });
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (committing) return;
      cancelRaf();
      cancelSettleTimer();
      clearStylesImmediate();
      pushPreview(IDLE_PREVIEW);

      if (e.touches.length !== 1) {
        g.active = false;
        return;
      }
      if (isEditableOrInteractiveTarget(e.target)) {
        g.active = false;
        return;
      }
      const selection = window.getSelection?.();
      if (selection && selection.toString().trim().length > 0) {
        g.active = false;
        return;
      }

      const touch = e.touches[0];
      g.active = true;
      g.locked = null;
      g.startX = touch.clientX;
      g.startY = touch.clientY;
      g.startTime = performance.now();
      g.lastX = touch.clientX;
      g.dx = 0;
      g.width = Math.max(260, container.clientWidth || window.innerWidth);
      g.fromLeftEdge = touch.clientX <= edgeZonePx;
      g.target = e.target;
      g.activeDirection = null;
      g.activeTarget = null;
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!g.active || committing || e.touches.length !== 1) return;

      const touch = e.touches[0];
      const dx = touch.clientX - g.startX;
      const dy = touch.clientY - g.startY;
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);

      if (g.locked === null) {
        if (absDx < 10 && absDy < 10) return;

        // Vertical scrolling wins immediately so page scrolling feels untouched
        if (absDy >= absDx * 0.8) {
          g.locked = 'vertical';
          return;
        }

        if (canAncestorScrollHorizontally(g.target, container, dx)) {
          g.locked = 'vertical';
          return;
        }

        g.locked = 'horizontal';
      }

      if (g.locked !== 'horizontal') return;

      g.dx = dx;
      g.lastX = touch.clientX;

      if (rafId === null) {
        rafId = window.requestAnimationFrame(applyFrame);
      }
    };

    const finishGesture = (finalX: number) => {
      cancelRaf();
      if (!g.active || g.locked !== 'horizontal' || committing) {
        g.active = false;
        g.locked = null;
        return;
      }

      const dx = finalX - g.startX;
      const absDx = Math.abs(dx);
      const direction: 'prev' | 'next' = dx > 0 ? 'prev' : 'next';
      const target =
        direction === 'prev'
          ? getPrevRef.current({ fromLeftEdge: g.fromLeftEdge })
          : getNextRef.current();

      const elapsed = Math.max(1, performance.now() - g.startTime);
      const velocity = absDx / elapsed;
      const commitDistance = Math.min(110, Math.max(68, g.width * thresholdRatio));
      const shouldCommit = Boolean(target) && (absDx >= commitDistance || (absDx >= 36 && velocity >= 0.38));

      const content = contentRef?.current;
      const pane = previewRef?.current;

      g.active = false;
      g.locked = null;

      if (shouldCommit && target) {
        committing = true;
        const outgoingEndX = direction === 'prev' ? g.width : -g.width;
        const transitionCss = `transform ${SETTLE_MS}ms ${SETTLE_EASING}`;

        if (content) {
          content.style.transition = transitionCss;
          content.style.transform = `translate3d(${outgoingEndX}px, 0px, 0px)`;
        }
        if (pane) {
          pane.style.visibility = 'visible';
          pane.style.transition = transitionCss;
          pane.style.transform = 'translate3d(0px, 0px, 0px)';
        }

        settleTimer = window.setTimeout(() => {
          settleTimer = null;
          // Trigger route switch right as incoming pane fills 100% of screen
          target.onTrigger();
          // Clear transforms cleanly on next frame so the real screen sits seamlessly in place
          window.requestAnimationFrame(() => {
            clearStylesImmediate();
            pushPreview(IDLE_PREVIEW);
            committing = false;
          });
        }, SETTLE_MS);
      } else {
        // Spring both panes smoothly back to their resting positions
        const restIncomingX = direction === 'prev' ? -g.width : g.width;
        const transitionCss = `transform ${SETTLE_MS}ms ${SETTLE_EASING}`;

        if (content) {
          content.style.transition = transitionCss;
          content.style.transform = 'translate3d(0px, 0px, 0px)';
        }
        if (pane && previewStateRef.current.active) {
          pane.style.transition = transitionCss;
          pane.style.transform = `translate3d(${restIncomingX}px, 0px, 0px)`;
        }

        settleTimer = window.setTimeout(() => {
          settleTimer = null;
          clearStylesImmediate();
          pushPreview(IDLE_PREVIEW);
        }, SETTLE_MS + 10);
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      const touch = e.changedTouches[0];
      finishGesture(touch ? touch.clientX : g.lastX);
    };

    const handleTouchCancel = () => {
      cancelRaf();
      g.active = false;
      g.locked = null;
      const content = contentRef?.current;
      const pane = previewRef?.current;
      const restIncomingX = g.activeDirection === 'prev' ? -g.width : g.width;
      const transitionCss = `transform ${SETTLE_MS}ms ${SETTLE_EASING}`;
      if (content) {
        content.style.transition = transitionCss;
        content.style.transform = 'translate3d(0px, 0px, 0px)';
      }
      if (pane && previewStateRef.current.active) {
        pane.style.transition = transitionCss;
        pane.style.transform = `translate3d(${restIncomingX}px, 0px, 0px)`;
      }
      settleTimer = window.setTimeout(() => {
        settleTimer = null;
        clearStylesImmediate();
        pushPreview(IDLE_PREVIEW);
      }, SETTLE_MS + 10);
    };

    container.addEventListener('touchstart', handleTouchStart, { passive: true });
    container.addEventListener('touchmove', handleTouchMove, { passive: true });
    container.addEventListener('touchend', handleTouchEnd, { passive: true });
    container.addEventListener('touchcancel', handleTouchCancel, { passive: true });

    return () => {
      cancelRaf();
      cancelSettleTimer();
      committing = false;
      clearStylesImmediate();
      container.removeEventListener('touchstart', handleTouchStart);
      container.removeEventListener('touchmove', handleTouchMove);
      container.removeEventListener('touchend', handleTouchEnd);
      container.removeEventListener('touchcancel', handleTouchCancel);
    };
  }, [enabled, containerRef, contentRef, previewRef, thresholdRatio, edgeZonePx]);

  return preview;
}
