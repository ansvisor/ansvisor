import { PERCENT_METRICS, isBadNews, type ChangeMetric } from '@/lib/change-alerts';
import { computeAiVisibilityScore } from '@/lib/visibility-score';
import type { EvidenceRef, WhyAnswerRef, WhyMetric, WhyResult } from './explain';
import { silenceSays } from './moved';

/**
 * Why one sharp change (00691) happened: the brand's or one competitor's
 * metric on one platform, the last 3 or 7 days against the 28 before, told
 * with the row's own values. Counted the way the daily check counts
 * (change_alert_sums, 00748): only the prompts asked in both periods, each
 * weighing the same on both sides. A change found before that rule was
 * counted over every prompt: its values are kept, and the same prompts'
 * values stand beside them, so a prompt list that grew in between is said
 * first. Pure, so every number an answer may say is computed here.
 */

/** Truly asked days a pair needs in the earlier period (00748). */
const MIN_BASE_RUNS = 3;
/** Pairs asked in both periods, and answers a side, before the same prompts are compared (the daily check's own). */
export const MIN_SHARED_PAIRS = 10;
export const MIN_SHARED_ANSWERS = 30;
/** Of the row's change, what the same prompts must show for it not to be the prompt list's. */
const HOLDS_SHARE = 0.5;
/** Points a prompt's share of answers has to move to be listed. */
const MIN_PROMPT_MOVE = 10;
/** Points the brand has to lose on a prompt for a competitor to have taken its place there. */
const LOST_POINTS = 25;
/** Prompts listed, at most. */
export const MAX_ROWS = 5;
/** Pages listed, at most, and the answers a newly cited one needs. */
const MAX_PAGES = 4;
const MIN_PAGE_ANSWERS = 2;

/** One subject's counts over some answers. */
export interface SubjectCounts {
  mentions: number;
  mentionAnswers: number;
  citationAnswers: number;
  sumInvPosition: number;
  positionCount: number;
  citations: number;
}

/** A prompt × platform × location's counts in one period, as change_alert_cells sums them. */
export interface PairCounts {
  /** Days it was really asked (weekly answers carried onto a day aren't). */
  runs: number;
  answers: number;
  brand: SubjectCounts & { sumPosition: number; negative: number };
  rival: SubjectCounts;
  /** Every tracked competitor's mentions, and every page cited. */
  allMentions: number;
  citationLinks: number;
}

export interface PairCell {
  key: string;
  promptId: string;
  platform: string;
  a: PairCounts | null;
  b: PairCounts | null;
}

/** What a prompt's moves are counted on. */
export type ChangeBy = 'named' | 'cited' | 'negative' | 'position';

/** A prompt's answers in both periods, for the change's subject. */
export interface ChangePrompt {
  prompt: string;
  slug: string;
  /** Answers that name (or cite, or are negative about) the subject; for a position, those with one. */
  hits_before: number;
  answers_before: number;
  hits_now: number;
  answers_now: number;
  /** The average position; only when the change is one. */
  place_before?: number | null;
  place_now?: number | null;
  /** Place in `answers` of one that shows it; null when none was found. */
  open: number | null;
}

/** A prompt where the brand lost its place while a competitor came in. */
export interface TookPlace {
  prompt: string;
  slug: string;
  rival: string;
  you_before: number;
  you_now: number;
  rival_before: number;
  rival_now: number;
  answers_before: number;
  answers_now: number;
  open: number | null;
}

/** A page the later answers cite, or the earlier ones did. */
export interface ChangePage {
  url: string;
  owner: 'you' | 'competitor' | 'other';
  answers: number;
  prompts: number;
}

/** The change as its row on Visibility › Overview has it, and what is behind it. */
export interface WhyChange {
  subject: { kind: 'brand' | 'competitor'; name: string };
  metric: ChangeMetric;
  /** The platform's slug; null when several were read together. */
  platform: string | null;
  /** The daily check found it, so the values are its row's; false for a comparison typed by hand. */
  found_by_check: boolean;
  /** Good or bad news for the brand: a competitor's rise is bad. */
  bad_news: boolean;
  /**
   * What the values were counted over: same_prompts, those asked in both
   * periods; all_prompts, a change found before that rule, or too few shared.
   */
  counted_over: 'same_prompts' | 'all_prompts';
  /**
   * prompt_list: the prompt list changed and the same prompts moved little or
   * the other way; same_prompts: they moved too; cannot_compare: too few asked
   * in both; no_detail: only the row's own values could be read.
   */
  verdict: 'prompt_list' | 'same_prompts' | 'cannot_compare' | 'no_detail';
  same_prompts: { prompts: number; value_a: number; value_b: number } | null;
  all_prompts: { value_a: number | null; value_b: number | null } | null;
  list: {
    added: number;
    removed: number;
    /** The value on the added prompts alone, now. */
    value_on_added: number | null;
  };
  /** A competitor added later is compared from its first answer. */
  tracked_from: string | null;
  /** The prompts asked in both periods where the subject moved most, the change's way. */
  moved: { by: ChangeBy; up: boolean; total: number; rows: ChangePrompt[] };
  /**
   * Where a competitor took the brand's place; null when the change can't be
   * read that way. `by`: its counts are of the answers citing them (a citation
   * share's), else of those naming them; absent on an analysis kept before.
   */
  took_place: { by?: 'named' | 'cited'; total: number; rows: TookPlace[] } | null;
  /** Of the moved prompts' answers: pages cited now and not before, and own pages no longer cited. */
  pages: { cited_now: ChangePage[]; own_lost: ChangePage[]; prompts_read: number } | null;
  /** Own pages whose AI-reach signals changed between the periods (Site Audit). */
  site: { url: string; direction: 'worse' | 'better'; signals: string[] }[];
}

const round = (value: number) => Math.round(value * 10) / 10;
const rate = (hits: number, answers: number) => (answers > 0 ? (100 * hits) / answers : 0);

const NO_SUBJECT: SubjectCounts = {
  mentions: 0,
  mentionAnswers: 0,
  citationAnswers: 0,
  sumInvPosition: 0,
  positionCount: 0,
  citations: 0,
};
export const NO_COUNTS: PairCounts = {
  runs: 0,
  answers: 0,
  brand: { ...NO_SUBJECT, sumPosition: 0, negative: 0 },
  rival: NO_SUBJECT,
  allMentions: 0,
  citationLinks: 0,
};

const addAll = <T extends object>(x: T, y: T, times = 1): T => {
  const out = { ...x } as Record<string, unknown>;
  for (const [key, value] of Object.entries(y)) {
    out[key] =
      typeof value === 'number'
        ? (out[key] as number) + value * times
        : addAll(out[key] as object, value as object, times);
  }
  return out as T;
};

const totalOf = (counts: { counts: PairCounts; weight?: number }[]): PairCounts =>
  counts.reduce((sum, { counts: c, weight }) => addAll(sum, c, weight ?? 1), NO_COUNTS);

/** The daily check's metric over some counts (server lib/notifications/change-alerts.js metricValue); null with nothing to count. */
export function changeValue(
  metric: ChangeMetric,
  kind: WhyChange['subject']['kind'],
  c: PairCounts,
): number | null {
  const own = kind === 'brand' ? c.brand : c.rival;
  const share = (num: number, den: number) => (den > 0 ? round((100 * num) / den) : null);
  switch (metric) {
    case 'visibility': {
      const value = computeAiVisibilityScore({
        answers: c.answers,
        mentionAnswers: own.mentionAnswers,
        citationAnswers: own.citationAnswers,
        positionFactor: own.positionCount > 0 ? own.sumInvPosition / own.positionCount : null,
      });
      return value === null ? null : round(value);
    }
    case 'share_of_voice':
      return share(own.mentions, c.brand.mentions + c.allMentions);
    case 'citation_share':
      return share(own.citations, c.citationLinks);
    case 'negative_sentiment':
      return kind === 'brand' ? share(c.brand.negative, c.brand.mentionAnswers) : null;
    case 'average_position':
      return kind === 'brand' && c.brand.positionCount > 0
        ? round(c.brand.sumPosition / c.brand.positionCount)
        : null;
  }
}

/** Asked in both periods as 00748 has it: any answer lately, 3 truly asked days before. */
const isShared = (cell: PairCell) =>
  !!cell.a && !!cell.b && cell.b.answers > 0 && cell.a.runs >= MIN_BASE_RUNS;

const hitsOf = (by: ChangeBy, kind: WhyChange['subject']['kind'], c: PairCounts) => {
  const own = kind === 'brand' ? c.brand : c.rival;
  if (by === 'cited') return own.citationAnswers;
  if (by === 'negative') return c.brand.negative;
  return by === 'position' ? own.positionCount : own.mentionAnswers;
};

const BY: Record<ChangeMetric, ChangeBy> = {
  visibility: 'named',
  share_of_voice: 'named',
  citation_share: 'cited',
  negative_sentiment: 'negative',
  average_position: 'position',
};

/** A prompt on a platform, its locations together, in both periods. */
interface PromptCounts {
  promptId: string;
  slug: string;
  a: PairCounts;
  b: PairCounts;
}

const byPrompt = (cells: PairCell[]): PromptCounts[] => {
  const out = new Map<string, PromptCounts>();
  for (const cell of cells) {
    const key = `${cell.promptId}|${cell.platform}`;
    const was = out.get(key) ?? {
      promptId: cell.promptId,
      slug: cell.platform,
      a: NO_COUNTS,
      b: NO_COUNTS,
    };
    out.set(key, { ...was, a: addAll(was.a, cell.a!), b: addAll(was.b, cell.b!) });
  }
  return [...out.values()];
};

export interface ChangeCounts {
  change: Omit<WhyChange, 'subject' | 'moved' | 'took_place' | 'pages' | 'site'>;
  valueA: number | null;
  valueB: number | null;
  /** The standard error of the change; null when it can't be measured. */
  se: number | null;
  sharedPairs: number;
  runs: { a: number; b: number; cells: number };
  by: ChangeBy;
  up: boolean;
  /** Prompts to read and list, by id: where the subject moved most. */
  moved: PromptCounts[];
  movedTotal: number;
  /** Prompts the brand lost its place on, the largest loss first. */
  lost: PromptCounts[];
}

/** Everything the counts alone say: values, verdict, and the prompts to look into. */
export function countChange(input: {
  metric: ChangeMetric;
  kind: WhyChange['subject']['kind'];
  cells: PairCell[];
  /** The row's stored values; null for a comparison typed by hand. */
  row: { baseline: number; current: number } | null;
  platform: string | null;
  trackedFrom: string | null;
}): ChangeCounts {
  const { metric, kind, cells, row } = input;
  const shared = cells.filter(isShared);
  const asked = (period: 'a' | 'b') =>
    cells.filter((cell) => (cell[period]?.answers ?? 0) > 0) as PairCell[];

  const all = {
    a: totalOf(asked('a').map((cell) => ({ counts: cell.a! }))),
    b: totalOf(asked('b').map((cell) => ({ counts: cell.b! }))),
  };
  const baseTotal = shared.reduce((sum, cell) => sum + cell.a!.answers, 0);
  const nowTotal = shared.reduce((sum, cell) => sum + cell.b!.answers, 0);
  const comparable =
    shared.length >= MIN_SHARED_PAIRS &&
    baseTotal >= MIN_SHARED_ANSWERS &&
    nowTotal >= MIN_SHARED_ANSWERS;
  const same = {
    // Each pair weighs in the earlier period what it does in the later one.
    a: totalOf(
      shared.map((cell) => ({
        counts: cell.a!,
        weight: (cell.b!.answers * baseTotal) / (cell.a!.answers * nowTotal),
      })),
    ),
    b: totalOf(shared.map((cell) => ({ counts: cell.b! }))),
  };
  const valueOf = (c: PairCounts) => changeValue(metric, kind, c);
  const allValues = { value_a: valueOf(all.a), value_b: valueOf(all.b) };
  const sameA = comparable ? valueOf(same.a) : null;
  const sameB = comparable ? valueOf(same.b) : null;
  const samePrompts =
    sameA !== null && sameB !== null
      ? {
          prompts: new Set(shared.map((cell) => cell.promptId)).size,
          value_a: sameA,
          value_b: sameB,
        }
      : null;

  // The row's values stand as they are; what they were counted over is what they are nearest to.
  const far = (values: { value_a: number | null; value_b: number | null } | null) =>
    row && values && values.value_a !== null && values.value_b !== null
      ? Math.abs(values.value_a - row.baseline) + Math.abs(values.value_b - row.current)
      : Infinity;
  const overSame = samePrompts !== null && (row ? far(samePrompts) <= far(allValues) : true);
  const valueA = row?.baseline ?? (overSame ? samePrompts!.value_a : allValues.value_a);
  const valueB = row?.current ?? (overSame ? samePrompts!.value_b : allValues.value_b);
  const delta = valueA === null || valueB === null ? 0 : valueB - valueA;

  const promptsIn = (period: 'a' | 'b') => new Set(asked(period).map((cell) => cell.promptId));
  const before = promptsIn('a');
  const now = promptsIn('b');
  const added = [...now].filter((id) => !before.has(id));
  const removed = [...before].filter((id) => !now.has(id));
  const addedSet = new Set(added);
  const listChanged = added.length > 0 || removed.length > 0;
  // What every prompt together moved by: with a list that changed, the page's own numbers may
  // show a move the same prompts don't.
  const headline = overSame && !row ? (allValues.value_b ?? 0) - (allValues.value_a ?? 0) : delta;
  const sameDelta = samePrompts ? samePrompts.value_b - samePrompts.value_a : 0;
  const holds =
    Math.abs(sameDelta) >= HOLDS_SHARE * Math.abs(headline) &&
    (headline === 0 || Math.sign(sameDelta) === Math.sign(headline));

  const verdict = !samePrompts
    ? 'cannot_compare'
    : listChanged && !holds
      ? 'prompt_list'
      : 'same_prompts';

  // Where the subject moved, on the prompts asked in both periods.
  const by = BY[metric];
  const up = delta > 0;
  const prompts = byPrompt(shared);
  const moveOf = (row: PromptCounts) => {
    if (by === 'position') {
      const place = (c: PairCounts) =>
        c.brand.positionCount > 0 ? c.brand.sumPosition / c.brand.positionCount : null;
      const [was, is] = [place(row.a), place(row.b)];
      return was === null || is === null ? 0 : is - was;
    }
    const base = (c: PairCounts) => (by === 'negative' ? c.brand.mentionAnswers : c.answers);
    return rate(hitsOf(by, kind, row.b), base(row.b)) - rate(hitsOf(by, kind, row.a), base(row.a));
  };
  const enough = by === 'position' ? 1 : MIN_PROMPT_MOVE;
  const moved = prompts
    .map((row) => ({ row, by: up ? moveOf(row) : -moveOf(row) }))
    .filter((item) => item.by >= enough)
    .sort(
      (x, y) =>
        y.by * y.row.b.answers - x.by * x.row.b.answers ||
        x.row.promptId.localeCompare(y.row.promptId),
    );

  // Where the brand fell out: named (for a citation share, cited) before and silent now, or a
  // quarter of the answers fewer.
  const placeBy = by === 'cited' ? 'citationAnswers' : 'mentionAnswers';
  const lost = prompts
    .map((row) => {
      const [was, is] = [row.a.brand[placeBy], row.b.brand[placeBy]];
      const fell = rate(was, row.a.answers) - rate(is, row.b.answers);
      const gone = was > 0 && is === 0 && silenceSays(was, row.a.answers, row.b.answers);
      return { row, fell, lost: gone || (fell >= LOST_POINTS && row.b.answers >= MIN_BASE_RUNS) };
    })
    .filter((item) => item.lost)
    .sort((x, y) => y.fell - x.fell || x.row.promptId.localeCompare(y.row.promptId));

  // The swing of a share this size at this many answers: the mentions' pooled rate.
  const counted = overSame ? same : all;
  const [na, nb] = [counted.a.answers, counted.b.answers];
  const pooled =
    na > 0 && nb > 0 ? (hitsOf(by, kind, counted.a) + hitsOf(by, kind, counted.b)) / (na + nb) : 0;
  const se =
    na >= MIN_SHARED_ANSWERS && nb >= MIN_SHARED_ANSWERS && by !== 'position'
      ? round(100 * Math.sqrt(pooled * (1 - pooled) * (1 / na + 1 / nb)))
      : null;

  return {
    change: {
      metric,
      platform: input.platform,
      found_by_check: row !== null,
      bad_news:
        delta !== 0 &&
        isBadNews({ competitorId: kind === 'brand' ? null : 'c', metric, change: delta }),
      // A move the same prompts don't show was not counted over them.
      counted_over:
        overSame && !(row && verdict === 'prompt_list') ? 'same_prompts' : 'all_prompts',
      verdict,
      same_prompts: samePrompts,
      all_prompts: allValues,
      list: {
        added: added.length,
        removed: removed.length,
        value_on_added:
          added.length > 0
            ? valueOf(
                totalOf(
                  asked('b')
                    .filter((cell) => addedSet.has(cell.promptId))
                    .map((cell) => ({ counts: cell.b! })),
                ),
              )
            : null,
      },
      tracked_from: input.trackedFrom,
    },
    valueA,
    valueB,
    se,
    sharedPairs: shared.length,
    runs: {
      a: cells.reduce((sum, cell) => sum + (cell.a?.runs ?? 0), 0),
      b: cells.reduce((sum, cell) => sum + (cell.b?.runs ?? 0), 0),
      cells: cells.length,
    },
    by,
    up,
    moved: moved.map((item) => item.row),
    movedTotal: moved.length,
    lost: lost.map((item) => item.row),
  };
}

/** One answer read for the moved prompts: whom it names and what it cites, never its words. */
export interface ReadAnswer {
  id: string;
  promptId: string;
  slug: string;
  date: string;
  period: 'a' | 'b';
  /** Names the brand, and where. */
  named: boolean;
  position: number | null;
  /** The tracked competitors it names, and those whose site it cites. */
  rivals: string[];
  citedRivals: string[];
  /** The pages it cites; `subject`: on the change's subject's own site. */
  pages: { key: string; url: string; owner: ChangePage['owner']; subject: boolean }[];
}

const pageList = (
  pages: Map<string, { url: string; owner: ChangePage['owner']; answers: number; in: Set<string> }>,
) =>
  [...pages.values()]
    .filter((page) => page.answers >= MIN_PAGE_ANSWERS)
    .sort((x, y) => y.answers - x.answers || x.url.localeCompare(y.url))
    .slice(0, MAX_PAGES)
    .map((page) => ({
      url: page.url,
      owner: page.owner,
      answers: page.answers,
      prompts: page.in.size,
    }));

/** The analysis as a run keeps it (WhyResult), its `change` the part an answer and its card tell. */
export function explainAlert(input: {
  counts: ChangeCounts;
  subject: WhyChange['subject'];
  periodA: { from: string; to: string };
  periodB: { from: string; to: string };
  words: Map<string, string>;
  /** The answers read of `counts.moved` and `counts.lost`'s first prompts. */
  answers: ReadAnswer[];
  /** Prompts whose answers were all read (`promptId|slug`): pages are drawn from these only. */
  whole: Set<string>;
  site: WhyChange['site'];
}): WhyResult {
  const { counts, subject } = input;
  const open: WhyAnswerRef[] = [];
  const keyOf = (row: { promptId: string; slug: string }) => `${row.promptId}|${row.slug}`;
  const readOf = new Map<string, ReadAnswer[]>();
  for (const answer of input.answers) {
    const key = keyOf(answer);
    readOf.set(key, [...(readOf.get(key) ?? []), answer]);
  }
  const lately = (row: PromptCounts) =>
    (readOf.get(keyOf(row)) ?? [])
      .filter((answer) => answer.period === 'b')
      .sort((x, y) => y.date.localeCompare(x.date));
  /** The newest of the later answers that shows it, as one the card opens; its place. */
  const openOne = (
    row: PromptCounts,
    prompt: string,
    ...shows: ((answer: ReadAnswer) => boolean)[]
  ) => {
    const list = lately(row);
    const found = shows.map((show) => list.find(show)).find(Boolean);
    if (!found) return null;
    const at = open.findIndex((item) => item.answer.id === found.id);
    if (at >= 0) return at;
    const answer: EvidenceRef = { type: 'answer', id: found.id, date: found.date, period: 'b' };
    open.push({ prompt, position: found.position, answer });
    return open.length - 1;
  };

  // Where a competitor came in while the brand fell out. For a competitor's own change it is
  // that competitor; for the brand's, the one its answers name most more often.
  // A citation share is told by who is cited, the rest by who is named.
  const byCited = counts.by === 'cited';
  const placeBy = byCited ? 'citationAnswers' : 'mentionAnswers';
  const rivalsIn = (answer: ReadAnswer) => (byCited ? answer.citedRivals : answer.rivals);
  const hasBrand = (answer: ReadAnswer) =>
    byCited ? answer.pages.some((page) => page.owner === 'you') : answer.named;
  const rivalOn = (row: PromptCounts): Omit<TookPlace, 'prompt' | 'slug' | 'open'> | null => {
    if (subject.kind === 'competitor') {
      return {
        rival: subject.name,
        you_before: row.a.brand[placeBy],
        you_now: row.b.brand[placeBy],
        rival_before: row.a.rival[placeBy],
        rival_now: row.b.rival[placeBy],
        answers_before: row.a.answers,
        answers_now: row.b.answers,
      };
    }
    // From the answers read, all four counted over them; not from a part of them.
    if (!input.whole.has(keyOf(row))) return null;
    const read = readOf.get(keyOf(row)) ?? [];
    const [was, is] = (['a', 'b'] as const).map((period) =>
      read.filter((answer) => answer.period === period),
    );
    const hits = (list: ReadAnswer[], name: string) =>
      list.filter((answer) => rivalsIn(answer).includes(name)).length;
    return (
      [...new Set(read.flatMap(rivalsIn))]
        .map((rival) => ({
          rival,
          you_before: was.filter(hasBrand).length,
          you_now: is.filter(hasBrand).length,
          rival_before: hits(was, rival),
          rival_now: hits(is, rival),
          answers_before: was.length,
          answers_now: is.length,
        }))
        .sort((x, y) => rose(y) - rose(x) || x.rival.localeCompare(y.rival))[0] ?? null
    );
  };
  const rose = (row: Omit<TookPlace, 'prompt' | 'slug' | 'open'>) =>
    rate(row.rival_now, row.answers_now) - rate(row.rival_before, row.answers_before);
  const ourLoss =
    counts.change.bad_news &&
    (counts.change.metric === 'visibility' ||
      counts.change.metric === 'share_of_voice' ||
      counts.change.metric === 'citation_share');
  const taken = ourLoss
    ? counts.lost.flatMap((row) => {
        const rival = rivalOn(row);
        const prompt = input.words.get(row.promptId);
        if (!rival || !prompt) return [];
        return rose(rival) >= MIN_PROMPT_MOVE ? [{ row, rival, prompt }] : [];
      })
    : [];
  const tookPlace = ourLoss
    ? {
        by: byCited ? ('cited' as const) : ('named' as const),
        total: taken.length,
        rows: taken.slice(0, MAX_ROWS).map(({ row, rival, prompt }) => ({
          prompt,
          slug: row.slug,
          ...rival,
          open: openOne(
            row,
            prompt,
            (answer) => rivalsIn(answer).includes(rival.rival) && !hasBrand(answer),
            (answer) => rivalsIn(answer).includes(rival.rival),
          ),
        })),
      }
    : null;

  const shows = (answer: ReadAnswer) => {
    if (counts.by === 'position' || counts.by === 'negative') return answer.named;
    const named =
      subject.kind === 'competitor' ? answer.rivals.includes(subject.name) : answer.named;
    const there = counts.by === 'cited' ? answer.pages.some((page) => page.subject) : named;
    return there === counts.up;
  };
  const place = (c: PairCounts) =>
    c.brand.positionCount > 0 ? round(c.brand.sumPosition / c.brand.positionCount) : null;
  const movedRows = counts.moved.slice(0, MAX_ROWS).flatMap((row) => {
    const prompt = input.words.get(row.promptId);
    if (!prompt) return [];
    const base = (c: PairCounts) => (counts.by === 'negative' ? c.brand.mentionAnswers : c.answers);
    return [
      {
        prompt,
        slug: row.slug,
        hits_before: hitsOf(counts.by, subject.kind, row.a),
        answers_before: base(row.a),
        hits_now: hitsOf(counts.by, subject.kind, row.b),
        answers_now: base(row.b),
        ...(counts.by === 'position'
          ? { place_before: place(row.a), place_now: place(row.b) }
          : {}),
        open: openOne(row, prompt, shows),
      },
    ];
  });

  // Pages cited in one period and in none of the other's answers, on prompts read whole.
  const cited = { a: new Map(), b: new Map() } as Record<
    'a' | 'b',
    Map<string, { url: string; owner: ChangePage['owner']; answers: number; in: Set<string> }>
  >;
  for (const answer of input.answers) {
    if (!input.whole.has(keyOf(answer))) continue;
    for (const page of new Map(answer.pages.map((p) => [p.key, p])).values()) {
      const seen = cited[answer.period].get(page.key) ?? {
        url: page.url,
        owner: page.owner,
        answers: 0,
        in: new Set<string>(),
      };
      seen.answers += 1;
      seen.in.add(answer.promptId);
      cited[answer.period].set(page.key, seen);
    }
  }
  const only = (period: 'a' | 'b', keep: (owner: ChangePage['owner']) => boolean) =>
    new Map(
      [...cited[period]].filter(
        ([key, page]) => !cited[period === 'a' ? 'b' : 'a'].has(key) && keep(page.owner),
      ),
    );

  const { valueA, valueB } = counts;
  const delta = valueA === null || valueB === null ? null : round(valueB - valueA);
  const sameDelta = counts.change.same_prompts
    ? round(counts.change.same_prompts.value_b - counts.change.same_prompts.value_a)
    : null;
  const lowerIsBetter =
    counts.change.metric === 'average_position' || counts.change.metric === 'negative_sentiment';
  const change: WhyChange = {
    subject,
    ...counts.change,
    moved: { by: counts.by, up: counts.up, total: counts.movedTotal, rows: movedRows },
    took_place: tookPlace,
    pages:
      input.whole.size > 0
        ? {
            cited_now: pageList(only('b', () => true)),
            own_lost: pageList(only('a', (owner) => owner === 'you')),
            prompts_read: input.whole.size,
          }
        : null,
    site: input.site,
  };
  return {
    metric: KEPT_AS[counts.change.metric],
    unit: counts.change.metric === 'average_position' ? 'positions' : 'pts',
    period_a: input.periodA,
    period_b: input.periodB,
    value_a: valueA,
    value_b: valueB,
    delta,
    se: counts.se,
    noise_verdict:
      delta === null || (counts.se === null && counts.change.verdict === 'cannot_compare')
        ? 'not_measurable'
        : counts.se !== null && Math.abs(delta) <= 2 * counts.se
          ? 'within_normal_swing'
          : 'beyond_normal_swing',
    direction: !delta ? 'flat' : delta > 0 !== lowerIsBetter ? 'improved' : 'declined',
    change_point: null,
    mix_effect: {
      contribution: delta !== null && sameDelta !== null ? round(delta - sameDelta) : 0,
      share: null,
      prompts_added: counts.change.list.added,
      prompts_removed: counts.change.list.removed,
      engines_added: [],
      engines_removed: [],
    },
    change,
    answers: open,
    causes: [],
    excluded_cells: 0,
    stable_cells: counts.sharedPairs,
    unmentioned_cells: { a: 0, b: 0 },
    evidence_partial: false,
    unexplained: { kind: 'unexplained', contribution: 0, share: null },
  };
}

/** The metric an analysis is kept under (chat_why_analyses' own list, 00420); the change names its own. */
export const KEPT_AS: Record<ChangeMetric, WhyMetric> = {
  visibility: 'visibility_score',
  share_of_voice: 'share_of_voice',
  citation_share: 'citations',
  average_position: 'avg_position',
  negative_sentiment: 'mention_rate',
};

/** A value as its row on Overview shows it: "34.5/100", "12%", "3.2". */
export const changeUnit = (metric: ChangeMetric) =>
  PERCENT_METRICS.includes(metric) ? '%' : metric === 'visibility' ? '/100' : '';
