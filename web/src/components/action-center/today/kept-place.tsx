'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** The parts of Today whose place is kept, by the height each had last. */
export type TodayPlace = 'loop' | 'lines' | 'focus' | 'summary';

const storageKey = (brandId: string) => `ansvisor.today.places.${brandId}`;

function readPlaces(brandId: string): Partial<Record<TodayPlace, number>> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(storageKey(brandId)) ?? '{}');
    return kept && typeof kept === 'object' ? kept : {};
  } catch {
    return {};
  }
}

function keepPlace(brandId: string, place: TodayPlace, height: number) {
  try {
    const kept = readPlaces(brandId);
    if (kept[place] === height) return;
    localStorage.setItem(storageKey(brandId), JSON.stringify({ ...kept, [place]: height }));
  } catch {
    // No storage: the part takes its place when it has read, as on a first visit.
  }
}

/**
 * Holds a part of Today at the height it had on this browser's last visit to
 * the brand while it reads, so the parts under it don't move when it comes.
 * Some parts show only on some days (the revenue line, the data status), and
 * the lists differ in length, so no fixed height would do. On a first visit,
 * and for a part that showed nothing last time, no place is held.
 */
export function KeptPlace({
  brandId,
  place,
  reading,
  className,
  children,
}: {
  brandId: string | null;
  place: TodayPlace;
  /** The part's reads aren't all in. */
  reading: boolean;
  className?: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState(0);

  // Before the first paint: the server has no last visit to read.
  useLayoutEffect(() => {
    const height = brandId ? readPlaces(brandId)[place] : 0;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one read of storage per brand
    setHeld(typeof height === 'number' && height > 0 ? height : 0);
  }, [brandId, place]);

  useEffect(() => {
    const node = box.current;
    if (reading || !brandId || !node) return;
    const keep = () => keepPlace(brandId, place, Math.round(node.getBoundingClientRect().height));
    keep();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(keep);
    observer.observe(node);
    return () => observer.disconnect();
  }, [brandId, place, reading]);

  const holding = reading && held > 0;
  return (
    <div
      ref={box}
      data-today-place={place}
      className={cn(
        className,
        // Held with nothing in it yet, it shows as a skeleton does.
        holding ? 'empty:animate-pulse empty:rounded-xl empty:bg-muted' : 'empty:hidden',
      )}
      style={holding ? { minHeight: held } : undefined}
    >
      {children}
    </div>
  );
}
