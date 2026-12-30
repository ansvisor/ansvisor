/**
 * A workspace's automatic jobs (scale plan PR 6, 00631): the AI work that
 * runs by itself for it, which Ansvisor staff turn off or cap per calendar
 * month from its page on the staff Accounts page. Stored in
 * `organizations.automation_settings` as `{ [job]: { enabled, monthly_cap } }`;
 * a job with no entry is on with no cap. The server's nightly and periodic
 * jobs read it (server/src/lib/automation-jobs.js, the same keys).
 *
 * A plain module with no server imports: the card's client code and the
 * staff action (lib/actions/staff-automation.ts) both use it. The reads
 * with the service role are in loadAutomationJobs (lib/staff-accounts.ts).
 */

/**
 * The jobs staff set, in the card's order. Sentiment's switch also turns it
 * off or on for each of the workspace's brands (brands.sentiment_enabled),
 * and has no cap. Site Audit's cap counts every audit of the month, the
 * customer's own too; its switch stops the automatic ones
 * (applyAuditSetting, server/src/lib/plan-guard.js).
 */
export const AUTOMATION_JOBS = [
  'sentiment',
  'content_opportunities',
  'prompt_suggestions',
  'demand_analysis',
  'action_center',
  'competitor_timeline',
  'brand_facts',
  'page_opportunities',
  'site_audit',
] as const;

export type AutomationJob = (typeof AUTOMATION_JOBS)[number];

/** Whether a job takes a monthly cap: sentiment follows the answers tracked. */
export const hasCap = (job: AutomationJob) => job !== 'sentiment';

/** How many prompts a night the demand analysis takes at most (NIGHTLY_PROMPT_LIMIT, server/src/lib/volume-sweep.js), for its row. */
export const NIGHTLY_DEMAND_PROMPTS = 2000;

/** The highest monthly cap the card takes. */
export const MAX_MONTHLY_CAP = 1_000_000;

export interface AutomationSetting {
  enabled: boolean;
  /** null: no cap. */
  monthlyCap: number | null;
}

export type AutomationSettings = Record<AutomationJob, AutomationSetting>;

const DEFAULT_SETTING: AutomationSetting = { enabled: true, monthlyCap: null };

export const isAutomationJob = (value: unknown): value is AutomationJob =>
  typeof value === 'string' && (AUTOMATION_JOBS as readonly string[]).includes(value);

const isCap = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_MONTHLY_CAP;

/**
 * Every job's setting from the stored column: on with no cap unless its
 * entry says otherwise, as the server reads it.
 */
export function settingsFromStored(raw: unknown): AutomationSettings {
  const stored =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const settings = {} as AutomationSettings;
  for (const job of AUTOMATION_JOBS) {
    const entry = stored[job] as { enabled?: unknown; monthly_cap?: unknown } | undefined;
    settings[job] = {
      enabled: entry?.enabled !== false,
      monthlyCap: hasCap(job) && isCap(entry?.monthly_cap) ? entry.monthly_cap : null,
    };
  }
  return settings;
}

/**
 * The column's value for these settings: only the jobs set otherwise than
 * on with no cap, so a job left alone keeps today's behaviour.
 */
export function storedFromSettings(
  settings: AutomationSettings,
): Partial<Record<AutomationJob, { enabled: boolean; monthly_cap: number | null }>> {
  const stored: Partial<Record<AutomationJob, { enabled: boolean; monthly_cap: number | null }>> =
    {};
  for (const job of AUTOMATION_JOBS) {
    const { enabled, monthlyCap } = settings[job] ?? DEFAULT_SETTING;
    if (enabled && monthlyCap === null) continue;
    stored[job] = { enabled, monthly_cap: monthlyCap };
  }
  return stored;
}

/**
 * The settings the card sent, checked: every job once, `enabled` a boolean,
 * the cap null or a whole number from 0 to MAX_MONTHLY_CAP. Null for
 * anything else (an unknown job, a missing one, a cap of 2.5 or -1).
 */
export function parseAutomationSettings(input: unknown): AutomationSettings | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const entries = Object.entries(input as Record<string, unknown>);
  if (entries.length !== AUTOMATION_JOBS.length) return null;
  const settings = {} as AutomationSettings;
  for (const [job, value] of entries) {
    if (!isAutomationJob(job)) return null;
    if (!value || typeof value !== 'object') return null;
    const { enabled, monthlyCap } = value as { enabled?: unknown; monthlyCap?: unknown };
    if (typeof enabled !== 'boolean') return null;
    if (monthlyCap !== null && !(hasCap(job) && isCap(monthlyCap))) return null;
    settings[job] = { enabled, monthlyCap };
  }
  return settings;
}

/**
 * A cap as typed in the card: empty is no cap; otherwise a whole number from
 * 0 to MAX_MONTHLY_CAP, or undefined when it isn't one.
 */
export function capFromInput(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  if (!/^\d+$/.test(trimmed)) return undefined;
  const value = Number(trimmed);
  return isCap(value) ? value : undefined;
}

/**
 * The AI usage ledger's feature (prompt_improve_usage.feature) that only
 * this job's calls are written under, so its uses and cost can be told
 * apart. A job with none shares its feature with other work (brand facts'
 * 'quality' with Content's checks, opportunities' 'content' with drafts) or
 * isn't metered there, and the card shows "—".
 */
export const JOB_LEDGER_FEATURE: Partial<Record<AutomationJob, string>> = {
  action_center: 'action_center',
};

/** A job's AI uses and their cost over the usage window; null when they can't be told apart. */
export interface JobUsage {
  uses: number;
  costUsd: number;
}

/** How many of the workspace's brands have sentiment off. */
export interface SentimentBrands {
  total: number;
  off: number;
}

/** Whether a workspace's sentiment is on: not turned off for it, nor on its every brand. */
export const sentimentOn = (settings: AutomationSettings, brands: SentimentBrands) =>
  settings.sentiment.enabled && !(brands.total > 0 && brands.off === brands.total);

/** What the card reads for one workspace. */
export interface AutomationJobs {
  settings: AutomationSettings;
  usage: Record<AutomationJob, JobUsage | null>;
  sentimentBrands: SentimentBrands;
}
