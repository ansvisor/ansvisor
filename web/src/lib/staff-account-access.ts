import type { Json } from '@/types/supabase';
import { PLANS, type Feature } from '@/config/plans';
import { accountTrialOf, type AccountTrial } from '@/lib/account-trial';
import {
  HAND_OVER_DAYS,
  HAND_OVER_MAX_DAYS,
  handOverEnd,
  handOverEnded,
  handOverOf,
} from '@/lib/hand-over';
import { AUTOMATION_JOBS } from '@/lib/staff-automation';
import { TRIAL_PROMPTS } from '@/lib/simulation/access';
import { overridesOf } from '@/lib/staff-plan-overrides';

/**
 * What an account set up by hand may do (owner, 2026-12-31), as the staff's
 * Accounts page sets it: closed, read only, a trial's rights, or everything. Plain
 * module: the card and its action both read it.
 */
export const ACCESS_LEVELS = ['closed', 'read_only', 'trial', 'full'] as const;
export type AccessLevel = (typeof ACCESS_LEVELS)[number];

/** The rights in the card's order, each counted over the whole trial but `tracked`. */
export const TRIAL_RIGHTS = [
  { key: 'tracked', preset: 100, max: 5_000 },
  { key: 'addedPrompts', preset: 100, max: 5_000 },
  { key: 'promptSuggestions', preset: 100, max: 5_000 },
  { key: 'contentSuggestions', preset: 10, max: 500 },
  { key: 'contents', preset: 10, max: 500 },
  { key: 'audits', preset: 25, max: 1_000 },
  { key: 'chatQuestions', preset: 20, max: 5_000 },
  { key: 'aiUsd', preset: 5, max: 500 },
  // Shown and set only with the customer simulation on (SIMULATION_ENABLED).
  { key: 'simulatedPrompts', preset: TRIAL_PROMPTS, max: 500 },
] as const;
export type TrialRight = (typeof TRIAL_RIGHTS)[number]['key'];

/** What stays closed in a trial unless staff open it. */
export const TRIAL_CLOSED = ['exports', 'api', 'agents', 'daily', 'weeklyAudit'] as const;
export type TrialClosed = (typeof TRIAL_CLOSED)[number];

export interface AccountAccess {
  level: AccessLevel;
  /** Without `simulatedPrompts` where the card doesn't show it: what was set stays. */
  rights: Record<Exclude<TrialRight, 'simulatedPrompts'>, number> & { simulatedPrompts?: number };
  /** The switches that are closed. */
  closed: TrialClosed[];
  /** Days a trial is open from the customer's first sign-in; null for no end. */
  days: number | null;
}

/** The access as stored, with where a trial's days stand. */
export interface AccountAccessState extends AccountAccess {
  /** The customer opened the trial then; null before, or without one. */
  opened: string | null;
  until: string | null;
  ended: boolean;
}

/** The plan features each switch takes away. */
const CLOSED_FEATURES: Partial<Record<TrialClosed, readonly Feature[]>> = {
  exports: ['answer_export', 'warehouse_export'],
  api: ['api_access', 'log_stream', 'slack_notifications', 'slack_approvals', 'crm_integrations'],
  agents: ['ai_agent'],
};

/** Keys of plan_overrides a trial writes, taken out again when it ends. */
const TRIAL_KEYS = [
  'trial',
  'handOver',
  'maxPrompts',
  'maxOpportunitiesPerMonth',
  'maxBriefGenerations',
  'maxSiteAudits',
  'maxDailyOnDemand',
  'maxVolumeAnalyses',
  'maxBrands',
  'maxStorageGb',
  'improveMonthlyBudgetUsd',
  'features',
  // A deal's (lib/simulation/access.ts), which a trial doesn't keep.
  'simulatedPrompts',
] as const;

const PRESET = Object.fromEntries(TRIAL_RIGHTS.map((r) => [r.key, r.preset])) as Record<
  TrialRight,
  number
>;

/** An access with every setting as it starts, for a caller that only sets the level. */
export const DEFAULT_ACCESS: Omit<AccountAccess, 'level'> = {
  rights: PRESET,
  closed: [...TRIAL_CLOSED],
  days: null,
};

/** The access as the card sends it; null when anything isn't right. */
export function parseAccess(input: unknown): AccountAccess | null {
  const { level, rights, closed, days } = (input ?? {}) as Partial<
    Record<keyof AccountAccess, unknown>
  >;
  if (!(ACCESS_LEVELS as readonly unknown[]).includes(level)) return null;
  if (!Array.isArray(closed) || !closed.every((c) => TRIAL_CLOSED.includes(c))) return null;
  if (!rights || typeof rights !== 'object') return null;
  if (
    days !== null &&
    (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > HAND_OVER_MAX_DAYS)
  ) {
    return null;
  }
  const checked = {} as Record<TrialRight, number>;
  for (const { key, max } of TRIAL_RIGHTS) {
    const value = (rights as Record<string, unknown>)[key];
    if (key === 'simulatedPrompts' && value === undefined) continue;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max) {
      return null;
    }
    checked[key] = value;
  }
  return {
    level: level as AccessLevel,
    rights: checked,
    closed: TRIAL_CLOSED.filter((c) => closed.includes(c)),
    days,
  };
}

/** An organization row's columns the access is kept in. */
export interface AccessRow {
  subscription_status: string | null;
  plan_overrides: unknown;
  automation_settings: unknown;
  prompt_writing: unknown;
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? { ...(value as Record<string, unknown>) }
    : {};

/** The access as stored; the presets where no trial was set yet. */
export function accessOf(row: AccessRow, active: boolean): AccountAccessState {
  const overrides = overridesOf(row.plan_overrides);
  const trial = accountTrialOf(overrides);
  const handOver = handOverOf(overrides);
  // A trial whose days are over stopped by itself: still a trial, to give more days.
  const ended = !active && handOverEnded(handOver);
  const level: AccessLevel = active
    ? trial
      ? 'trial'
      : 'full'
    : handOver?.access === 'closed'
      ? 'closed'
      : ended
        ? 'trial'
        : 'read_only';
  const clock = {
    days: handOver ? handOver.days : trial ? null : HAND_OVER_DAYS,
    opened: handOver?.opened ?? null,
    until: handOver?.until ?? null,
    ended,
  };
  if (!trial) return { level, rights: { ...PRESET }, closed: [...TRIAL_CLOSED], ...clock };
  const limit = (key: string, preset: number) =>
    typeof overrides[key] === 'number' ? (overrides[key] as number) : preset;
  const features = Array.isArray(overrides.features) ? overrides.features : [];
  const jobs = record(row.automation_settings);
  const off = (job: string) => record(jobs[job]).enabled === false;
  return {
    level,
    ...clock,
    rights: {
      tracked: limit('maxPrompts', PRESET.tracked),
      addedPrompts: trial.addedPrompts,
      promptSuggestions:
        (record(row.prompt_writing).monthly as number | undefined) ?? PRESET.promptSuggestions,
      contentSuggestions: limit('maxOpportunitiesPerMonth', PRESET.contentSuggestions),
      contents: trial.contents,
      audits: limit('maxSiteAudits', PRESET.audits),
      chatQuestions: trial.chatQuestions,
      aiUsd: limit('improveMonthlyBudgetUsd', PRESET.aiUsd),
      simulatedPrompts: trial.simulatedPrompts ?? PRESET.simulatedPrompts,
    },
    closed: TRIAL_CLOSED.filter((c) =>
      c === 'daily'
        ? off('action_center')
        : c === 'weeklyAudit'
          ? off('site_audit')
          : !(CLOSED_FEATURES[c] ?? []).some((f) => features.includes(f)),
    ),
  };
}

/** The daily work by itself a trial does without; sentiment reads answers already paid for. */
const DAILY_JOBS = AUTOMATION_JOBS.filter((job) => job !== 'sentiment' && job !== 'site_audit');

/**
 * The columns an access writes. A trial that was on keeps when it started;
 * leaving one takes out the limits a trial sets, so the account's platforms
 * and its other own limits stay.
 */
export function accessColumns(
  row: AccessRow,
  access: AccountAccess,
  now: Date,
): { plan_overrides: Json; automation_settings: Json; prompt_writing: Json } {
  const columns = accessValues(row, access, now);
  return columns as { plan_overrides: Json; automation_settings: Json; prompt_writing: Json };
}

function accessValues(
  row: AccessRow,
  { level, rights, closed, days }: AccountAccess,
  now: Date,
): Record<keyof Omit<AccessRow, 'subscription_status'>, unknown> {
  const before = overridesOf(row.plan_overrides);
  const was = accountTrialOf(before);
  const handOver = handOverOf(before);
  // Closed or read only over a trial keeps its settings, and its days, for when it opens again.
  if (level === 'closed' || level === 'read_only') {
    return {
      plan_overrides: {
        ...before,
        handOver: { days, opened: null, until: null, ...handOver, access: level },
      },
      automation_settings: row.automation_settings,
      prompt_writing: row.prompt_writing,
    };
  }
  if (level === 'full' && !was) {
    const own = { ...before };
    delete own.handOver;
    return {
      plan_overrides: Object.keys(own).length > 0 ? own : null,
      automation_settings: row.automation_settings,
      prompt_writing: row.prompt_writing,
    };
  }
  const kept = { ...before };
  if (was || level === 'trial') for (const key of TRIAL_KEYS) delete kept[key];
  const jobs = record(row.automation_settings);
  const writing = record(row.prompt_writing);
  if (was) {
    for (const job of [...DAILY_JOBS, 'site_audit']) delete jobs[job];
    delete writing.monthly;
    delete writing.enabled;
  }
  if (level === 'full') {
    return {
      plan_overrides: Object.keys(kept).length > 0 ? kept : null,
      automation_settings: jobs,
      prompt_writing: writing,
    };
  }
  const trial: AccountTrial = {
    since: was?.since ?? now.toISOString(),
    addedPrompts: rights.addedPrompts,
    contents: rights.contents,
    chatQuestions: rights.chatQuestions,
    simulatedPrompts: rights.simulatedPrompts ?? was?.simulatedPrompts,
    // Files and reports made in the app; the plan features below are its big exports.
    ...(closed.includes('exports') && { filesClosed: true as const }),
  };
  const withheld = new Set(closed.flatMap((c) => CLOSED_FEATURES[c] ?? []));
  if (closed.includes('daily')) for (const job of DAILY_JOBS) jobs[job] = { enabled: false };
  if (closed.includes('weeklyAudit')) jobs.site_audit = { enabled: false };
  return {
    plan_overrides: {
      ...kept,
      trial,
      handOver: {
        access: 'trial',
        days,
        opened: handOver?.opened ?? null,
        until: handOverEnd(handOver?.opened ?? null, days),
      },
      maxBrands: 1,
      maxPrompts: rights.tracked,
      maxOpportunitiesPerMonth: rights.contentSuggestions,
      maxBriefGenerations: rights.contents,
      maxSiteAudits: rights.audits,
      maxDailyOnDemand: rights.tracked,
      maxVolumeAnalyses: rights.tracked,
      maxStorageGb: 1,
      improveMonthlyBudgetUsd: rights.aiUsd,
      features: PLANS.enterprise.limits.features.filter((f) => !withheld.has(f)),
    },
    automation_settings: jobs,
    prompt_writing: { ...writing, monthly: rights.promptSuggestions },
  };
}
