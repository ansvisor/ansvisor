import type { Plan } from '@/config/plans';
import type { ContractPlanId } from '@/lib/agency-plans';

/**
 * Pitch projects (00677, #3644; owner, 2026-12-23): an agency shows a
 * prospect their AI visibility before the deal with a brand that tracks and
 * reports like any other for PITCH_DAYS, with PITCH_PROMPT_CAP prompts of
 * its own, and that never counts against the plan's brands or prompt
 * locations (org_brand_count, org_prompt_location_usage). Converted, it is
 * an ordinary brand and keeps everything; left alone, its tracking stops when
 * it ends and the server deletes it PITCH_GRACE_DAYS later. Staff may extend
 * one once by PITCH_EXTENSION_DAYS. A website pitched in a workspace can't be
 * pitched there again for PITCH_DOMAIN_COOLDOWN_DAYS.
 *
 * Agency plans have them (PITCH_LIMITS); Ansvisor staff can give another
 * Enterprise workspace its own numbers (plan_overrides.maxPitchProjects and
 * maxPitchesPerMonth). Plain module: the brand and prompt actions, the
 * screens and the staff page read it.
 */

export const PITCH_DAYS = 7;
export const PITCH_EXTENSION_DAYS = 7;
export const PITCH_GRACE_DAYS = 14;
export const PITCH_DOMAIN_COOLDOWN_DAYS = 90;

/**
 * Active prompts a pitch tracks, each in one location, once a day. The one
 * value: SQL's pitch_prompt_cap() is the same (its test reads the migration).
 */
export const PITCH_PROMPT_CAP = 25;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface PitchLimits {
  /** Pitches running at once. 0 = none. */
  atOnce: number;
  /** Pitches started in a calendar month (UTC). */
  perMonth: number;
}

export const NO_PITCHES: PitchLimits = Object.freeze({ atOnce: 0, perMonth: 0 });

/** The agency plans' own (owner, 2026-12-13 and 12-23). */
export const PITCH_LIMITS: Readonly<Record<ContractPlanId, PitchLimits>> = Object.freeze({
  agency_10: { atOnce: 3, perMonth: 10 },
  agency_25: { atOnce: 5, perMonth: 25 },
});

const count = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;

/**
 * A workspace's pitch limits: staff's own numbers when its plan's overrides
 * set them, else its agency plan's, else none. Self-hosted has none: it has
 * no brand limit to stay outside of.
 */
export function pitchLimitsOf(plan: Plan): PitchLimits {
  if (plan.id === 'self_hosted') return NO_PITCHES;
  const base = plan.contractPlan ? PITCH_LIMITS[plan.contractPlan] : NO_PITCHES;
  const limits = plan.limits as unknown as Record<string, unknown>;
  return {
    atOnce: count(limits.maxPitchProjects) ?? base.atOnce,
    perMonth: count(limits.maxPitchesPerMonth) ?? base.perMonth,
  };
}

export interface PitchUsage {
  running: number;
  startedThisMonth: number;
}

/** Why a new pitch can't start, or null when it can. */
export type PitchRefusal = 'not_offered' | 'running_full' | 'month_full';

export function pitchRefusal(limits: PitchLimits, usage: PitchUsage): PitchRefusal | null {
  if (limits.atOnce <= 0 || limits.perMonth <= 0) return 'not_offered';
  if (usage.running >= limits.atOnce) return 'running_full';
  if (usage.startedThisMonth >= limits.perMonth) return 'month_full';
  return null;
}

/** When a pitch started at `start` ends. */
export function pitchExpiresAt(start: Date): Date {
  return new Date(start.getTime() + PITCH_DAYS * DAY_MS);
}

/** When an ended pitch, unconverted, is deleted. */
export function pitchDeletesAt(expiresAt: Date): Date {
  return new Date(expiresAt.getTime() + PITCH_GRACE_DAYS * DAY_MS);
}

export type PitchState =
  | { kind: 'brand' }
  | { kind: 'running'; expiresAt: Date; daysLeft: number }
  | { kind: 'ended'; expiresAt: Date; deletesAt: Date };

/**
 * Where a brand stands: an ordinary brand (no pitch_expires_at), a pitch
 * running with its days left (a part of a day counts as one, so its last
 * day reads "1 day left"), or an ended one with the day it is deleted.
 */
export function pitchState(
  pitchExpiresAt: string | null | undefined,
  now = new Date(),
): PitchState {
  if (!pitchExpiresAt) return { kind: 'brand' };
  const expiresAt = new Date(pitchExpiresAt);
  if (Number.isNaN(expiresAt.getTime())) return { kind: 'brand' };
  const left = expiresAt.getTime() - now.getTime();
  if (left > 0) return { kind: 'running', expiresAt, daysLeft: Math.ceil(left / DAY_MS) };
  return { kind: 'ended', expiresAt, deletesAt: pitchDeletesAt(expiresAt) };
}

/**
 * A website as the 90-day rule compares it: lower case, no scheme, no
 * leading "www.", no path, port or trailing dot. Empty when nothing is left.
 */
export function pitchDomain(website: string): string {
  return website
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/:\d+$/, '')
    .replace(/\.$/, '')
    .replace(/^www\./, '');
}

/** The earliest start of a pitch that still blocks the same website. */
export function pitchDomainCooldownStart(now = new Date()): Date {
  return new Date(now.getTime() - PITCH_DOMAIN_COOLDOWN_DAYS * DAY_MS);
}

/**
 * The plan a pitch brand's prompts are measured against: the workspace's,
 * with the pitch's own allowance as its prompt locations. Its usage is the
 * pitch's own prompts, never the workspace's.
 */
export function pitchPromptPlan(plan: Plan): Plan {
  return { ...plan, limits: { ...plan.limits, maxPrompts: PITCH_PROMPT_CAP } };
}

/** Whether a database error is the pitch prompt guard's (00677). */
export function isPitchPromptError(message: string | null | undefined): boolean {
  return /pitch_prompt_(limit|rules)/.test(message ?? '');
}
