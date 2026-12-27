import type { ChangePage, WhyChange } from './change';
import type { CauseKind, Confidence, WhyMetric, WhyNamed, WhyResult } from './explain';
import type { WhyMoved } from './moved';

/**
 * A Why analysis as the browser gets it (CHAT-22 §1 item 4, mockup #f-why):
 * the numbers the card shows, in the app's words, and never an id: a cause's
 * row names its prompt and pages, and its answer is fetched by the run's
 * route and places (`runs/{run}/why/{n}/{cause}/{row}`), which the server
 * reads back from the analysis it kept. Pure; client-safe.
 */

export interface ChatWhyRow {
  prompt: string;
  before: string | null;
  now: string | null;
  date: string | null;
  /** The row has an answer the drawer can open. */
  answer: boolean;
}

export interface ChatWhyCause {
  kind: CauseKind;
  /** 0–100 among what moved the change's way; null when it offset it or the change is noise. */
  share: number | null;
  /** Its part of the change, in the metric's unit, signed. */
  points: number;
  offset: boolean;
  confidence: Confidence;
  cells: number;
  urls: string[];
  rows: ChatWhyRow[];
  /** The competitors that entered or left the answers; absent on an older analysis. */
  rivals?: string[];
}

export interface ChatWhy {
  /** Its place among the run's analyses, from 1: the drawer's route asks by it. */
  n: number;
  metric: WhyMetric;
  unit: 'pts' | 'positions';
  periodA: { from: string; to: string };
  periodB: { from: string; to: string };
  valueA: number | null;
  valueB: number | null;
  delta: number | null;
  se: number | null;
  noise: WhyResult['noise_verdict'];
  direction: WhyResult['direction'];
  changeDay: string | null;
  causes: ChatWhyCause[];
  remainder: { kind: 'normal_swing' | 'unexplained'; points: number; share: number | null };
  /** The value over what was tracked in both periods; null when the set didn't change. */
  same: { a: number; b: number } | null;
  prompts: { added: number; removed: number };
  named: WhyNamed | null;
  /** Where it moved: platforms, topics, prompts lost and won; absent on an older analysis. */
  moved?: WhyMoved | null;
  /** One sharp change, as its row has it (change.ts); absent for the other analyses. */
  change?: WhyChange | null;
  /** The day a brand with no earlier period can be compared from; null when it has one. */
  compareFrom?: string | null;
  /** Answers to open by their place (`answers/{i}`); position null when not named. */
  answers: { prompt: string; position: number | null }[];
  excludedCells: number;
  stableCells: number;
  partial: boolean;
  /** Engines and runs compared, for the headline and the sample. */
  engines: string[];
  runs: { a: number; b: number; cells: number };
}

const cleanUrl = (url: string) => url.replace(/^https?:\/\//i, '').replace(/^www\./i, '');

const NO_PERIOD = { from: '', to: '' };

const cleanPages = (pages: ChangePage[]) =>
  pages.map((page) => ({ ...page, url: cleanUrl(page.url) }));
const changeView = (change: WhyChange): WhyChange => ({
  ...change,
  pages: change.pages && {
    ...change.pages,
    cited_now: cleanPages(change.pages.cited_now),
    own_lost: cleanPages(change.pages.own_lost),
  },
  site: change.site.map((item) => ({ ...item, url: cleanUrl(item.url) })),
});

/**
 * The analysis a run kept, as its card shows it. A row kept by an older
 * version may lack a part: it reads as none, never as an error.
 */
export function whyView(
  n: number,
  result: WhyResult,
  scope: { engines?: unknown; runs_compared?: unknown } = {},
): ChatWhy {
  const runs = (scope?.runs_compared ?? {}) as { a?: number; b?: number; cells?: number };
  const unexplained = result.unexplained ?? { kind: 'unexplained', contribution: 0, share: null };
  return {
    n,
    metric: result.metric,
    unit: result.unit,
    periodA: result.period_a ?? NO_PERIOD,
    periodB: result.period_b ?? NO_PERIOD,
    valueA: result.value_a,
    valueB: result.value_b,
    delta: result.delta,
    se: result.se,
    noise: result.noise_verdict,
    direction: result.direction,
    changeDay: result.change_point?.date ?? null,
    causes: (result.causes ?? []).map((cause) => ({
      kind: cause.kind,
      share: cause.share,
      points: cause.contribution,
      offset: cause.offset,
      confidence: cause.confidence,
      cells: cause.cells,
      urls: (cause.urls ?? []).map(cleanUrl),
      rows: (cause.rows ?? []).map((row) => ({
        prompt: row.prompt,
        before: row.before ? cleanUrl(row.before) : null,
        now: row.now ? cleanUrl(row.now) : null,
        date: row.date,
        answer: !!row.answer,
      })),
      ...(cause.rivals?.length ? { rivals: cause.rivals } : {}),
    })),
    remainder: {
      kind: unexplained.kind,
      points: unexplained.contribution ?? 0,
      share: unexplained.share ?? null,
    },
    same:
      result.same_set?.value_a != null && result.same_set.value_b != null
        ? { a: result.same_set.value_a, b: result.same_set.value_b }
        : null,
    prompts: {
      added: result.mix_effect?.prompts_added ?? 0,
      removed: result.mix_effect?.prompts_removed ?? 0,
    },
    named: result.named ?? null,
    moved: result.moved ?? null,
    ...(result.change ? { change: changeView(result.change) } : {}),
    compareFrom: result.tracking?.compare_from ?? null,
    answers: (result.answers ?? []).map(({ prompt, position }) => ({ prompt, position })),
    excludedCells: result.excluded_cells ?? 0,
    stableCells: result.stable_cells ?? 0,
    partial: result.evidence_partial === true,
    engines: Array.isArray(scope?.engines) ? (scope.engines as string[]) : [],
    runs: { a: runs.a ?? 0, b: runs.b ?? 0, cells: runs.cells ?? 0 },
  };
}

/** What the card's first sentence says of the change. */
export type WhyLead =
  | 'swing'
  | 'noData'
  | 'early'
  | 'few'
  | 'promptsMostly'
  | 'prompts'
  | 'engines'
  | 'lostCitations'
  | 'gainedCitations'
  | 'rivalIn'
  | 'rivalOut'
  | 'site'
  | 'shifts';

/** From this share of the change on, the prompt list is most of it. */
const MOSTLY = 80;

const LEADS: Partial<Record<CauseKind, WhyLead>> = {
  prompt_set_changed: 'prompts',
  engines_changed: 'engines',
  lost_citation_to_competitor: 'lostCitations',
  lost_citation: 'lostCitations',
  won_citation_from_competitor: 'gainedCitations',
  gained_citation: 'gainedCitations',
  competitor_entered: 'rivalIn',
  competitor_left: 'rivalOut',
  site_change: 'site',
};

/** The cause with the largest share of the change, unless the rest is larger or it has no name. */
export function whyLead(why: ChatWhy): WhyLead {
  // Nothing in the later period; nothing before it; or too few answers to tell a move from a swing.
  if (why.valueB === null) return 'noData';
  if (why.valueA === null) return 'early';
  if (why.delta === null || why.noise === 'not_measurable') return 'few';
  if (why.noise === 'within_normal_swing') return 'swing';
  const top = why.causes.reduce<ChatWhyCause | null>(
    (most, cause) => ((cause.share ?? 0) > (most?.share ?? 0) ? cause : most),
    null,
  );
  if (!top?.share || top.share < (why.remainder.share ?? 0)) return 'shifts';
  const lead = LEADS[top.kind] ?? 'shifts';
  return lead === 'prompts' && top.share >= MOSTLY ? 'promptsMostly' : lead;
}
