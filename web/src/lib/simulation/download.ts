import type { Sheet } from 'write-excel-file/browser';
import { platformLabel } from '@/config/platform-labels';
import {
  average,
  groupResults,
  RESULT_STAGES,
  type Outcome,
  type PredictionDetail,
  type ResultBrand,
  type ResultRow,
  type ResultStage,
  type SavedTry,
  type SimulationReason,
  type SimulationResults,
} from './results';
import { orderPlatforms } from './setup';
import { verdictOf } from './what-if';
import { changeText, reasonText, type SimulationText } from './words';

/**
 * A whole simulation as files: every number as an Excel workbook, and the
 * short report the PDF draws (_report-pdf.tsx). Both are made in the browser
 * from what the API gives; nothing is worked out anew here but averages.
 */

/** A prediction as a download has it: every brand, and the customers one by one. */
export interface DownloadRow extends Omit<PredictionDetail, 'people'> {
  personas: { name: string; description: string; share: number }[];
  /** Null for a run of older rules. */
  decisions:
    | {
        /** Its place in `personas`. */
        persona: number;
        outcome: Outcome;
        /** Whom it chose, shortlisted or remembers: ids of `brands`. */
        brands: string[];
        /** Null where it ended up with the own brand. */
        reason: SimulationReason | null;
      }[]
    | null;
}

export interface DownloadPart {
  rows: DownloadRow[];
  next: number | null;
}

/** Every part of a run, one after the other. */
export async function readAllParts(
  read: (from: number) => Promise<DownloadPart>,
): Promise<DownloadRow[]> {
  const all: DownloadRow[] = [];
  for (let from: number | null = 0; from !== null; ) {
    const part: DownloadPart = await read(from);
    all.push(...part.rows);
    from = part.next;
  }
  return all;
}

export interface DownloadSource {
  brand: string;
  run: NonNullable<SimulationResults['run']>;
  rows: ResultRow[];
  details: DownloadRow[];
}

type Entry = { row: ResultRow; detail: DownloadRow };

/** The results in the order the page has them: stage, topic, question, platform. */
function inOrder({ rows, details }: DownloadSource): Entry[] {
  const byId = new Map(details.map((d) => [d.id, d]));
  return RESULT_STAGES.flatMap((stage) =>
    groupResults(rows.filter((r) => r.stage === stage)).flatMap(({ questions }) =>
      questions.flatMap(({ byPlatform }) =>
        orderPlatforms([...byPlatform.keys()]).flatMap((platform) => {
          const row = byPlatform.get(platform)!;
          const detail = byId.get(row.id);
          return detail ? [{ row, detail }] : [];
        }),
      ),
    ),
  );
}

const round = (n: number | null | undefined) => (n == null ? null : Math.round(n * 10) / 10);
const day = (value: string) => value.slice(0, 10);

type Cell = string | number | null;

/** The workbook: what it is, then a sheet for each thing to look up. */
export function simulationWorkbook(
  source: DownloadSource,
  t: SimulationText,
  { rightToLeft = false } = {},
): Sheet<Blob>[] {
  const entries = inOrder(source);
  const { run } = source;
  const col = (key: Parameters<typeof columnKey>[0]) => t(columnKey(key));
  const place = ({ row }: Entry): Cell[] => [
    row.text,
    t(`results.stages.${row.stage}`),
    platformLabel(row.platform),
  ];
  const PLACE = [t('results.questionColumn'), col('stage'), col('platform')];
  const PLACE_WIDTHS = [56, 20, 22];

  const sheet = (name: string, head: string[], widths: number[], data: Cell[][]) => ({
    sheet: name,
    stickyRowsCount: 1,
    rightToLeft,
    columns: widths.map((width) => ({ width })),
    data: [head.map((value) => ({ value, fontWeight: 'bold' as const })), ...data],
  });

  const outcomes = ['own', 'rival', 'asked', 'kept_looking', 'nobody'] as const;
  const met = (b: ResultBrand, detail: DownloadRow, value: boolean | null) =>
    b.facts
      ? detail.needs
          // A price that is said has a column of its own.
          .filter((n) => !(n.kind === 'price' && b.facts!.price !== null))
          .filter((n) => (b.facts!.needs[n.id] ?? null) === value)
          .map((n) => n.label)
          .join('; ')
      : null;

  // The same customers read many questions: each group is listed once.
  const groups = new Map<string, { topics: Set<string>; personas: DownloadRow['personas'] }>();
  for (const { row, detail } of entries) {
    const key = JSON.stringify(detail.personas);
    const group = groups.get(key) ?? { topics: new Set(), personas: detail.personas };
    group.topics.add(row.topic?.name ?? t('results.noTopic'));
    groups.set(key, group);
  }

  const sheets = [
    {
      ...sheet(
        t('download.sheets.about'),
        [t('title')],
        [34, 60],
        [
          [col('brand'), source.brand],
          [col('answersFrom'), day(run.fromDay)],
          [col('answersTo'), day(run.toDay)],
          [col('customersEach'), run.customers],
          [],
          [t('results.notForecast')],
          [t('download.invented')],
          [t('download.untested')],
        ],
      ),
      stickyRowsCount: 0,
    },
    sheet(
      t('download.sheets.results'),
      [
        col('topic'),
        ...PLACE,
        col('share'),
        col('measure'),
        col('low'),
        col('high'),
        t('results.rivalColumn'),
        col('rivalShare'),
        col('reason'),
        ...outcomes.map((id) => `${t(`results.outcomes.${id}`)} (%)`),
        col('answers'),
      ],
      [24, ...PLACE_WIDTHS, 14, 28, 14, 14, 26, 16, 48, 18, 22, 32, 18, 18, 14],
      entries.map((entry) => {
        const { row, detail } = entry;
        const reason = detail.why?.reasons[0];
        return [
          row.topic?.name ?? null,
          ...place(entry),
          round(row.share),
          t(`results.${row.stage}.you`),
          round(row.low),
          round(row.high),
          row.rival?.name ?? null,
          round(row.rival?.share),
          reason ? reasonText(t, reason, detail.needs) : null,
          // What they did is a choice's: a shortlist or a memory has none.
          ...outcomes.map((id) => (row.stage === 'bofu' ? round(detail.outcomes[id] ?? 0) : null)),
          detail.answers,
        ];
      }),
    ),
    sheet(
      t('download.sheets.brands'),
      [
        ...PLACE,
        col('brand'),
        col('share'),
        col('named'),
        t('results.facts.how'),
        t('results.facts.place'),
        col('price'),
        col('currency'),
        t('results.facts.met'),
        t('results.facts.unmet'),
        t('results.facts.unsaid'),
      ],
      [...PLACE_WIDTHS, 26, 14, 18, 22, 18, 12, 12, 40, 40, 40],
      entries.flatMap((entry) =>
        entry.detail.brands.map((b) => [
          ...place(entry),
          b.name,
          round(b.share),
          b.facts?.answers ?? 0,
          b.facts && t(`results.facts.tell.${b.facts.tell}`),
          b.facts?.place ?? null,
          b.facts?.price ?? null,
          b.facts?.price != null
            ? (entry.detail.needs.find((n) => n.kind === 'price')?.currency ?? null)
            : null,
          met(b, entry.detail, true),
          met(b, entry.detail, false),
          met(b, entry.detail, null),
        ]),
      ),
    ),
    sheet(
      t('download.sheets.reasons'),
      [...PLACE, col('reason'), col('count')],
      [...PLACE_WIDTHS, 60, 14],
      entries.flatMap((entry) =>
        (entry.detail.why?.reasons ?? []).map((reason) => [
          ...place(entry),
          reasonText(t, reason, entry.detail.needs),
          reason.count,
        ]),
      ),
    ),
    sheet(
      t('download.sheets.customers'),
      [col('topic'), col('persona'), col('looksFor'), col('outOf')],
      [36, 30, 80, 18],
      [...groups.values()].flatMap(({ topics, personas }) =>
        personas.map((p) => [[...topics].join('; '), p.name, p.description, round(p.share)]),
      ),
    ),
    sheet(
      t('download.sheets.decisions'),
      [...PLACE, col('customer'), col('persona'), col('did'), col('kept'), col('whyNot')],
      [...PLACE_WIDTHS, 14, 30, 34, 40, 60],
      entries.flatMap((entry) => {
        const { detail, row } = entry;
        const names = new Map(detail.brands.map((b) => [b.id, b.name]));
        return (detail.decisions ?? []).map((d, i) => [
          ...place(entry),
          i + 1,
          detail.personas[d.persona]?.name ?? null,
          row.stage === 'bofu' ? t(`results.outcomes.${d.outcome}`) : null,
          d.brands.map((id) => names.get(id) ?? id).join('; '),
          d.reason && reasonText(t, d.reason, detail.needs),
        ]);
      }),
    ),
    sheet(
      t('download.sheets.tries'),
      [
        ...PLACE,
        col('changes'),
        col('price'),
        col('before'),
        col('after'),
        col('low'),
        col('high'),
      ],
      [...PLACE_WIDTHS, 70, 12, 14, 14, 14, 14],
      entries.flatMap((entry) =>
        entry.detail.tries.map((made) => [
          ...place(entry),
          made.on.map((id) => changeText(t, id, entry.detail.needs)).join('; '),
          made.price,
          round(entry.detail.share),
          round(made.after.share),
          round(made.after.low),
          round(made.after.high),
        ]),
      ),
    ),
  ];
  // A sheet with nothing but its heading says nothing.
  return sheets.filter((s) => s.data.length > 1) as Sheet<Blob>[];
}

const columnKey = <
  K extends
    | 'topic'
    | 'stage'
    | 'platform'
    | 'brand'
    | 'answersFrom'
    | 'answersTo'
    | 'customersEach'
    | 'share'
    | 'measure'
    | 'low'
    | 'high'
    | 'rivalShare'
    | 'reason'
    | 'answers'
    | 'named'
    | 'price'
    | 'currency'
    | 'count'
    | 'persona'
    | 'looksFor'
    | 'outOf'
    | 'customer'
    | 'did'
    | 'kept'
    | 'whyNot'
    | 'changes'
    | 'before'
    | 'after',
>(
  key: K,
) => `download.columns.${key}` as const;

/** Bars and reasons the report shows: the rest are a handful of customers. */
const REPORT_RIVALS = 6;
const REPORT_REASONS = 5;

export interface ReportBar {
  label: string;
  value: string;
  /** Percent of the bar's full length. */
  length: number;
  own: boolean;
}

export interface SimulationReport {
  title: string;
  brand: string;
  days: string;
  notes: string[];
  sections: {
    heading: string;
    share: string;
    shareLabel: string;
    note: string;
    brands: ReportBar[];
    reasons: ReportBar[];
    questions: { text: string; share: string; rival: string }[];
  }[];
  tries: { question: string; changes: string; result: string; verdict: string }[];
}

/** The mean share of each brand over the results; one with none there has 0. */
function meanShares(entries: Entry[]): { name: string; own: boolean; share: number }[] {
  const brands = new Map<string, { name: string; own: boolean; sum: number }>();
  for (const { detail } of entries) {
    for (const { id, name, own, share } of detail.brands) {
      const brand = brands.get(id) ?? { name, own, sum: 0 };
      brand.sum += share;
      brands.set(id, brand);
    }
  }
  return [...brands.values()].map(({ name, own, sum }) => ({
    name,
    own,
    share: sum / entries.length,
  }));
}

/** The report in words, ready to draw: one part for each stage, weakest questions first. */
export function simulationReport(
  source: DownloadSource,
  t: SimulationText,
  { percent, days }: { percent: (share: number) => string; days: string },
): SimulationReport {
  const entries = inOrder(source);
  const sectionOf = (stage: ResultStage) => {
    const list = entries.filter((e) => e.row.stage === stage);
    if (!list.length) return [];
    const shares = meanShares(list);
    const own = shares.find((b) => b.own)?.share ?? 0;
    const rivals = shares.filter((b) => !b.own).sort((a, b) => b.share - a.share);
    const brands = [
      { name: source.brand, own: true, share: own },
      ...rivals.slice(0, REPORT_RIVALS),
    ].sort((a, b) => b.share - a.share);

    // By words: two topics can care about the same thing under ids of their own.
    const reasons = new Map<string, number>();
    let missed = 0;
    for (const { detail } of list) {
      missed += detail.why?.missed ?? 0;
      for (const reason of detail.why?.reasons ?? []) {
        const text = reasonText(t, reason, detail.needs);
        reasons.set(text, (reasons.get(text) ?? 0) + reason.count);
      }
    }
    const top = [...reasons].sort((a, b) => b[1] - a[1]).slice(0, REPORT_REASONS);

    const questions = groupResults(list.map((e) => e.row))
      .flatMap((g) => g.questions)
      .map((q) => ({ q, share: average([...q.byPlatform.values()].map((r) => r.share)) ?? 0 }))
      .sort((a, b) => a.share - b.share);

    return [
      {
        heading: t(`results.${stage}.question`),
        share: percent(own),
        shareLabel: t(`results.${stage}.you`),
        note: t('download.average', { count: list.length }),
        brands: brands.map((b) => ({
          label: b.name,
          value: percent(b.share),
          length: b.share,
          own: b.own,
        })),
        reasons: top.map(([label, count]) => ({
          label,
          value: percent((100 * count) / missed),
          length: (100 * count) / top[0][1],
          own: false,
        })),
        questions: questions.map(({ q, share }) => ({
          text: q.text,
          share: percent(share),
          rival: q.rival
            ? t('results.rivalCell', {
                name: q.rival.name,
                share: percent(q.rival.share),
                platform: platformLabel(q.rival.platform),
              })
            : t('results.noRival'),
        })),
      },
    ];
  };

  const tryLine = ({ row, detail }: Entry, made: SavedTry) => ({
    question: `${row.text} · ${platformLabel(row.platform)}`,
    changes: [
      ...made.on.map((id) => changeText(t, id, detail.needs)),
      ...(made.price === null ? [] : [`${t('download.columns.price')}: ${priceOf(made, detail)}`]),
    ].join(' · '),
    result: t('whatIf.fromTo', { from: percent(detail.share), to: percent(made.after.share) }),
    verdict: t(`whatIf.verdict.${verdictOf({ ...detail, outcomes: detail.outcomes }, made.after)}`),
  });

  return {
    title: t('title'),
    brand: source.brand,
    days,
    notes: [t('results.notForecast'), t('download.invented'), t('download.untested')],
    sections: RESULT_STAGES.flatMap(sectionOf),
    tries: entries.flatMap((e) => e.detail.tries.map((made) => tryLine(e, made))),
  };
}

const priceOf = (made: SavedTry, detail: DownloadRow) =>
  [made.price, detail.needs.find((n) => n.kind === 'price')?.currency].filter(Boolean).join(' ');
