'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * The height (border box, px) of the element `ref` points at, kept current as
 * it resizes (a filter row that wraps, a note that appears). 0 until measured
 * or where ResizeObserver is missing.
 */
export function useElementHeight<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T>(null);
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => setHeight(Math.round(el.getBoundingClientRect().height));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, height };
}
