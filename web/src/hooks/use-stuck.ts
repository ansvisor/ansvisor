'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Whether a sticky element is pinned: watches a zero-height marker placed right
 * before it, inside the page's scroller (`.page-scroll`, else the window).
 * Once the marker has scrolled above the scroller's top, the element is stuck.
 */
export function useStuck<T extends HTMLElement = HTMLDivElement>() {
  const markerRef = useRef<T>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const marker = markerRef.current;
    if (!marker || typeof IntersectionObserver === 'undefined') return;
    const root = marker.closest<HTMLElement>('.page-scroll');
    const observer = new IntersectionObserver(
      ([entry]) => {
        const top = entry.rootBounds?.top ?? 0;
        setStuck(!entry.isIntersecting && entry.boundingClientRect.top < top);
      },
      { root, threshold: 0 },
    );
    observer.observe(marker);
    return () => observer.disconnect();
  }, []);
  return { markerRef, stuck };
}
