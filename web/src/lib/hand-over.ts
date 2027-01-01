/**
 * An account a brand was handed over to (owner, 2026-12-31), as staff left
 * it: closed, read only, or a trial for so many days from the first sign-in.
 * Kept in organizations.plan_overrides as `handOver`; the server ends a trial
 * past its last day (server/src/lib/hand-over-end.js). An account open in
 * full has none. Plain module: the browser, the actions and the layout read it.
 */

export const HAND_OVER_ACCESS = ['closed', 'read_only', 'trial'] as const;
export type HandOverAccess = (typeof HAND_OVER_ACCESS)[number];

export interface HandOver {
  access: HandOverAccess;
  /** Days a trial is open from the first sign-in; null for no end. */
  days: number | null;
  /** The customer's first sign-in while the trial was open. */
  opened: string | null;
  /** When the trial ends; null until it is opened, or without an end. */
  until: string | null;
}

/** The days a trial is given unless staff say otherwise, and the most. */
export const HAND_OVER_DAYS = 14;
export const HAND_OVER_MAX_DAYS = 365;

const DAY_MS = 24 * 3600_000;

const dateOf = (value: unknown): string | null =>
  typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;

/** The hand-over in plan_overrides; null for anything not of its shape. */
export function handOverOf(overrides: unknown): HandOver | null {
  const raw = (overrides as { handOver?: unknown } | null | undefined)?.handOver as
    | Partial<Record<keyof HandOver, unknown>>
    | null
    | undefined;
  if (!raw || typeof raw !== 'object') return null;
  if (!(HAND_OVER_ACCESS as readonly unknown[]).includes(raw.access)) return null;
  const days = raw.days;
  return {
    access: raw.access as HandOverAccess,
    days: typeof days === 'number' && Number.isInteger(days) && days > 0 ? days : null,
    opened: dateOf(raw.opened),
    until: dateOf(raw.until),
  };
}

/** The last moment of a trial of `days` opened then; null without an end, or not opened yet. */
export function handOverEnd(opened: string | null, days: number | null): string | null {
  return opened && days ? new Date(Date.parse(opened) + days * DAY_MS).toISOString() : null;
}

/** Whether a trial's days are over. */
export function handOverEnded(handOver: HandOver | null, now: number = Date.now()): boolean {
  return (
    handOver?.access === 'trial' && handOver.until !== null && Date.parse(handOver.until) <= now
  );
}
