'use client';

import * as React from 'react';

import { cn } from '@/lib/utils';

/** Near the top (the bar's own 64px), the bar always shows. */
const TOP = 64;
/** How far the page moves one way before the bar hides or comes back. */
const DELTA = 8;

export interface TopBarState {
  hidden: boolean;
  /** Where the page stood when the bar last changed, or furthest since then. */
  anchor: number;
}

/**
 * Whether the phone's top bar hides at scroll position `y`: scrolling down
 * hides it, scrolling up brings it back, and near the top it always shows.
 * A move under DELTA px changes nothing, so a shaky finger doesn't flicker it.
 */
export function nextTopBarState(state: TopBarState, y: number): TopBarState {
  if (y <= TOP) return { hidden: false, anchor: y };
  const moved = y - state.anchor;
  if (moved > DELTA) return { hidden: true, anchor: y };
  if (moved < -DELTA) return { hidden: false, anchor: y };
  // Still going the same way: follow it, so the turn back is measured from there.
  if (state.hidden ? y > state.anchor : y < state.anchor) return { ...state, anchor: y };
  return state;
}

/**
 * The phone's top bar (the menu button), above the dashboard's scroll (the
 * `dashboard-main` element, its next sibling but the banners). It slides up
 * out of view as the page, or a scroller in it, scrolls down and back as it
 * scrolls up, so the page
 * gets the whole screen (owner, 15 Dec 2026). Focus inside it (the keyboard)
 * always shows it. From `md` up it isn't shown at all.
 */
export function MobileTopBar({ children }: { children: React.ReactNode }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = React.useState(false);

  React.useEffect(() => {
    const main = ref.current?.parentElement?.querySelector<HTMLElement>(
      ':scope > [data-slot="dashboard-main"]',
    );
    if (!main) return;
    let state: TopBarState = { hidden: false, anchor: main.scrollTop };
    let scroller: Element = main;
    // Captured, so a scroll inside the page counts too: a table with a pinned
    // header scrolls down inside its own height. Moving to another scroller
    // only resets where the turn is measured from.
    const onScroll = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target !== scroller) {
        scroller = target;
        state = { ...state, anchor: target.scrollTop };
        return;
      }
      const next = nextTopBarState(state, target.scrollTop);
      if (next.hidden !== state.hidden) setHidden(next.hidden);
      state = next;
    };
    main.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => main.removeEventListener('scroll', onScroll, { capture: true });
  }, []);

  return (
    <div
      ref={ref}
      data-slot="mobile-top-bar"
      data-hidden={hidden || undefined}
      className={cn(
        'flex h-16 shrink-0 items-center gap-3 border-b bg-card px-4 transition-[margin] duration-200 motion-reduce:transition-none md:hidden',
        'data-hidden:-mt-16 data-hidden:focus-within:mt-0',
      )}
    >
      {children}
    </div>
  );
}
