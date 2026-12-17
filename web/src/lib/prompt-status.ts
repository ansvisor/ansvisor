/**
 * A tracked prompt's Status (active, new, paused or waiting) and the Status
 * filter, kept apart from the usage cards so the server can filter the
 * prompts table the same way the browser does (prompt-table.ts).
 */

/** How long a tracked prompt reads as New after it is added. */
export const NEW_PROMPT_MS = 24 * 60 * 60 * 1000;

/**
 * A row's Status: paused, new (tracked and added within the last day),
 * active, or waiting for a spot (saved past the plan's limit, not tracked;
 * 00535).
 */
export type PromptStatus = 'active' | 'new' | 'paused' | 'waiting';

/** What a row's Status is read from. `waitingSince` is set while it waits for a spot. */
export type StatusFields = { isActive: boolean; createdAt: string; waitingSince?: string | null };

/**
 * Which rows the table shows; set by the This brand cards or the Status
 * filter. It opens on Tracked: every prompt being tracked, Active and New.
 */
export type PromptStatusFilter = 'tracked' | PromptStatus | 'all';

export function promptStatus(prompt: StatusFields, now: number): PromptStatus {
  if (!prompt.isActive) return prompt.waitingSince ? 'waiting' : 'paused';
  return now - Date.parse(prompt.createdAt) < NEW_PROMPT_MS ? 'new' : 'active';
}

export function matchesStatusFilter(
  prompt: StatusFields,
  filter: PromptStatusFilter,
  now: number,
): boolean {
  if (filter === 'all') return true;
  const status = promptStatus(prompt, now);
  return filter === 'tracked' ? status === 'active' || status === 'new' : status === filter;
}

/**
 * The table's default order: prompts added within the last day lead, newest
 * first, then the rest as sorted. New prompts have no answers yet, so a
 * performance sort alone would sink them to the bottom.
 */
export function newFirst<T extends { isActive: boolean; createdAt: string }>(
  sorted: T[],
  now: number,
): T[] {
  const isNew = (p: T) => promptStatus(p, now) === 'new';
  const added = (p: T) => Date.parse(p.createdAt);
  return [
    ...sorted.filter(isNew).sort((a, b) => added(b) - added(a)),
    ...sorted.filter((p) => !isNew(p)),
  ];
}

/** How many rows each filter shows, for the table's title. */
export function countByStatus(
  prompts: StatusFields[],
  now: number,
): Record<PromptStatusFilter, number> {
  const counts: Record<PromptStatusFilter, number> = {
    tracked: 0,
    active: 0,
    new: 0,
    paused: 0,
    waiting: 0,
    all: prompts.length,
  };
  for (const p of prompts) counts[promptStatus(p, now)] += 1;
  counts.tracked = counts.active + counts.new;
  return counts;
}
