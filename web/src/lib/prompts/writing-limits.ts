import type { PlanId } from '@/config/plans';

/**
 * The monthly allowance of prompts AI writes (owner, 2026-12-28), as the API
 * keeps it (server/src/lib/prompt-writing.js). A plain module, so the
 * `'use server'` actions export only their async functions.
 */

/** Prompts a month, by plan, as the server's MONTHLY_PROMPTS. */
export const MONTHLY_PROMPTS = { starter: 500, growth: 2_500, enterprise: 20_000 } as const;
/** A trial's, whatever the plan, as the server's TRIAL_MONTHLY_PROMPTS. */
export const TRIAL_MONTHLY_PROMPTS = 250;

/** The month's allowance is used. */
export const WRITING_LIMIT = 'writing_limit';
/** Ansvisor staff turned writing off for the workspace. */
export const WRITING_OFF = 'writing_off';
export type WritingRefusal = typeof WRITING_LIMIT | typeof WRITING_OFF;

export const isWritingRefusal = (code: unknown): code is WritingRefusal =>
  code === WRITING_LIMIT || code === WRITING_OFF;

export interface WritingUsage {
  limit: number;
  used: number;
  remaining: number;
  /** False while Ansvisor staff have writing off. */
  enabled: boolean;
  /** When the count starts again. */
  resetsAt: string;
}

/** The plans the limit's dialog shows beside "contact us": the workspace's own and larger. */
export function plansFrom(planId: PlanId): ('starter' | 'growth')[] {
  if (planId === 'starter') return ['starter', 'growth'];
  return planId === 'growth' ? ['growth'] : [];
}
