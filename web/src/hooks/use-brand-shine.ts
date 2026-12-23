'use client';

import { useEffect, useState, type AnimationEvent } from 'react';

/** Per place, for the browser session: its first light has played. */
const SEEN_KEY = 'aeo:brand-shine-seen:';
/** The first light waits for the page to settle, so the eye catches it. */
const INTRO_DELAY_MS = 400;

/**
 * The light that crosses the person's own brand (owner, 2026-12-14, after the
 * landing's sign-up buttons): once when the brand first shows at a place in a
 * browser session, then again each time the pointer comes onto it. Spread the
 * result on the element with the `brand-shine` class (globals.css). `place`
 * keeps the first light to one a session per place; until `enabled` (the
 * brand is there to show), nothing plays and nothing is counted. With
 * `intro` off (a button, not a brand), only the pointer plays it.
 */
export function useBrandShine(place: string, enabled = true, intro = true) {
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!enabled || !intro) return;
    const key = SEEN_KEY + place;
    try {
      if (sessionStorage.getItem(key)) return;
    } catch {
      return; // No storage (a private window): the pointer still plays it.
    }
    // Counted when it plays, so a page left at once (or React's second
    // mount in development) doesn't use it up unseen.
    const timer = setTimeout(() => {
      try {
        sessionStorage.setItem(key, '1');
      } catch {
        // Not kept: it may play again on the next page, nothing more.
      }
      setPlaying(true);
    }, INTRO_DELAY_MS);
    return () => clearTimeout(timer);
  }, [place, enabled, intro]);

  return {
    'data-brand-shine': enabled && playing ? 'play' : undefined,
    onPointerEnter: () => {
      if (enabled) setPlaying(true);
    },
    // Other animations inside (a logo's, a badge's) bubble here too.
    onAnimationEnd: (event: AnimationEvent) => {
      if (event.animationName === 'brand-shine') setPlaying(false);
    },
  };
}
