/**
 * The shapes the History tab reads, and the honest state of each one.
 *
 * History answers a narrower question than the Actions tab: not "what should
 * we do", but "what did we do, and did it work". The second half of that has
 * two parts, and only one of them exists yet.
 *
 * What the product already knows, and this tab shows from real rows: which
 * action ran, what kind it was, what it touched, which signals opened it,
 * what its goal was, which tasks were carried out, who it was assigned to,
 * when it closed and how long that took.
 *
 * What nothing yet measures: the result. An action's `baseline` captures the
 * triggering signals' values at the moment it was created, so the "before"
 * half is recorded — but no pass re-reads those metrics afterwards, so there
 * is no "after" to compare it to. Visibility change, citations change, prompts
 * improved: none of them have a source.
 *
 * So `results` comes back empty and `outcome` reads `pending_measurement`
 * rather than a number, and the UI says so plainly instead of implying a
 * measurement that did not happen. The types below are the full shape the
 * validation pass (#818, phase 2) will fill in; adding it is a matter of
 * populating these, not reshaping them.
 */

import type {
  ActionCategory,
  ActionClosedReason,
  ActionOutcome,
  ActionStatus,
  TaskStatus,
} from './registry';
import { highestPriorityLevel, type PriorityLevel } from './priority';
import type { SignalSource } from '@/lib/signals/registry';
import type { ImproveOutcome } from '@/lib/improve-outcome';

/** A metric an action moved, read before and after it ran. */
export interface ActionResultMetric {
  id: string;
  label: string;
  metric:
    | 'visibility'
    | 'citations'
    | 'mentions'
    | 'traffic'
    | 'share_of_voice'
    | 'prompts_improved'
    | 'custom';
  before?: number;
  after?: number;
  delta?: number;
  deltaPercent?: number;
  /** `points`: the Visibility score, out of 100, never shown with a % (AC-02, D2). */
  unit: 'percent' | 'points' | 'number' | 'sessions' | 'citations' | 'mentions' | 'prompts';
  direction: 'higher_is_better' | 'lower_is_better';
}

/** Something an action touched. Deliberately generic — an action's subject is
 *  prompts for one kind and pages for another, and the column shows whichever
 *  the payload actually carries. */
export interface AffectedEntity {
  id: string;
  type: 'prompt' | 'url' | 'keyword' | 'topic' | 'citation' | 'competitor' | 'platform';
  /** Either a named entity, or a bare count when the payload holds only a number. */
  name: string;
  count?: number;
  url?: string;
  platform?: string;
  beforeValue?: string | number;
  afterValue?: string | number;
}

/** A task as it stood when the action closed. */
export interface ActionHistoryTask {
  id: string;
  /** Resolved text: the user's title when they wrote one, else the template. */
  title: string;
  status: TaskStatus;
  completedAt?: string;
}

/**
 * The day after closing an action's final reading is taken on (learning
 * B1): the API's validation.finalReadingDay (server config/action-engine.js).
 */
export const FINAL_READING_DAY = 30;

/**
 * Days after closing before the first reading can be taken: the week after
 * the close has to be over, then the nightly sweep reads it (server
 * validate.js VALIDATION_WAIT_DAYS = MEASUREMENT_WINDOW_DAYS + 1).
 */
export const FIRST_READING_WAIT_DAYS = 8;

/** A nightly run of slack before a missing first reading counts as late. */
const FIRST_READING_GRACE_DAYS = 2;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * When a completed action's first reading comes, or that it's late: for a
 * completed action not measured yet, with no reading. Null otherwise (a
 * dismissed action is never measured; one with a reading shows it).
 */
export function firstReadingState(
  item: Pick<ActionHistoryItem, 'status' | 'outcome' | 'readings' | 'completedAt'>,
  now: Date = new Date(),
): { kind: 'due'; on: Date } | { kind: 'late' } | null {
  if (item.status !== 'completed' || item.outcome !== 'pending_measurement') return null;
  if (item.readings?.length) return null;
  const closedAt = Date.parse(item.completedAt ?? '');
  if (!Number.isFinite(closedAt)) return null;
  const on = new Date(closedAt + FIRST_READING_WAIT_DAYS * DAY_MS);
  if (now.getTime() > on.getTime() + FIRST_READING_GRACE_DAYS * DAY_MS) return { kind: 'late' };
  return { kind: 'due', on };
}

/** One reading of an action's effect: the day after closing, and its verdict. */
export interface OutcomeReading {
  day: number;
  outcome: ActionOutcome;
}

/** An action's change net of a control basket's (learning B2). */
export interface ControlNet {
  basis: 'topics' | 'brand';
  prompts: number;
  net: { metric: string; net: number; unit: 'points' | 'percent' }[];
}

/**
 * Its change net of the control basket, as the validation sweep keeps it
 * (`validation.control`), the metrics it can name; null when it has none.
 */
export function controlNetOf(
  validation: {
    control?: {
      basis?: string;
      prompts?: number;
      net?: { metric?: string; net?: number; unit?: string }[];
    };
  } | null,
): ControlNet | null {
  const control = validation?.control;
  if (!control || !Array.isArray(control.net)) return null;
  const net = control.net.flatMap((m) =>
    typeof m?.metric === 'string' &&
    typeof m.net === 'number' &&
    Number.isFinite(m.net) &&
    (m.unit === 'points' || m.unit === 'percent')
      ? [{ metric: m.metric, net: m.net, unit: m.unit as 'points' | 'percent' }]
      : [],
  );
  if (!net.length || !Number.isInteger(control.prompts)) return null;
  return {
    basis: control.basis === 'topics' ? 'topics' : 'brand',
    prompts: control.prompts as number,
    net,
  };
}

/** A signal that opened the action. Several signals consolidate into one
 *  action, so this is a list rather than a field. */
export interface TriggerSignal {
  signalId: string;
  kind: string;
  detectedAt: string;
}

/**
 * What became of the signals that raised an action, when it was measured
 * (learning A3): ended (the condition gone), replaced (still there as
 * another kind), dismissed by a person, or still open.
 */
export interface SignalOutcome {
  total: number;
  ended: number;
  replaced: number;
  dismissed: number;
  open: number;
}

export interface ActionHistoryItem {
  id: string;
  actionNo: number;
  /** Its number in its brand (00534); null until its brand is numbered (actionCode). */
  brandNo?: number | null;
  kind: string;
  /** Grow / Recover / Protect / Fix / Compete — the module's one classification. */
  type: ActionCategory;
  /**
   * The priority score and level (AC-006). An open action's are from last
   * night's scoring; a closed one keeps the last it had. Null if never scored.
   */
  priorityScore: number | null;
  priorityLevel: PriorityLevel | null;
  status: ActionStatus;
  /** Did it help? Read from the action's own column, not inferred here. */
  outcome: ActionOutcome;
  payload: Record<string, unknown>;
  kpiKeys: string[];
  sources: SignalSource[];
  triggerSignals: TriggerSignal[];
  affected: AffectedEntity[];
  /** Empty until something measures an action's effect. */
  results: ActionResultMetric[];
  /**
   * Its readings a week, two weeks and a month after it closed (learning
   * B1), and whether the last, final one is in. Empty before the first.
   */
  readings?: OutcomeReading[];
  outcomeFinal?: boolean;
  /**
   * Why it was dismissed, when someone said (learning A5), or `replaced`
   * when a new action of its kind replaced it after it went stale (00563).
   */
  dismissReason?: ActionClosedReason | null;
  /** Its signals when it was measured; absent before, or with no signal behind it. */
  signalsAfter?: SignalOutcome | null;
  /**
   * The prompts or pages it named, when it was measured on them (learning
   * A1), with the brand-wide figures kept as a second line.
   */
  measuredOn?: { entity: 'prompts' | 'pages' | 'topics'; count: number } | null;
  /**
   * Nights tracking missed in its before and after windows (learning A6);
   * `tooMany` when past the limit, the result then not measurable.
   */
  dataGaps?: { before: number; after: number; tooMany: boolean } | null;
  /** The metric its result is judged by (learning A4); absent before it was measured. */
  primaryMetric?: string | null;
  /** A Site Audit fix's pages audited again since it closed, and how many pass (learning A2). */
  auditAfter?: { pages: number; audited: number; passed: number } | null;
  brandWideResults?: ActionResultMetric[];
  /**
   * Its change net of the brand's prompts it didn't touch over the same
   * days (learning B2): a rate in points, a count in percent. `basis` says
   * whether they share its topics or are the brand's others.
   */
  controlNet?: ControlNet | null;
  /** Improve actions only: positions per platform against the baseline (PROMPT-008). */
  positionOutcome: ImproveOutcome | null;
  tasks: ActionHistoryTask[];
  assignee: { id: string; fullName: string | null; avatarUrl: string | null } | null;
  /** `YYYY-MM-DD`; the Goal's date when set (AC-003). */
  dueDate: string | null;
  createdAt: string;
  completedAt: string | null;
  /** Calendar days from creation to close. Real — both stamps are recorded. */
  timeToCloseDays: number | null;
}

export interface HistorySummary {
  totalActions: number;
  completed: number;
  completedPercent: number;
  inProgress: number;
  inProgressPercent: number;
  /** On hold: counted in the total, so it has a tile of its own (AC-61). */
  onHold: number;
  onHoldPercent: number;
  noImprovement: number;
  noImprovementPercent: number;
  dismissed: number;
  dismissedPercent: number;
  /** Highest priority among the actions in range — a readout of what was
   *  worked on, not a claim about what it achieved. That claim needs validation. */
  topPriority: PriorityLevel | null;
}

/** Statuses History covers: an action that has run its course, plus the ones
 *  still running so the tab shows the whole arc rather than only its end. */
export const HISTORY_STATUSES: readonly ActionStatus[] = [
  'in_progress',
  'on_hold',
  'completed',
  'dismissed',
];

/**
 * History's range as a PostgREST `or` filter (UX audit AC-60, decision D13):
 * a completed action by when it was completed; a dismissed one, and one
 * still in progress or on hold, by its last change (dismissing sets no
 * completed_at). Null without a bound.
 */
export function historyWindowFilter(from?: string, to?: string): string | null {
  if (!from && !to) return null;
  const within = (column: string) =>
    [from ? `${column}.gte."${from}"` : null, to ? `${column}.lte."${to}"` : null]
      .filter(Boolean)
      .join(',');
  return [
    `and(status.eq.completed,${within('completed_at')})`,
    `and(status.in.(dismissed,in_progress,on_hold),${within('updated_at')})`,
  ].join(',');
}

/** The statuses an action is closed in: the Scorecard counts these alone. */
export const CLOSED_STATUSES: readonly ActionStatus[] = ['completed', 'dismissed'];

export const HISTORY_SORTS = ['newest', 'oldest', 'priority'] as const;
export type HistorySort = (typeof HISTORY_SORTS)[number];

export const HISTORY_PAGE_SIZE = 10;

/** The order the History list shows for a sort, by the date each row shows. */
export function compareHistory(sort: HistorySort) {
  return (a: ActionHistoryItem, b: ActionHistoryItem): number => {
    const aDate = a.completedAt ?? a.createdAt;
    const bDate = b.completedAt ?? b.createdAt;
    switch (sort) {
      case 'oldest':
        return aDate.localeCompare(bDate);
      case 'priority':
        // Highest score first; never-scored actions last.
        return (b.priorityScore ?? -1) - (a.priorityScore ?? -1) || bDate.localeCompare(aDate);
      default:
        return bDate.localeCompare(aDate);
    }
  };
}

/** History's filters, as its bar sets them: 'all' or left out lets every row through. */
export interface HistoryFilters {
  status?: ActionStatus | 'all';
  /** The bar's Type: an action's category. */
  type?: ActionCategory | 'all';
  priority?: PriorityLevel | 'all';
  source?: SignalSource | 'all';
  search?: string;
}

/**
 * The rows History lists for its filters, in its order for `sort`: the
 * page's own narrowing, shared with Chat's read of it (get_action_history).
 * `searchText` is what a row renders (its title, description and code),
 * since titles are composed from i18n templates and never stored as text.
 */
export function filterHistory(
  items: readonly ActionHistoryItem[],
  filters: HistoryFilters,
  sort: HistorySort,
  searchText: (item: ActionHistoryItem) => string,
): ActionHistoryItem[] {
  const needle = (filters.search ?? '').trim().toLowerCase();
  const on = <T extends string>(value: T | 'all' | undefined): value is T =>
    value !== undefined && value !== 'all';
  return items
    .filter((item) => {
      if (on(filters.status) && item.status !== filters.status) return false;
      if (on(filters.type) && item.type !== filters.type) return false;
      if (on(filters.priority) && item.priorityLevel !== filters.priority) return false;
      if (on(filters.source) && !item.sources.includes(filters.source)) return false;
      return !needle || searchText(item).toLowerCase().includes(needle);
    })
    .sort(compareHistory(sort));
}

const pct = (part: number, total: number) => (total === 0 ? 0 : Math.round((part / total) * 100));

export function summarize(items: ActionHistoryItem[]): HistorySummary {
  const total = items.length;
  const count = (status: ActionStatus) => items.filter((i) => i.status === status).length;
  const completed = count('completed');
  const inProgress = count('in_progress');
  const onHold = count('on_hold');
  // An outcome, not a status: an action reaches it by being completed and
  // then measured, so it is counted from the outcome column.
  const noImprovement = items.filter((i) => i.outcome === 'no_meaningful_change').length;
  const dismissed = count('dismissed');

  return {
    totalActions: total,
    completed,
    completedPercent: pct(completed, total),
    inProgress,
    inProgressPercent: pct(inProgress, total),
    onHold,
    onHoldPercent: pct(onHold, total),
    noImprovement,
    noImprovementPercent: pct(noImprovement, total),
    dismissed,
    dismissedPercent: pct(dismissed, total),
    topPriority: highestPriorityLevel(items.map((i) => i.priorityLevel)),
  };
}

/** Whole days between two stamps, floored — "4 days" means four elapsed. */
export function daysBetween(fromIso: string, toIso: string): number {
  const ms = new Date(toIso).getTime() - new Date(fromIso).getTime();
  return Math.max(0, Math.floor(ms / 86_400_000));
}

/** A closed action's result alone: what the Actions drawer's Result section shows. */
export type ActionResult = Pick<
  ActionHistoryItem,
  | 'status'
  | 'outcome'
  | 'results'
  | 'readings'
  | 'outcomeFinal'
  | 'dismissReason'
  | 'signalsAfter'
  | 'measuredOn'
  | 'dataGaps'
  | 'primaryMetric'
  | 'auditAfter'
  | 'brandWideResults'
  | 'controlNet'
  | 'timeToCloseDays'
>;
