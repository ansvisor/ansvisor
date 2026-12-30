'use client';

import { useCallback, useLayoutEffect, useRef } from 'react';

/** What scrolls an element: its nearest scrolling ancestor, or the page. */
function scrollerOf(el: Element): Element {
  for (let up = el.parentElement; up; up = up.parentElement) {
    const { overflowY } = getComputedStyle(up);
    if ((overflowY === 'auto' || overflowY === 'scroll') && up.scrollHeight > up.clientHeight) {
      return up;
    }
  }
  return document.scrollingElement ?? document.documentElement;
}

/**
 * Keeps the card a person filters from where it is on the screen: cards above
 * it can grow, shrink or leave with the new figures. `hold(card)` before the
 * change; once `loading` is over the page scrolls by what the card moved,
 * unless the person (or the browser itself) scrolled meanwhile.
 */
export function useKeepInPlace(loading: boolean): (card: Element | null) => void {
  const held = useRef<{ card: Element; top: number; scroller: Element; scrolled: number } | null>(
    null,
  );
  const started = useRef(false);

  useLayoutEffect(() => {
    if (!held.current) return;
    if (loading) {
      started.current = true;
      return;
    }
    if (!started.current) return;
    const { card, top, scroller, scrolled } = held.current;
    held.current = null;
    started.current = false;
    if (!card.isConnected || scroller.scrollTop !== scrolled) return;
    const moved = card.getBoundingClientRect().top - top;
    if (Math.abs(moved) > 1) scroller.scrollTop = scrolled + moved;
  }, [loading]);

  return useCallback((card) => {
    if (!card) return;
    const scroller = scrollerOf(card);
    started.current = false;
    held.current = {
      card,
      top: card.getBoundingClientRect().top,
      scroller,
      scrolled: scroller.scrollTop,
    };
  }, []);
}
