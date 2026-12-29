/**
 * A brand's playbook as it stands: each step's state worked out from the
 * brand's data (PlaybookFacts) by its rule in definitions.ts, so a step is
 * never ticked by hand, and a goal switched keeps what's done. Pure: the
 * reads are lib/actions/playbooks.ts.
 */

import type { SiteType } from '@/lib/content/page-types';
import type { ConversionStep, SetupStepDetail } from '@/lib/conversion-setup';
import type { FillNote } from '@/lib/prompts/fill';
import {
  PLAYBOOK_PHASES,
  optionFor,
  playbookFor,
  type DoneRule,
  type PlaybookOptionDef,
  type PlaybookPage,
  type PlaybookPhase,
  type PlaybookStepDef,
} from './definitions';

const DAY_MS = 86_400_000;

/** A brand's prompts where its plan has no limit: what "the quota filled" means then. */
export const UNLIMITED_PROMPTS_TARGET = 25;

/** What the brand's data says, as the rules read it. */
export interface PlaybookFacts {
  catalogSynced: boolean;
  /** The AI Traffic snippet saw its first AI visit. */
  firstVisit: boolean;
  /** When it did (00617), for the snippet step's line; null or left out when unknown. */
  firstVisitAt?: string | null;
  /**
   * Turn on conversions as the viewer gets it (lib/conversion-setup.ts): the
   * step is listed only with it, and done once a source is ready.
   */
  conversionStep?: ConversionStep | null;
  gsc: boolean;
  ga: boolean;
  hubspot: boolean;
  /** The account's prompt locations in use, and the plan's (null: no limit). */
  promptLocationsUsed: number;
  promptLocationLimit: number | null;
  /** The brand's active prompts. */
  brandPrompts: number;
  /** Where the list filling the free slots stands (00785); null with none to finish. */
  promptFill?: FillNote | null;
  competitors: number;
  /** A KPI is saved, as Getting started reads it. */
  kpis: boolean;
  /** Active topics tracked. */
  topics: number;
  /** The brand's first answer (ISO), or null before any. */
  firstAnswerAt: string | null;
  /** When each page was first opened (ISO). */
  opened: Partial<Record<PlaybookPage, string>>;
  /** Content Editor drafts made ready or published since the playbook started. */
  drafts: readonly { method: 'create' | 'optimize'; pageType: string | null }[];
  /** Audits a person ran that finished, since the playbook started. */
  audits: number;
  /** Agent runs on the brand that finished, since the playbook started. */
  agentRuns: number;
}

/** The brand's playbook row (00584), or null before one is started. */
export interface PlaybookRecord {
  option: string;
  startedAt: string;
  baseline: { prompts?: number };
}

/** A step's record: given to a person, or skipped. */
export interface PlaybookStepRecord {
  assigneeId: string | null;
  skippedAt: string | null;
  /** Opened from the playbook (its button), for the day-14 report. */
  openedAt: string | null;
}

/**
 * done: the data shows it; skipped: a person skipped it (complete);
 * waiting: its data isn't in yet (the first week); later: a grow step while
 * the first wins are open (it can still be done); open: to do now.
 */
export type PlaybookStepState = 'done' | 'skipped' | 'waiting' | 'later' | 'open';

export interface PlaybookStep extends PlaybookStepDef {
  state: PlaybookStepState;
  progress: { value: number; target: number } | null;
  assigneeId: string | null;
  /** Its line from the data, when it has one. */
  detail?: SetupStepDetail | null;
  /** On a step that adds prompts: the free slots (null: no limit) and the list filling them. */
  fill?: { free: number | null; note: FillNote | null };
}

export interface PlaybookPhaseStatus {
  phase: PlaybookPhase;
  steps: PlaybookStep[];
  complete: number;
}

export interface PlaybookStatus {
  type: SiteType;
  option: PlaybookOptionDef;
  /** A playbook was started (a row exists); else the option is the one shown before. */
  started: boolean;
  startedAt: string | null;
  /** Day of the playbook, 1 on the day it started; null before it starts. */
  day: number | null;
  phases: PlaybookPhaseStatus[];
  complete: number;
  total: number;
  /** The step to do next: the first open one, else the first not complete. */
  next: PlaybookStep | null;
}

const isComplete = (s: { state: PlaybookStepState }) => s.state === 'done' || s.state === 'skipped';

const progress = (value: number, target: number) => ({ value: Math.min(value, target), target });

const daysSince = (iso: string | null, now: Date) =>
  iso ? Math.max(0, Math.floor((now.getTime() - Date.parse(iso)) / DAY_MS)) : 0;

interface RuleResult {
  done: boolean;
  /** The data isn't in yet: wait, nothing to do. */
  waiting?: boolean;
  progress: { value: number; target: number } | null;
}

function draftsMatching(facts: PlaybookFacts, rule: Extract<DoneRule, { kind: 'drafts' }>) {
  return facts.drafts.filter(
    (d) =>
      d.method === rule.method &&
      (!rule.pageTypes || (d.pageType !== null && rule.pageTypes.includes(d.pageType))),
  ).length;
}

/** What a step's rule says of the brand's data. */
export function evaluateRule(
  rule: DoneRule,
  facts: PlaybookFacts,
  record: PlaybookRecord | null,
  now: Date,
  step: PlaybookStepRecord | undefined = undefined,
): RuleResult {
  const flag = (done: boolean): RuleResult => ({ done, progress: null });
  const count = (value: number, target: number): RuleResult => ({
    done: value >= target,
    progress: progress(value, target),
  });
  switch (rule.kind) {
    case 'catalog':
      return flag(facts.catalogSynced);
    case 'snippet':
      return flag(facts.firstVisit);
    case 'conversions':
      return flag(facts.conversionStep?.ready ?? false);
    case 'google':
      return flag(facts.gsc && facts.ga);
    case 'hubspot':
      return flag(facts.hubspot);
    case 'prompts_quota': {
      const limit = facts.promptLocationLimit;
      if (limit === null) return count(facts.brandPrompts, UNLIMITED_PROMPTS_TARGET);
      const used = facts.promptLocationsUsed;
      // A list on its way or to review keeps it open past the share, while it has room.
      const enough = used >= Math.max(1, Math.ceil(limit * rule.share));
      return {
        done: used >= limit || (enough && !facts.promptFill),
        // Against the plan's own number, the one the person knows.
        progress: progress(used, Math.max(1, limit)),
      };
    }
    case 'competitors':
      return count(facts.competitors, rule.min);
    case 'kpis':
      return flag(facts.kpis);
    case 'topics':
      return count(facts.topics, rule.min);
    case 'data_days': {
      const days = facts.firstAnswerAt
        ? Math.min(daysSince(facts.firstAnswerAt, now), rule.days)
        : 0;
      return {
        done: days >= rule.days,
        waiting: days < rule.days,
        progress: progress(days, rule.days),
      };
    }
    case 'opened':
      return flag(Boolean(facts.opened[rule.page]));
    case 'drafts':
      return count(draftsMatching(facts, rule), rule.min);
    case 'audit':
      return flag(facts.audits > 0);
    case 'agent_run':
      return flag(facts.agentRuns > 0);
    case 'prompts_added': {
      const before = record?.baseline.prompts ?? facts.brandPrompts;
      return count(Math.max(0, facts.brandPrompts - before), rule.min);
    }
    case 'day': {
      if (!record) return flag(false);
      const due = Date.parse(record.startedAt) + (rule.day - 1) * DAY_MS;
      const opened = step?.openedAt;
      return flag(now.getTime() >= due && Boolean(opened) && Date.parse(opened!) >= due);
    }
  }
}

const freeSlotsOf = ({ promptLocationLimit, promptLocationsUsed }: PlaybookFacts) =>
  promptLocationLimit === null ? null : Math.max(0, promptLocationLimit - promptLocationsUsed);

/** A step's line from the brand's data, or null. */
function detailOf(
  def: PlaybookStepDef,
  facts: PlaybookFacts,
  done: boolean,
): SetupStepDetail | null {
  if (def.done.kind === 'snippet' && done && facts.firstVisitAt) {
    return { kind: 'first_visit', at: facts.firstVisitAt };
  }
  const visits = facts.conversionStep?.visits7d ?? 0;
  if (def.done.kind === 'conversions' && !done && visits > 0) {
    return { kind: 'recent_visits', count: visits };
  }
  return null;
}

/**
 * The brand's playbook for its site type: its started option, or `shown`
 * (the recommended one) before it starts, with every step's state. Turn on
 * conversions is listed only where the facts give it (conversionStep).
 */
export function buildPlaybook(input: {
  type: SiteType;
  record: PlaybookRecord | null;
  facts: PlaybookFacts;
  steps: Readonly<Record<string, PlaybookStepRecord>>;
  /** The option shown before one is started (the recommended one). */
  shown?: string;
  now?: Date;
}): PlaybookStatus {
  const { type, record, facts, steps: records } = input;
  const now = input.now ?? new Date();
  const playbook = playbookFor(type);
  const option =
    optionFor(type, record?.option) ?? optionFor(type, input.shown) ?? playbook.options[0];

  const defs = [...playbook.shared, ...option.steps].filter(
    (def) => def.done.kind !== 'conversions' || facts.conversionStep,
  );
  const evaluated = defs.map((def) => {
    const rec = records[def.key];
    const result = evaluateRule(def.done, facts, record, now, rec);
    const state: PlaybookStepState = result.done
      ? 'done'
      : rec?.skippedAt
        ? 'skipped'
        : result.waiting
          ? 'waiting'
          : 'open';
    const detail = detailOf(def, facts, result.done);
    return {
      ...def,
      state,
      progress: result.progress,
      assigneeId: rec?.assigneeId ?? null,
      ...(detail ? { detail } : {}),
      ...(def.actions.some((action) => action.kind === 'add_prompts')
        ? { fill: { free: freeSlotsOf(facts), note: facts.promptFill ?? null } }
        : {}),
    } satisfies PlaybookStep;
  });

  // Growing waits for the first wins, but stays doable.
  const winsOpen = evaluated.some((s) => s.phase === 'win' && !isComplete(s));
  const steps = evaluated.map((s) =>
    s.phase === 'grow' && s.state === 'open' && winsOpen ? { ...s, state: 'later' as const } : s,
  );

  const phases = PLAYBOOK_PHASES.map((phase) => {
    const own = steps.filter((s) => s.phase === phase);
    return { phase, steps: own, complete: own.filter(isComplete).length };
  });

  const order = PLAYBOOK_PHASES.flatMap((phase) => steps.filter((s) => s.phase === phase));
  const next = order.find((s) => s.state === 'open') ?? order.find((s) => !isComplete(s)) ?? null;

  return {
    type,
    option,
    started: Boolean(record),
    startedAt: record?.startedAt ?? null,
    day: record ? daysSince(record.startedAt, now) + 1 : null,
    phases,
    complete: steps.filter(isComplete).length,
    total: steps.length,
    next,
  };
}
