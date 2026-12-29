'use client';

import { useLayoutEffect, useRef, useState } from 'react';

/**
 * How many rows of a table fill its card down to the bottom of the card beside
 * it: never fewer than `min`, and `min` when no card stands beside it (a
 * narrow page puts them under each other). Every row has to be in the table,
 * the ones not shown with `hidden`, as a long name makes a row taller.
 * `footer` is the room the button below the table needs.
 */
export function useRowsBeside(count: number, min: number, footer: number) {
  const card = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLTableSectionElement>(null);
  const [fit, setFit] = useState(min);

  useLayoutEffect(() => {
    const own = card.current;
    const beside = own?.previousElementSibling;
    if (!own || !beside || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      if (!body.current) return;
      const top = own.getBoundingClientRect().top;
      const other = beside.getBoundingClientRect();
      if (Math.abs(other.top - top) > 1) {
        setFit(min);
        return;
      }
      const rows = [...body.current.rows];
      // Shown for the measurement only; nothing is painted in between.
      const hidden = rows.filter((row) => row.hidden);
      for (const row of hidden) row.hidden = false;
      const ends = rows.map((row) => row.getBoundingClientRect().bottom - top);
      for (const row of hidden) row.hidden = true;
      const room = other.height - parseFloat(getComputedStyle(own).paddingBottom || '0');
      const all = ends.length > 0 && ends[ends.length - 1] <= room;
      const fits = all ? ends.length : ends.filter((end) => end <= room - footer).length;
      setFit(Math.max(min, fits));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(beside);
    observer.observe(own);
    return () => observer.disconnect();
  }, [count, min, footer]);

  return { card, body, fit };
}
