/**
 * Visibility › Overview's "Ansvisor this month for you" card (Plan v3 item
 * 4): the month's completed Action Center actions, who did them, the time
 * they saved (an estimate, and labelled so), the prompts whose position rose
 * and the last three with their measured result. Pure: the server action in
 * lib/actions/insights-this-month.ts reads the rows, the card words them.
 *
 * Every number is read, except the time saved: that one sums the time
 * estimates the task writer put on each task (action_tasks.details.effort,
 * "~2h") for the actions an agent did or helped with, and the card says
 * "estimated" with this method behind its (i).
 */

import { parseImproveOutcome } from '@/lib/improve-outcome';
import { buildPositionCell, type PlatformPositionRow } from '@/lib/prompt-position-summary';
import type { ActionCategory } from '@/lib/action-center/registry';

/** The last completed actions the card lists. */
export const THIS_MONTH_FEED = 3;
/** The measured results Actions › Summary lists. */
export const THIS_MONTH_MEASURED = 5;

/** A day's work in minutes, for an estimate given in days ("~1 day"). */
const WORKDAY_MINUTES = 8 * 60;

/** The month so far, in the browser's time: its first instant to now. */
export function monthSoFar(now: Date): { from: string; to: string } {
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  return { from: start.toISOString(), to: now.toISOString() };
}

const UNIT_MINUTES: [RegExp, number][] = [
  [/^(m|min|mins|minute|minutes|dk|dak|dakika|minuten|minuti|minutos|分|분)$/, 1],
  [
    /^(h|hr|hrs|hour|hours|sa|saat|std|stunde|stunden|heure|heures|ora|ore|hora|horas|uur|godz|時間|小时|시간)$/,
    60,
  ],
  [
    /^(d|day|days|gün|tag|tage|jour|jours|giorno|giorni|día|días|dia|dias|dag|dagen|日|天|일)$/,
    WORKDAY_MINUTES,
  ],
];

/**
 * A task's time estimate in minutes, as the task writer words it: "~2h",
 * "~30 min", "1–2 hours" (the lower end: never more than it says), "~1 day"
 * (a workday). Null for anything else, which the estimate leaves out.
 */
export function parseEffortMinutes(text: string | null | undefined): number | null {
  if (typeof text !== 'string') return null;
  const match = text
    .trim()
    .toLowerCase()
    .match(/^[~≈±]?\s*(\d+(?:[.,]\d+)?)\s*(?:[-–—]\s*\d+(?:[.,]\d+)?)?\s*([\p{L}]+)\.?$/u);
  if (!match) return null;
  const amount = Number(match[1].replace(',', '.'));
  const unit = UNIT_MINUTES.find(([pattern]) => pattern.test(match[2]));
  if (!unit || !Number.isFinite(amount) || amount <= 0) return null;
  return Math.round(amount * unit[1]);
}

/** A completed action as the action reads it (actions, 00084 onwards). */
export interface CompletedActionRow {
  id: string;
  action_no: number;
  brand_no: number | null;
  kind: string;
  category: string;
  payload: Record<string, unknown> | null;
  completed_at: string;
  position_outcome: unknown;
  validation: {
    metrics?: { metric?: string; before?: number | null; after?: number | null }[];
    readings?: unknown[];
  } | null;
}

/** What the impact ledger and the agent runs say about one action. */
export interface ActionWork {
  /** Its ship events' execution modes (ship_events.execution_mode). */
  shipModes: string[];
  /** An agent run on it finished (chat_agent_runs.status = done). */
  agentRunDone: boolean;
  /** Its tasks' time estimates, as written (action_tasks.details.effort). */
  efforts: (string | null)[];
}

/**
 * Done by an agent on its own when the ledger says an agent shipped it
 * (execution_mode automated, as ship.js writes an agent's own send); any
 * other completed action was done with the person: they approved what an
 * agent made, or did it themselves.
 */
export function creditOf(work: ActionWork | undefined): 'agent' | 'you' {
  return work?.shipModes.includes('automated') ? 'agent' : 'you';
}

/** An agent did the work or prepared it: an automated or assisted ship, or a finished run. */
export function agentHelped(work: ActionWork | undefined): boolean {
  if (!work) return false;
  return work.agentRunDone || work.shipModes.some((m) => m === 'automated' || m === 'assisted');
}

/** The measured result a feed row shows. */
export type FeedResult =
  /** An Improve action's position on one platform, before and after (PROMPT-008). */
  | { kind: 'rank'; platform: string; before: number; after: number }
  /** Citations before and after, as the validation sweep read them. */
  | { kind: 'citations'; before: number; after: number }
  /** Completed, not read yet. */
  | { kind: 'measuring' };

/**
 * The best measured result of a completed action: the platform where its
 * position rose most, else its citations when they rose, else Measuring
 * while nothing has read it yet. Null when it was read and nothing rose:
 * the card claims nothing it didn't measure.
 */
export function feedResultOf(row: CompletedActionRow): FeedResult | null {
  const outcome = parseImproveOutcome(row.position_outcome);
  let best: Extract<FeedResult, { kind: 'rank' }> | null = null;
  for (const p of outcome?.platforms ?? []) {
    const before = p.before.mentionPosition;
    const after = p.after?.mentionPosition ?? null;
    if (p.verdict !== 'improved' || before === null || after === null) continue;
    const from = Math.round(before);
    const to = Math.max(1, Math.round(after));
    if (to >= from) continue;
    if (!best || from - to > best.before - best.after) {
      best = { kind: 'rank', platform: p.platform, before: from, after: to };
    }
  }
  if (best) return best;

  const citations = (row.validation?.metrics ?? []).find((m) => m?.metric === 'citations');
  const before = typeof citations?.before === 'number' ? citations.before : null;
  const after = typeof citations?.after === 'number' ? citations.after : null;
  if (after !== null && after > (before ?? 0)) {
    return { kind: 'citations', before: Math.max(0, before ?? 0), after };
  }

  const measured =
    (outcome?.platforms.length ?? 0) > 0 ||
    (row.validation?.metrics?.length ?? 0) > 0 ||
    (row.validation?.readings?.length ?? 0) > 0;
  return measured ? null : { kind: 'measuring' };
}

/** A completed action as the feed lists it. */
export interface ThisMonthFeedItem {
  id: string;
  actionNo: number;
  brandNo: number | null;
  kind: string;
  category: ActionCategory;
  payload: Record<string, unknown>;
  completedAt: string;
  credit: 'agent' | 'you';
  result: FeedResult | null;
}

/** One platform's prompts whose position rose. */
export interface MovedUpPlatform {
  platform: string;
  count: number;
}

export interface ThisMonthWork {
  completed: number;
  byAgents: number;
  withYou: number;
  /** Of withYou, those an agent prepared or helped with and a person approved or finished. */
  withAgentHelp: number;
  /** The estimate, in minutes; null when no task it counts has an estimate. */
  savedMinutes: number | null;
  /** Prompts whose rounded position rose against the period before; null when unread. */
  movedUp: { count: number; platforms: MovedUpPlatform[] } | null;
  recent: ThisMonthFeedItem[];
  /** The latest completed actions with a measured gain (a rank or citations), at most THIS_MONTH_MEASURED. */
  measured: ThisMonthFeedItem[];
  /** Open actions (new, in progress, on hold): Action Center's own count. */
  open: number;
  /** More completed actions than a read takes: the counts are its first ones. */
  capped: boolean;
}

/** The estimate: the task estimates of every action an agent did or helped with. */
export function savedMinutesOf(
  rows: Pick<CompletedActionRow, 'id'>[],
  work: ReadonlyMap<string, ActionWork>,
): number | null {
  let total = 0;
  let counted = false;
  for (const row of rows) {
    const w = work.get(row.id);
    if (!agentHelped(w)) continue;
    for (const effort of w!.efforts) {
      const minutes = parseEffortMinutes(effort);
      if (minutes === null) continue;
      total += minutes;
      counted = true;
    }
  }
  return counted ? total : null;
}

/** A position row as prompt_position_summaries_json (00153) returns it. */
export interface PositionSummaryRow {
  prompt_id: string;
  platform: string;
  runs: number;
  mention_answers: number;
  position_sum: number;
  position_count: number;
  entity_sum: number;
  entity_count: number;
}

function byPrompt(rows: PositionSummaryRow[]): Map<string, PlatformPositionRow[]> {
  const map = new Map<string, PlatformPositionRow[]>();
  for (const row of rows) {
    if (!row?.prompt_id || !row.platform) continue;
    const list = map.get(row.prompt_id) ?? [];
    list.push({
      platform: row.platform,
      runs: Number(row.runs ?? 0),
      mentionAnswers: Number(row.mention_answers ?? 0),
      positionSum: Number(row.position_sum ?? 0),
      positionCount: Number(row.position_count ?? 0),
      entitySum: Number(row.entity_sum ?? 0),
      entityCount: Number(row.entity_count ?? 0),
    });
    map.set(row.prompt_id, list);
  }
  return map;
}

const rounded = (rows: PlatformPositionRow[]) => {
  const sum = rows.reduce((a, r) => a + r.positionSum, 0);
  const count = rows.reduce((a, r) => a + r.positionCount, 0);
  return count > 0 ? Math.round(sum / count) : null;
};

/**
 * The prompts whose position rose this month: the Tracked Prompts table's
 * average position (buildPositionCell) against the period of the same length
 * before, rounded as the table shows it, so "#6" to "#5" counts and 5.8 to
 * 5.6 doesn't. Each platform's count is the same rule on its own answers.
 */
export function promptsMovedUp(
  current: PositionSummaryRow[],
  previous: PositionSummaryRow[],
): { count: number; platforms: MovedUpPlatform[] } {
  const now = byPrompt(current);
  const before = byPrompt(previous);
  const platformIds = [...new Set([...current, ...previous].map((r) => r?.platform))]
    .filter((id): id is string => typeof id === 'string' && id.length > 0)
    .sort();
  const platforms = platformIds.map((id) => ({ id, label: id }));
  const counts = new Map<string, number>();
  let count = 0;
  for (const [promptId, rows] of now) {
    const prev = before.get(promptId);
    if (!prev) continue;
    const cell = buildPositionCell(rows, prev, platforms);
    if (cell.avg !== null && cell.delta !== null) {
      const to = Math.round(cell.avg);
      const from = Math.round(cell.avg + cell.delta);
      if (to < from) count++;
    }
    for (const id of platformIds) {
      const to = rounded(rows.filter((r) => r.platform === id));
      const from = rounded(prev.filter((r) => r.platform === id));
      if (to !== null && from !== null && to < from) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return {
    count,
    platforms: platformIds
      .filter((id) => counts.has(id))
      .map((id) => ({ platform: id, count: counts.get(id)! })),
  };
}

/** The card's figures from what the action read. */
export function thisMonthWork(input: {
  completed: CompletedActionRow[];
  work: ReadonlyMap<string, ActionWork>;
  movedUp: { count: number; platforms: MovedUpPlatform[] } | null;
  open: number;
  capped: boolean;
}): ThisMonthWork {
  const rows = [...input.completed].sort(
    (a, b) => Date.parse(b.completed_at) - Date.parse(a.completed_at),
  );
  const byAgents = rows.filter((row) => creditOf(input.work.get(row.id)) === 'agent').length;
  const withAgentHelp = rows.filter((row) => {
    const work = input.work.get(row.id);
    return creditOf(work) === 'you' && agentHelped(work);
  }).length;
  const feedItem = (row: CompletedActionRow): ThisMonthFeedItem => ({
    id: row.id,
    actionNo: Number(row.action_no),
    brandNo: row.brand_no ?? null,
    kind: row.kind,
    category: row.category as ActionCategory,
    payload: row.payload ?? {},
    completedAt: row.completed_at,
    credit: creditOf(input.work.get(row.id)),
    result: feedResultOf(row),
  });
  const measured: ThisMonthFeedItem[] = [];
  for (const row of rows) {
    if (measured.length >= THIS_MONTH_MEASURED) break;
    const item = feedItem(row);
    if (item.result && item.result.kind !== 'measuring') measured.push(item);
  }
  return {
    completed: rows.length,
    byAgents,
    withYou: rows.length - byAgents,
    withAgentHelp,
    savedMinutes: savedMinutesOf(rows, input.work),
    movedUp: input.movedUp,
    recent: rows.slice(0, THIS_MONTH_FEED).map(feedItem),
    measured,
    open: Math.max(0, input.open),
    capped: input.capped,
  };
}

/** "~22 h" or, under an hour, "~40 min": the tile's value, whole numbers only. */
export function savedTimeParts(minutes: number): { value: number; unit: 'hours' | 'minutes' } {
  if (minutes < 60) return { value: Math.max(1, Math.round(minutes)), unit: 'minutes' };
  return { value: Math.round(minutes / 60), unit: 'hours' };
}

/**
 * The ring's two arcs as stroke-dasharray lengths on a circle of `circumference`:
 * agents first, then the rest, with a small gap between when both show.
 */
export function ringArcs(
  byAgents: number,
  withYou: number,
  circumference: number,
  gap = 6,
): { agents: number; you: number; youOffset: number } {
  const total = byAgents + withYou;
  if (total <= 0) return { agents: 0, you: 0, youOffset: 0 };
  const both = byAgents > 0 && withYou > 0;
  const usable = circumference - (both ? gap * 2 : 0);
  const agents = (byAgents / total) * usable;
  const you = (withYou / total) * usable;
  return { agents, you, youOffset: -(agents + (both ? gap : 0)) };
}
