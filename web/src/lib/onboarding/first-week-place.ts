'use client';

import { useSyncExternalStore } from 'react';
import { FIRST_WEEK_STEPS, type FirstWeekStep } from '@/lib/onboarding/first-week';

/**
 * Where a person is in a brand's first week, kept in their browser. Apart from
 * the steps themselves (first-week.ts), which the server reads too.
 */
export interface WeekPlace {
  /** Put away with the ×, or finished. */
  off: boolean;
  step: FirstWeekStep | null;
  /** Which of the step's stops is lit. */
  stop: number;
  /** The step's cards were closed: the bar stays. */
  quiet: boolean;
  /** Steps marked here, before the brand's facts are read again. */
  marked: FirstWeekStep[];
}

const EMPTY: WeekPlace = {
  off: false,
  step: null,
  stop: 0,
  quiet: false,
  marked: [],
};

const key = (brandId: string) => `ansvisor.firstWeek.${brandId}`;
const listeners = new Set<() => void>();
/** What was set in this visit, for a browser that keeps nothing. */
const memory = new Map<string, string>();

function readRaw(brandId: string): string {
  try {
    return window.localStorage.getItem(key(brandId)) ?? memory.get(brandId) ?? '';
  } catch {
    return memory.get(brandId) ?? '';
  }
}

function parse(raw: string): WeekPlace {
  try {
    const kept = JSON.parse(raw || '{}') as Partial<WeekPlace>;
    const isStep = (step: unknown): step is FirstWeekStep =>
      (FIRST_WEEK_STEPS as readonly unknown[]).includes(step);
    return {
      off: kept.off === true,
      step: isStep(kept.step) ? kept.step : null,
      stop: Number.isInteger(kept.stop) ? Math.max(0, kept.stop!) : 0,
      quiet: kept.quiet === true,
      marked: Array.isArray(kept.marked) ? kept.marked.filter(isStep) : [],
    };
  } catch {
    return EMPTY;
  }
}

/** Changes where the person is in the brand's first week; the rest stays as it was. */
export function setWeek(brandId: string, change: Partial<WeekPlace>) {
  const raw = JSON.stringify({ ...parse(readRaw(brandId)), ...change });
  memory.set(brandId, raw);
  try {
    window.localStorage.setItem(key(brandId), raw);
  } catch {
    // Private mode: kept for this visit.
  }
  for (const listener of listeners) listener();
}

/** Where a person's own steps (PERSONAL_STEPS) are ticked, for all their brands. */
export const MINE = 'mine';

/** Opens a step from its first stop. */
export const openWeekStep = (brandId: string, step: FirstWeekStep) =>
  setWeek(brandId, { off: false, step, stop: 0, quiet: false });

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

/** Where the person is in the brand's first week. */
export function useWeekPlace(brandId: string | null): WeekPlace {
  const raw = useSyncExternalStore(
    subscribe,
    () => (brandId ? readRaw(brandId) : ''),
    () => '',
  );
  return parse(raw);
}
