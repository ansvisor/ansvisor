import { useSyncExternalStore } from 'react';

/**
 * The guided start (owner, 2026-12-27): short cards that point at the real
 * buttons of the app, one at a time. Its first half is setup's end: find and
 * pick prompts, and where they are tracked. The second waits for the first
 * answers: where the brand stands, what AI said, the whole picture, where the
 * work is done, and Ask Ansvisor, then one last window with the ways on. Its
 * words are ready-made (messages `onboardingGuide`), so it costs no AI.
 *
 * Where a person is in it is kept in their browser, for each brand: skipped,
 * it stays away, and opened again it goes on from there.
 */

export const GUIDE_STEPS = [
  'find',
  'pick',
  'tracked',
  'positions',
  'answers',
  'visibility',
  'execution',
  'ask',
  'finish',
] as const;

export type GuideStep = (typeof GUIDE_STEPS)[number];

/** The steps counted ("3 of 8"): the last window is the end, not one of them. */
export const GUIDE_COUNT = GUIDE_STEPS.length - 1;

interface StepPlace {
  /** The page the step is on; none for one that shows on any page. */
  path?: `/dashboard/${string}`;
  /** What its card points at there; none for the last window. */
  target?: string;
  /** Pressing it goes on too, beside Next. */
  press?: true;
}

export const GUIDE_PLACES: Readonly<Record<GuideStep, StepPlace>> = {
  find: {
    path: '/dashboard/prompts/suggestions',
    target: '[data-action="suggestions.findPrompts"]',
  },
  pick: { path: '/dashboard/prompts/suggestions', target: '[data-guide="pick"]' },
  tracked: { path: '/dashboard/prompts/tracked', target: '[data-guide="tracked"]' },
  positions: {
    path: '/dashboard/prompts/tracked',
    target: '[data-guide="positions"]',
    press: true,
  },
  answers: { path: '/dashboard/prompts/tracked', target: '[data-guide="answers"]', press: true },
  visibility: { path: '/dashboard/insights', target: '[data-guide="visibility-tabs"]' },
  execution: { target: '[data-guide="execution"]' },
  ask: { target: '[data-action="panel.open"]', press: true },
  finish: {},
};

export const stepAfter = (step: GuideStep): GuideStep | null =>
  GUIDE_STEPS[GUIDE_STEPS.indexOf(step) + 1] ?? null;
export const stepBefore = (step: GuideStep): GuideStep | null =>
  GUIDE_STEPS[GUIDE_STEPS.indexOf(step) - 1] ?? null;

/** Whether the page on screen is the step's: `/dashboard/prompts` alone opens on Tracked. */
export function onStepPage(step: GuideStep, pathname: string): boolean {
  const { path } = GUIDE_PLACES[step];
  return (
    !path ||
    pathname === path ||
    (path === '/dashboard/prompts/tracked' && pathname === '/dashboard/prompts')
  );
}

export interface GuidePlace {
  step: GuideStep;
  /** Skipped or finished: kept, not shown. */
  off: boolean;
}

const key = (brandId: string) => `ansvisor.guide.${brandId}`;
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

function parse(raw: string): GuidePlace | null {
  const off = raw.startsWith('off:');
  const step = off ? raw.slice(4) : raw;
  return (GUIDE_STEPS as readonly string[]).includes(step)
    ? { step: step as GuideStep, off }
    : null;
}

export function setGuide(brandId: string, place: GuidePlace) {
  const raw = `${place.off ? 'off:' : ''}${place.step}`;
  memory.set(brandId, raw);
  try {
    window.localStorage.setItem(key(brandId), raw);
  } catch {
    // Private mode: kept for this visit.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

/** Where the person is in the brand's guide; null when it was never started. */
export function useGuidePlace(brandId: string | null): GuidePlace | null {
  const raw = useSyncExternalStore(
    subscribe,
    () => (brandId ? readRaw(brandId) : ''),
    () => '',
  );
  return parse(raw);
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const GAP = 14;
const EDGE = 12;

/**
 * Where a card goes beside what it points at: under it, else over it, else
 * to its left, else as low as the window lets it, always inside the window.
 * With `aside`, for the left menu: to a side of it first.
 */
export function placeCard(
  target: Box,
  card: { width: number; height: number },
  view: { width: number; height: number },
  aside = false,
): { left: number; top: number } {
  const inside = (value: number, size: number, room: number) =>
    Math.max(EDGE, Math.min(value, room - size - EDGE));
  const left = inside(target.left, card.width, view.width);
  const beside = target.left - GAP - card.width;
  const top = inside(target.top, card.height, view.height);
  if (aside) {
    const after = target.left + target.width + GAP;
    if (after + card.width + EDGE <= view.width) return { left: after, top };
    if (beside >= EDGE) return { left: beside, top };
  }
  const under = target.top + target.height + GAP;
  if (under >= EDGE && under + card.height + EDGE <= view.height) return { left, top: under };
  const over = target.top - GAP - card.height;
  if (over >= EDGE && over + card.height + EDGE <= view.height) return { left, top: over };
  if (beside >= EDGE) return { left: beside, top };
  return { left, top: inside(under, card.height, view.height) };
}
