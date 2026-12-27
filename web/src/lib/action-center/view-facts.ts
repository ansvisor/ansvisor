import type { PlaybookView } from '@/lib/actions/playbooks';
import type { TodayStanding } from '@/lib/action-center/focus';

/**
 * What the Actions tab says over its three views (Today, Playbook, All): the
 * score and rank, what was done this week, the playbook, and the counts in
 * the switch. Kept in memory per brand for the visit, so the row and the
 * counts stay on screen when the person goes from one view to another. Each
 * view tells what it has read itself; nothing is guessed: a part left out
 * hasn't been read, and null was read with nothing to say.
 */
export interface ViewFacts {
  /** When AI answers last came in; null before the first. */
  lastRunAt?: string | null;
  /** The time zone "today" is in. */
  zone?: string;
  standing?: TodayStanding | null;
  doneThisWeek?: number | null;
  /** Shipped changes still being measured. */
  measuring?: number | null;
  /** Open actions: All's count. */
  openActions?: number | null;
  playbook?: PlaybookFact | null;
  /** Rows on Today, for this person. */
  todayRows?: number;
}

export interface PlaybookFact {
  started: boolean;
  complete: number;
  total: number;
  /** Day of the 14; null before it starts. */
  day: number | null;
}

/** The parts read together. */
export type FactPart = 'overview' | 'standing' | 'playbook';

/** How long a part is taken as read when another view opens. */
export const FACTS_FRESH_MS = 5 * 60_000;

interface Kept {
  facts: ViewFacts;
  readAt: Partial<Record<FactPart, number>>;
}

const kept = new Map<string, Kept>();
const listeners = new Set<() => void>();
const NONE: ViewFacts = {};

export const viewFactsOf = (brandId: string | null): ViewFacts =>
  (brandId && kept.get(brandId)?.facts) || NONE;

export function onViewFacts(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Keep what a view read; `part` marks it as fresh, so no other view reads it again soon. */
export function rememberViewFacts(brandId: string, facts: ViewFacts, part?: FactPart) {
  const before = kept.get(brandId) ?? { facts: NONE, readAt: {} };
  const changed = (Object.keys(facts) as (keyof ViewFacts)[]).some(
    (key) => !Object.is(before.facts[key], facts[key]),
  );
  kept.set(brandId, {
    facts: changed ? { ...before.facts, ...facts } : before.facts,
    readAt: part ? { ...before.readAt, [part]: Date.now() } : before.readAt,
  });
  if (changed) listeners.forEach((listener) => listener());
}

/** Whether a part was read in the last few minutes. */
export function isFactFresh(brandId: string, part: FactPart, now = Date.now()): boolean {
  const at = kept.get(brandId)?.readAt[part];
  return at !== undefined && now - at < FACTS_FRESH_MS;
}

/** For tests: a fresh visit. */
export function resetViewFacts() {
  kept.clear();
}

export function playbookFactOf(playbook: PlaybookView | null): PlaybookFact | null {
  return playbook
    ? {
        started: playbook.started,
        complete: playbook.complete,
        total: playbook.total,
        day: playbook.day,
      }
    : null;
}
