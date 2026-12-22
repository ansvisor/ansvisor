/**
 * What Ansvisor staff's Sentiment page shows (/dashboard/admin/sentiment).
 * From 12 Dec 2026 every sentiment analysis failed and tracking saved each
 * answer naming a brand as neutral (server/src/lib/sentiment.js). The API
 * server keeps, in its memory, the last day's analyses and failures with the
 * last failure (server/src/lib/sentiment-failures.js) and runs the repair
 * the page starts (server/src/lib/sentiment-repair-job.js), both behind
 * /api/internal/sentiment-repair (lib/sentiment-repair-status.ts reads it,
 * lib/actions/sentiment-repair.ts starts a job). Here: the limits, the
 * shapes and the checks they share. Plain module, safe in the browser.
 */

/** The first day the outage saved answers neutral: the range's default start. */
export const REPAIR_FIRST_DAY = '2026-12-12';
/** The cap a run starts with, and the most the API takes (routes/internal-sentiment-repair.js). */
export const REPAIR_DEFAULT_MAX_CALLS = 20_000;
export const REPAIR_MAX_CALLS = 100_000;
/** The longest range, in days, as the API takes it. */
export const REPAIR_MAX_DAYS = 366;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Whether `text` is a real day written 'YYYY-MM-DD'. */
export function isDay(text: unknown): text is string {
  if (typeof text !== 'string' || !DAY.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

/** Days from `from` through `to`, both included. */
export function daysBetween(from: string, to: string): number {
  return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;
}

/** One model's failure in an analysis (server: sentiment.js failureStep). */
export interface FailureStep {
  /** 'decider': the decision model; 'chat': the chat model. */
  step: 'decider' | 'chat';
  provider: string;
  model: string | null;
  status: number | null;
  message: string;
}

/**
 * One model's analyses, the tokens it reported (its thinking in the output)
 * and their estimated USD at list price (server: addSentimentUsage).
 */
export interface ModelUsage {
  analyses: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

/** Each model's usage, by "provider/model". */
export type SentimentUsage = Record<string, ModelUsage>;

/** The API server's last day of analyses (server: sentimentTally). */
export interface SentimentTally {
  analysed: number;
  failed: number;
  hours: number;
  lastError: string | null;
  lastErrorAt: string | null;
  lastSteps: FailureStep[];
  /** Absent from a server on a release before the cost counter. */
  usage?: SentimentUsage;
}

/** A job's totals as the server keeps them (sentiment-repair.js run()). */
export interface RepairTotals {
  brands?: number;
  toCheck?: number;
  checked?: number;
  positive?: number;
  negative?: number;
  unchanged?: number;
  failed?: number;
  corrected?: number;
  movedMeanwhile?: number;
  daysSkipped?: number;
  refreshFailed?: number;
  stopped?: 'cap' | 'failing' | null;
  lastError?: string | null;
}

export interface RepairJob {
  id: string;
  /** 'count': a dry run, no model call and no write; 'run': the repair. */
  kind: 'count' | 'run';
  status: 'running' | 'done' | 'failed';
  startedBy: string;
  from: string;
  to: string;
  maxCalls: number;
  totals: RepairTotals;
  /** What a run's analyses cost; absent from a server before the cost counter. */
  usage?: SentimentUsage;
  lines: string[];
  error: string | null;
  startedAt: string;
  updatedAt: string;
  finishedAt: string | null;
}

/** GET /api/internal/sentiment-repair/status. */
export interface SentimentRepairStatus {
  serverStartedAt: string;
  tally: SentimentTally;
  /** Latest first, the running one included. */
  jobs: RepairJob[];
}

/** What a failure asks of a person, read from its status and message. */
export type FailureCause = 'key' | 'credit' | 'missing';

/**
 * Whether a failed step is a refused key, an account out of credit or no
 * key on the server: problems only whoever holds the provider's account (or
 * runs the server) can fix, which a repair run can't get past.
 */
export function failureCause(step: Pick<FailureStep, 'status' | 'message'>): FailureCause | null {
  const message = step.message.toLowerCase();
  if (message.includes('not configured')) return 'missing';
  if (
    step.status === 402 ||
    /\b(?:credit|credits|quota|balance|billing|insufficient funds)\b/.test(message)
  ) {
    return 'credit';
  }
  if (
    step.status === 401 ||
    step.status === 403 ||
    /\b(?:api key|unauthori[sz]ed|no auth credentials|forbidden)\b/.test(message)
  ) {
    return 'key';
  }
  return null;
}

const PROVIDER_NAMES: Record<string, string> = {
  openrouter: 'OpenRouter',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google',
  pplx: 'Perplexity',
};

/** A provider's name as people know it. */
export const providerName = (provider: string) => PROVIDER_NAMES[provider] ?? provider;
