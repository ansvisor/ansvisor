'use client';

import { useEffect, useState, type ReactNode } from 'react';

/** Longer than a dialog's closing animation. */
const CLOSING_MS = 300;

/**
 * Mounts a dialog only while it is open, and until its closing animation is
 * over: one that goes through a long list costs nothing while it is closed.
 * What it keeps in its own state starts over at each opening.
 */
export function WhileOpen({ open, children }: { open: boolean; children: ReactNode }) {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  useEffect(() => {
    if (open) return undefined;
    const timer = setTimeout(() => setMounted(false), CLOSING_MS);
    return () => clearTimeout(timer);
  }, [open]);
  return open || mounted ? children : null;
}
