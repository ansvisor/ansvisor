import { useSyncExternalStore } from 'react';
import { FIRST_PROMPTS } from '@/lib/onboarding/first-prompts';

/**
 * A new brand's first week (owner, 2026-12-29): ten small steps, one at a
 * time, in a bar over every page (components/onboarding-guide/first-week).
 * What is done is the brand's, read from its data (lib/actions/first-week),
 * so doing a step anywhere ticks it for the whole team; where a person is in
 * them is kept in their browser, for each brand.
 */

export const FIRST_WEEK_STEPS = [
  'keywords',
  'suggestions',
  'tracked',
  'overview',
  'explore',
  'content',
  'audit',
  'connect',
  'plan',
  'team',
] as const;
export type FirstWeekStep = (typeof FIRST_WEEK_STEPS)[number];

/** How long after a brand is added its first week's bar shows. */
export const FIRST_WEEK_DAYS = 7;

export function inFirstWeek(createdAt: string | undefined, now: number): boolean {
  const at = createdAt ? Date.parse(createdAt) : NaN;
  return Number.isFinite(at) && now - at < FIRST_WEEK_DAYS * 24 * 60 * 60 * 1000;
}

/** Steps nothing in the brand's data shows: done once a person went through them. */
export const SEEN_STEPS: ReadonlySet<FirstWeekStep> = new Set(['tracked', 'overview']);

/** Steps a person may say they won't do: they count as done. */
export const SKIPPABLE_STEPS: ReadonlySet<FirstWeekStep> = new Set(['keywords', 'connect']);

export const canMarkStep = (step: string): step is FirstWeekStep =>
  SEEN_STEPS.has(step as FirstWeekStep) || SKIPPABLE_STEPS.has(step as FirstWeekStep);

/** The getting_started_steps key a step's mark is kept under, within its `^[a-z_]{1,40}$`. */
export const firstWeekRecordKey = (step: FirstWeekStep) => `first_week_${step}`;

/** What the brand has, as the steps read it. */
export interface FirstWeekFacts {
  /** Prompts tracked now. */
  tracked: number;
  /** Prompts were written from the brand's own keyword list. */
  keywords: boolean;
  /** Tracked from ChatGPT's own searches or follow-up questions. */
  explored: boolean;
  optimized: boolean;
  created: boolean;
  faq: boolean;
  audited: boolean;
  gsc: boolean;
  ga: boolean;
  /** The AI Traffic code saw a visit. */
  visits: boolean;
  /** A store's catalog is read; true for a brand that doesn't sell online. */
  catalog: boolean;
  team: boolean;
  /** Marked by a person: the steps gone through or skipped. */
  marked: FirstWeekStep[];
}

/** What of it only this person's page knows: their role, the plan and what they just did. */
export interface FirstWeekView {
  /** Admins only: the plan and the team are theirs. */
  canAdmin: boolean;
  /** A plan to choose; false self-hosted. */
  isCloud: boolean;
  /** On a trial without a card, no plan chosen yet. */
  onTrial: boolean;
}

/** The steps a person gets. */
export function firstWeekSteps({
  canAdmin,
  isCloud,
}: Pick<FirstWeekView, 'canAdmin' | 'isCloud'>): FirstWeekStep[] {
  return FIRST_WEEK_STEPS.filter(
    (step) => (step !== 'plan' || (canAdmin && isCloud)) && (step !== 'team' || canAdmin),
  );
}

export function firstWeekDone(
  facts: FirstWeekFacts | null,
  marked: readonly string[],
  { onTrial }: Pick<FirstWeekView, 'onTrial'>,
): Set<FirstWeekStep> {
  const has = (step: FirstWeekStep) => marked.includes(step) || !!facts?.marked.includes(step);
  const done = new Set<FirstWeekStep>(FIRST_WEEK_STEPS.filter((s) => canMarkStep(s) && has(s)));
  if (!facts) return done;
  const picked = facts.tracked >= FIRST_PROMPTS;
  // The prompts a keyword list is for are there: no list is asked for.
  if (facts.keywords || picked) done.add('keywords');
  if (picked) done.add('suggestions');
  if (facts.explored) done.add('explore');
  if (facts.optimized && facts.created && facts.faq) done.add('content');
  if (facts.audited) done.add('audit');
  if (facts.gsc && facts.ga && facts.visits && facts.catalog) done.add('connect');
  if (!onTrial) done.add('plan');
  if (facts.team) done.add('team');
  return done;
}

/** The step after one that is still open, else the first open one; null when all are done. */
export function nextOpenStep(
  steps: readonly FirstWeekStep[],
  done: ReadonlySet<FirstWeekStep>,
  after: FirstWeekStep | null,
): FirstWeekStep | null {
  const from = after ? steps.indexOf(after) + 1 : 0;
  const open = (step: FirstWeekStep) => step !== after && !done.has(step);
  return steps.slice(from).find(open) ?? steps.find(open) ?? null;
}

/** One thing lit on a step's page. */
export interface WeekStop {
  /** Its words: `firstWeek.steps.{step}.stops.{key}`. */
  key: string;
  target: string;
  /** Pressing it goes on; otherwise the person presses Next. */
  press?: true;
}

const SUGGESTIONS = '/dashboard/prompts/suggestions';
const TRACKED = '/dashboard/prompts/tracked';
const KEYWORDS_WINDOW = '[data-slot="keyword-import-dialog"]';

/** Asks Prompt Suggestions, already open, for its window of the person's own keywords. */
export const OPEN_KEYWORDS_EVENT = 'ansvisor:open-keywords';

/** Where each step is done, and what is lit there, in order. */
export const WEEK_PLACES: Readonly<
  Record<FirstWeekStep, { href: string; stops: readonly WeekStop[] }>
> = {
  keywords: {
    // Opens the window for them.
    href: `${SUGGESTIONS}?keywords=1`,
    stops: [
      { key: 'write', target: `${KEYWORDS_WINDOW} textarea` },
      { key: 'group', target: '[data-action="suggestions.groupKeywords"]', press: true },
      { key: 'prompts', target: '[data-action="suggestions.writeKeywordGroups"]', press: true },
    ],
  },
  suggestions: {
    href: SUGGESTIONS,
    stops: [
      { key: 'pick', target: '[data-guide="pick"]', press: true },
      { key: 'count', target: '[data-slot="first-prompts"]' },
      { key: 'more', target: '[data-action="suggestions.findPrompts"]' },
    ],
  },
  tracked: {
    href: TRACKED,
    stops: [
      { key: 'filter', target: '[data-filter-line]' },
      { key: 'open', target: '[data-guide="positions"]', press: true },
      { key: 'answer', target: '[data-guide="answers"]' },
    ],
  },
  overview: {
    href: '/dashboard/insights',
    stops: [
      { key: 'score', target: 'main [data-slot="card"]:has([data-slot="kpi-label"])' },
      { key: 'tabs', target: '[data-guide="visibility-tabs"]' },
      { key: 'down', target: '[data-slot="rivals-card"], [data-testid="moves-card"]' },
    ],
  },
  explore: { href: SUGGESTIONS, stops: [] },
  content: { href: '/dashboard/content', stops: [] },
  audit: { href: '/dashboard/audit', stops: [] },
  connect: { href: '/dashboard/settings/integrations', stops: [] },
  plan: { href: '/dashboard/settings/billing', stops: [] },
  team: { href: '/dashboard/settings/team', stops: [] },
};

/** Whether the page on screen is the step's: `/dashboard/prompts` alone opens on Tracked. */
export function onWeekPage(step: FirstWeekStep, pathname: string): boolean {
  const path = WEEK_PLACES[step].href.split('?')[0];
  return pathname === path || (path === TRACKED && pathname === '/dashboard/prompts');
}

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
