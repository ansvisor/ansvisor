/**
 * Staff's settings for the prompts AI writes for a workspace (00765): writing
 * on or off, its own monthly allowance instead of the plan's, and extra for
 * the month. Read by the server's lib/prompt-writing.js. A plain module, so
 * the `'use server'` action exports only its async function.
 */

/** Far past any contract: a slip of the keyboard is refused, not saved. */
export const MAX_WRITING = 1_000_000;

export interface PromptWritingSettings {
  enabled: boolean;
  /** Its own monthly allowance; null for the plan's. */
  monthly: number | null;
  /** Added until the month's count starts again. */
  extra: number;
}

export const WRITING_SOURCES = ['find', 'topics', 'keywords'] as const;
export type WritingSource = (typeof WRITING_SOURCES)[number];

/** What the account's page shows. */
export interface PromptWritingState {
  settings: PromptWritingSettings;
  /** The plan's allowance, or the trial's. */
  planMonthly: number;
  bySource: Record<WritingSource, { prompts: number; costUsd: number }>;
  resetsAt: string;
}

const isWhole = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_WRITING;

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/** The settings as the card sends them; null when anything isn't right. */
export function parsePromptWriting(input: unknown): PromptWritingSettings | null {
  const { enabled, monthly, extra } = record(input);
  if (typeof enabled !== 'boolean' || !isWhole(extra)) return null;
  if (monthly !== null && !isWhole(monthly)) return null;
  return { enabled, monthly, extra };
}

/** The settings from organizations.prompt_writing: anything else than its shape is none. */
export function writingFromStored(raw: unknown, now = new Date()): PromptWritingSettings {
  const stored = record(raw);
  const extra = record(stored.extra);
  const lasts = typeof extra.until === 'string' && new Date(extra.until) > now;
  return {
    enabled: stored.enabled !== false,
    monthly: isWhole(stored.monthly) ? stored.monthly : null,
    extra: lasts && isWhole(extra.prompts) ? extra.prompts : 0,
  };
}

/** The settings as organizations.prompt_writing keeps them; `until`, when extra ends. */
export function storedFromWriting(
  { enabled, monthly, extra }: PromptWritingSettings,
  until: Date,
): Record<string, unknown> {
  return {
    ...(enabled ? {} : { enabled: false }),
    ...(monthly === null ? {} : { monthly }),
    ...(extra > 0 ? { extra: { prompts: extra, until: until.toISOString() } } : {}),
  };
}

/** A number field: empty is `whenEmpty`, undefined for anything that isn't a whole number. */
export function writingFromInput<T>(text: string, whenEmpty: T): number | T | undefined {
  const typed = text.replace(/[\s.,]/g, '');
  if (typed === '') return whenEmpty;
  const value = /^\d+$/.test(typed) ? Number(typed) : NaN;
  return isWhole(value) ? value : undefined;
}
