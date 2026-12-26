'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

const roomKey = (name: string, brandId: string) => `ansvisor:room:${name}:${brandId}`;

/** The height the part last took on the brand in this browser, or 0. */
function keptRoom(key: string): number {
  if (typeof window === 'undefined') return 0;
  try {
    const height = Number(window.localStorage.getItem(key));
    return Number.isFinite(height) && height > 0 ? height : 0;
  } catch {
    return 0;
  }
}

/**
 * A part of the page whose read can come back after the page shows: while it
 * waits, the room it took last time on the brand stays free, so what is under
 * it isn't pushed down. Nothing is kept on a first visit, or when it was
 * empty last time.
 */
export function KeptRoom({
  name,
  brandId,
  waiting,
  className,
  children,
}: {
  name: string;
  brandId: string;
  /** Its read is still on its way. */
  waiting: boolean;
  className?: string;
  children: ReactNode;
}) {
  const key = roomKey(name, brandId);
  const [room] = useState(() => keptRoom(key));
  const ref = useRef<HTMLDivElement>(null);
  // Its height as it settles and changes (a line closed there makes it lower).
  useEffect(() => {
    const part = ref.current;
    if (waiting || !part || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      try {
        window.localStorage.setItem(key, String(part.offsetHeight));
      } catch {
        // Private mode or storage full: the next visit keeps no room.
      }
    });
    observer.observe(part);
    return () => observer.disconnect();
  }, [key, waiting]);
  if (waiting) return room > 0 ? <div aria-hidden style={{ height: room }} /> : null;
  // Hidden while its parts show nothing, so it leaves no gap.
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
