import { SITE_RESULTS, type ConversionGoal } from './conversions';
import type { DraftMethod } from './drafts';
import type { SiteType } from './page-types';

/**
 * A published page's scorecard (#4263): the 30 whole UTC days ending on day
 * 30, 60 and 90 after it went live, each against the 30 days before it did,
 * as content_scorecards and content_draft_scorecard (00807) read them. The
 * day it went live is in none of them.
 */

export const STAGES = [30, 60, 90] as const;
export type Stage = (typeof STAGES)[number];

/** Each window's length, and how far before the page went live the comparison starts. */
export const WINDOW_DAYS = 30;

/** Citations the larger of the two windows needs before anything is said of them. */
export const MIN_CITATIONS = 10;
/** The change that counts: this share of what it was, and this many citations. */
export const MIN_CHANGE = 0.2;
export const MIN_DIFFERENCE = 5;
/** Answers tracked in one window over the other's: past this, a change in tracking is what would show. */
export const MAX_TRACKING_RATIO = 2;

/** Which way a count went, or 'low' when it is too small to say. */
export type Movement = 'gained' | 'flat' | 'lost' | 'low';

/**
 * How a count moved: gained or lost when it changed by at least 20% and by 5,
 * no clear change otherwise, and too few to say while neither window has 10.
 */
export function movement(cur: number, prev: number): Movement {
  if (Math.max(cur, prev) < MIN_CITATIONS) return 'low';
  const diff = cur - prev;
  if (Math.abs(diff) < MIN_DIFFERENCE || Math.abs(diff) < prev * MIN_CHANGE) return 'flat';
  return diff > 0 ? 'gained' : 'lost';
}

/** One published page in the Library's list. */
export interface ScorecardRow {
  draftId: string;
  method: DraftMethod;
  /** The UTC day it went live (YYYY-MM-DD); null without a live address. */
  publishedOn: string | null;
  /** Its address is on the brand's domains: off them, its citations can't be read. */
  onDomain: boolean;
  /** The latest window that is over; null before day 30 is. */
  stage: Stage | null;
  citations: { cur: number; prev: number };
  /** The brand's answers tracked in each window. */
  answers: { cur: number; prev: number };
}

export type Verdict =
  | Movement
  /** Day 30 isn't over yet. */
  | 'early'
  /** Published without its address. */
  | 'noAddress'
  | 'offDomain'
  /** Tracking wasn't on for all of this window: no count to show. */
  | 'untracked'
  /** Tracking started within the 30 days before, or later, or stopped then. */
  | 'trackedLate'
  /** Far more, or far fewer, answers tracked than before. */
  | 'trackingChanged';

const DAY_MS = 86_400_000;

/** A UTC day some days on: ("2026-09-12", 30) is "2026-10-12". */
export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The UTC day a stage can be read from: the one after its last day is over. */
export function readyOn(publishedOn: string, stage: Stage): string {
  return addDays(publishedOn, stage + 1);
}

/** A page with nothing before it: written new, and not cited before it went live. */
export function isNewPage(row: Pick<ScorecardRow, 'method' | 'citations'>): boolean {
  return row.method === 'create' && row.citations.prev === 0;
}

/**
 * What the page's AI citations say, for its row, its filter and its card. A
 * page optimized compares with its own 30 days before. A new page has
 * nothing before, so it gained once it is cited enough to say anything, and
 * is too early to call, never "lost", below that.
 */
export function verdictOf(row: ScorecardRow, trackedSince: string | null): Verdict {
  if (!row.publishedOn) return 'noAddress';
  if (!row.onDomain) return 'offDomain';
  if (!row.stage) return 'early';
  const { cur, prev } = row.citations;
  const first = addDays(row.publishedOn, row.stage - WINDOW_DAYS + 1);
  if (!trackedSince || trackedSince > first || row.answers.cur === 0) return 'untracked';
  if (isNewPage(row)) return cur >= MIN_CITATIONS ? 'gained' : 'low';
  if (trackedSince > addDays(row.publishedOn, -WINDOW_DAYS) || row.answers.prev === 0) {
    return 'trackedLate';
  }
  const [less, more] = [row.answers.cur, row.answers.prev].sort((a, b) => a - b);
  if (more > less * MAX_TRACKING_RATIO) return 'trackingChanged';
  return movement(cur, prev);
}

/** Whether the count before the page went live can stand beside the one after. */
export function isCompared(verdict: Verdict): boolean {
  return ['gained', 'flat', 'lost', 'low'].includes(verdict);
}

/**
 * Whether to offer Improve: the page lost citations or didn't clearly
 * change, or by day 60 is still cited too little to say.
 */
export function offersImprove(verdict: Verdict, stage: Stage | null): boolean {
  if (verdict === 'flat' || verdict === 'lost') return true;
  return verdict === 'low' && (stage ?? 0) >= 60;
}

export const RESULT_FILTERS = ['all', 'gained', 'flat', 'lost', 'early'] as const;
export type ResultFilter = (typeof RESULT_FILTERS)[number];

/** The brand's scorecards by draft, each with what it says. */
export type Scorecards = ReadonlyMap<string, ScorecardRow & { verdict: Verdict }>;

export function scorecardsOf(rows: ScorecardRow[], trackedSince: string | null): Scorecards {
  return new Map(
    rows.map((row) => [row.draftId, { ...row, verdict: verdictOf(row, trackedSince) }]),
  );
}

/** The drafts whose result is the one picked. */
export function draftsByResult<T extends { id: string }>(
  drafts: T[],
  cards: Scorecards | null,
  filter: ResultFilter,
): T[] {
  return filter === 'all' ? drafts : drafts.filter((d) => cards?.get(d.id)?.verdict === filter);
}

/** One window of a page's card; stage 0 is the 30 days before it went live. */
export interface ScorecardWindow {
  stage: 0 | Stage;
  answers: number;
  citations: number;
  prompts: number;
  aiVisits: number;
  gscClicks: number;
  /** Google Analytics' AI sessions that landed on the page. */
  keyEvents: number;
  transactions: number;
  revenue: number;
  /** The snippet's conversions from AI journeys through the page. */
  goals: Partial<Record<ConversionGoal, number>>;
  goalRevenue: { currency: string; value: number }[];
}

export interface DraftScorecard {
  draftId: string;
  method: DraftMethod;
  url: string | null;
  publishedOn: string | null;
  onDomain: boolean;
  /** The windows that are over, the one before first; none before day 30 is. */
  windows: ScorecardWindow[];
  /** The first UTC day each source has data for the brand; null or absent without any. */
  trackedSince?: string | null;
  visitsSince?: string | null;
  gscSince?: string | null;
  /** Search Console's days come in late: its latest one. */
  gscUntil?: string | null;
  /** Null without a Google Analytics property. */
  analyticsSince?: string | null;
  /** The property reported purchases, on any page. */
  purchases?: boolean;
  /** The snippet's first conversion; null with conversions off or none yet. */
  conversionsSince?: string | null;
}

/** The card's window and the one before as the list reads them, for the same verdict. */
export function rowAt(card: DraftScorecard, stage: Stage): ScorecardRow | null {
  const before = card.windows.find((w) => w.stage === 0);
  const after = card.windows.find((w) => w.stage === stage);
  if (!before || !after) return null;
  return {
    draftId: card.draftId,
    method: card.method,
    publishedOn: card.publishedOn,
    onDomain: card.onDomain,
    stage,
    citations: { cur: after.citations, prev: before.citations },
    answers: { cur: after.answers, prev: before.answers },
  };
}

/** The latest stage the card has, which opens first. */
export function latestStage(card: DraftScorecard): Stage | null {
  return [...STAGES].reverse().find((s) => card.windows.some((w) => w.stage === s)) ?? null;
}

/** What the card says at a stage; with none over, why it says nothing. */
export function cardVerdict(card: DraftScorecard, stage: Stage | null): Verdict {
  const row = stage && rowAt(card, stage);
  if (row) return verdictOf(row, card.trackedSince ?? null);
  return !card.publishedOn ? 'noAddress' : card.onDomain ? 'early' : 'offDomain';
}

export const FIGURES = ['citations', 'prompts', 'aiVisits', 'gscClicks'] as const;
export type FigureKey = (typeof FIGURES)[number];

export interface Figure {
  key: FigureKey;
  /** Null when it wasn't measured in this window. */
  cur: number | null;
  /** Null when it can't stand beside the count now. */
  prev: number | null;
}

/** Whether a source's data covers a window: from its first day and, for a late one, to its last. */
function covers(
  since: string | null | undefined,
  from: string,
  until?: string | null,
  to?: string,
) {
  if (!since || since > from) return false;
  return to === undefined || (!!until && until >= to);
}

/** The card's four figures at a stage, none of them 0 where nothing was measured. */
export function figuresAt(card: DraftScorecard, stage: Stage): Figure[] {
  const row = rowAt(card, stage);
  const before = card.windows.find((w) => w.stage === 0);
  const after = card.windows.find((w) => w.stage === stage);
  if (!row || !before || !after || !card.publishedOn) return [];
  const verdict = verdictOf(row, card.trackedSince ?? null);
  const start = addDays(card.publishedOn, -WINDOW_DAYS);
  const first = addDays(card.publishedOn, stage - WINDOW_DAYS + 1);
  const last = addDays(card.publishedOn, stage);

  const tracked = verdict !== 'untracked';
  const compared = tracked && isCompared(verdict) && !isNewPage(row);
  const visits = covers(card.visitsSince, first);
  const clicks = covers(card.gscSince, first, card.gscUntil, last);
  // Nothing before a new page: a 0 beside its count would read as a gain on something.
  const prevOf = (measured: boolean, value: number) =>
    measured && !(isNewPage(row) && value === 0) ? value : null;
  return [
    {
      key: 'citations',
      cur: tracked ? after.citations : null,
      prev: prevOf(compared, before.citations),
    },
    { key: 'prompts', cur: tracked ? after.prompts : null, prev: prevOf(compared, before.prompts) },
    {
      key: 'aiVisits',
      cur: visits ? after.aiVisits : null,
      prev: prevOf(visits && covers(card.visitsSince, start), before.aiVisits),
    },
    {
      key: 'gscClicks',
      cur: clicks ? after.gscClicks : null,
      prev: prevOf(clicks && covers(card.gscSince, start), before.gscClicks),
    },
  ];
}

/** Why Google clicks has no figure, or nothing before: its days don't reach that far, or aren't in yet. */
export function clicksGap(
  card: DraftScorecard,
  stage: Stage,
): 'none' | 'late' | 'kept' | 'before' | null {
  if (!card.publishedOn) return null;
  if (!card.gscSince) return 'none';
  if (card.gscSince > addDays(card.publishedOn, stage - WINDOW_DAYS + 1)) return 'kept';
  if (!card.gscUntil || card.gscUntil < addDays(card.publishedOn, stage)) return 'late';
  return card.gscSince > addDays(card.publishedOn, -WINDOW_DAYS) ? 'before' : null;
}

export type OutcomeKey = ConversionGoal | 'revenue' | 'keyEvents';
export type Money = { currency: string | null; value: number }[];

/** One figure of the outcome row: a count, or money per currency (null: Analytics' own). */
export type Outcome =
  | { key: Exclude<OutcomeKey, 'revenue'>; cur: number; prev: number | null }
  | { key: 'revenue'; cur: Money; prev: Money | null };

/**
 * What the page brought in, as this kind of site counts it, from what the
 * Live page tab reads: the snippet's conversions once it has sent one, else
 * Google Analytics' purchases, else its key events. Empty when none is
 * measured. The two sources are never added together.
 */
export function outcomesAt(card: DraftScorecard, stage: Stage, site: SiteType): Outcome[] {
  const before = card.windows.find((w) => w.stage === 0);
  const after = card.windows.find((w) => w.stage === stage);
  if (!before || !after || !card.publishedOn) return [];
  const start = addDays(card.publishedOn, -WINDOW_DAYS);
  const first = addDays(card.publishedOn, stage - WINDOW_DAYS + 1);
  const last = addDays(card.publishedOn, stage);

  // Conversions have no "on since" day: the first one sent stands for it. A
  // window it falls in shows what it counted, never a 0 it can't vouch for,
  // and isn't compared.
  const converted = after.goalRevenue.length > 0 || Object.values(after.goals).some((n) => n > 0);
  if (
    card.conversionsSince &&
    (card.conversionsSince <= first || (card.conversionsSince <= last && converted))
  ) {
    const compared = card.conversionsSince <= start;
    return SITE_RESULTS[site]
      .filter((key) => key !== 'units')
      .slice(0, 2)
      .map(
        (key): Outcome =>
          key === 'revenue'
            ? { key, cur: after.goalRevenue, prev: compared ? before.goalRevenue : null }
            : {
                key: key as ConversionGoal,
                cur: after.goals[key as ConversionGoal] ?? 0,
                prev: compared ? (before.goals[key as ConversionGoal] ?? 0) : null,
              },
      );
  }
  if (!covers(card.analyticsSince, first)) return [];
  const compared = covers(card.analyticsSince, start);
  if (card.purchases && (site === 'ecommerce' || site === 'b2c')) {
    const money = (value: number): Money => [{ currency: null, value }];
    return [
      { key: 'order', cur: after.transactions, prev: compared ? before.transactions : null },
      {
        key: 'revenue',
        cur: money(after.revenue),
        prev: compared ? money(before.revenue) : null,
      },
    ];
  }
  return [{ key: 'keyEvents', cur: after.keyEvents, prev: compared ? before.keyEvents : null }];
}
