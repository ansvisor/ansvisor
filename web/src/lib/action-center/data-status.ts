/**
 * Today's data status (AC maturity plan, PR 4): how far a brand's data has
 * come, and the findings watched ("İzleniyor") until their evidence is
 * mature. The nightly run works it out (server action-center/maturity.js)
 * and keeps it with the night's record, signal_runs.detail.actions.maturity;
 * this reads that record, trusting none of its shape.
 */

/** `lasting`: nightly passes the finding has lasted (Plan v3, item 8). */
export type MaturityUnit = 'runs' | 'days' | 'nights' | 'lasting';

export interface MaturityWait {
  unit: MaturityUnit;
  /** For a `days` wait: the trend source, such as search_console. */
  source?: string;
  have: number;
  need: number;
}

export interface WatchedFinding {
  /** The action's kind (definition id) the finding would open. */
  kind: string;
  /** Signals behind it. */
  signals: number;
  wait: MaturityWait;
}

export interface TodayDataStatus {
  /** The brand's tracking runs, and the runs AI-answer actions wait for. */
  runs: { have: number; need: number };
  /** Watched findings, the most important first. */
  watching: WatchedFinding[];
}

const UNITS: readonly MaturityUnit[] = ['runs', 'days', 'nights', 'lasting'];

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const count = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;

function waitOf(value: unknown): MaturityWait | null {
  const wait = record(value);
  if (!wait) return null;
  const unit = UNITS.find((u) => u === wait.unit);
  const have = count(wait.have);
  const need = count(wait.need);
  if (!unit || have === null || !need) return null;
  const source = typeof wait.source === 'string' && wait.source ? wait.source : undefined;
  return { unit, ...(source ? { source } : {}), have, need };
}

/**
 * The data status a night's record keeps, or null when it keeps none (a
 * night before PR 4, or one whose maturity read failed).
 *
 * @param detail signal_runs.detail
 */
export function parseDataStatus(detail: unknown): TodayDataStatus | null {
  const maturity = record(record(record(detail)?.actions)?.maturity);
  const runs = record(maturity?.runs);
  const have = count(runs?.have);
  const need = count(runs?.need);
  if (!maturity || have === null || !need) return null;
  const watching = (Array.isArray(maturity.watching) ? maturity.watching : [])
    .map((item): WatchedFinding | null => {
      const found = record(item);
      const wait = waitOf(found?.wait);
      if (!found || typeof found.kind !== 'string' || !found.kind || !wait) return null;
      return { kind: found.kind, signals: count(found.signals) ?? 0, wait };
    })
    .filter((item): item is WatchedFinding => item !== null);
  return { runs: { have, need }, watching };
}

/** Whether Today shows it: while the data builds up, or a finding is watched. */
export function showsDataStatus(status: TodayDataStatus | null): status is TodayDataStatus {
  return Boolean(status && (status.runs.have < status.runs.need || status.watching.length > 0));
}
