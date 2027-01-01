import { jobsOf } from './jobs';
import { factsOn } from './page-facts';
import type { Sheet } from 'write-excel-file/browser';
import { platformLabel } from '@/config/platform-labels';
import type { BasisById } from './basis';
import {
  basisCells,
  cellsOf,
  platformNames,
  scopeText,
  type FileWords,
  type PromptTable,
  type TableLine,
} from './prompt-table';
import {
  groupResults,
  platformAverage,
  promptsOf,
  RESULT_STAGES,
  shortUrl,
  sortPrompts,
  type Outcome,
  type PersonaSummary,
  type PredictionDetail,
  type QuestionResult,
  type ResultBrand,
  type ResultRow,
  type ResultStage,
  type SavedTry,
  type SimulationReason,
  type SimulationResults,
  type StageSummary,
} from './results';
import { orderPlatforms } from './setup';
import { countriesOf } from './unit';
import { verdictOf } from './what-if';
import {
  changeText,
  headlineDetail,
  headlineText,
  jobPrompts,
  jobSteps,
  jobText,
  readByText,
  reasonText,
  wordedReason,
  type SimulationText,
  topReasons,
} from './words';

/**
 * A whole simulation as files: every number as an Excel workbook, and the
 * short report the PDF draws (_report-pdf.tsx). Both are made in the browser
 * from what the API gives; nothing is worked out anew here but averages.
 */

/** A prediction as a download has it: every brand, and the customers one by one. */
export interface DownloadRow extends Omit<PredictionDetail, 'people' | 'page'> {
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
  stages: StageSummary[];
  personas: PersonaSummary[];
  bases: BasisById;
}

type Entry = { row: ResultRow; detail: DownloadRow };

/** What the cited pages say of each thing customers look for, in one cell. */
const pageSays = (t: SimulationText, { page }: ResultRow) =>
  factsOn(
    page.pages,
    page.pages.flatMap((p) => p.facts?.map((f) => f.need) ?? []),
  )
    ?.map(({ need, says }) => `${need}: ${t(`results.page.says.${says}`)}`)
    .join('; ') ?? null;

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

/** An average price: to the cent. */
const cents = (n: number | null | undefined) => (n == null ? null : Math.round(n * 100) / 100);
const round = (n: number | null | undefined) => (n == null ? null : Math.round(n * 10) / 10);
const day = (value: string) => value.slice(0, 10);

type Cell = string | number | null;

/** The workbook: what it is, then a sheet for each thing to look up. */
export function simulationWorkbook(
  source: DownloadSource,
  words: FileWords,
  { rightToLeft = false } = {},
): Sheet<Blob>[] {
  const { t, country } = words;
  const entries = inOrder(source);
  const { run, bases } = source;
  const col = (key: Parameters<typeof columnKey>[0]) => t(columnKey(key));
  // A column only where there is a country to tell from another.
  const countries = source.rows.some((r) => r.regions.length);
  const place = ({ row }: Entry): Cell[] => [
    row.text,
    ...(countries ? [row.regions.map(country).join('; ')] : []),
    t(`results.stages.${row.stage}`),
    platformLabel(row.platform),
  ];
  const PLACE = [
    t('results.questionColumn'),
    ...(countries ? [col('country')] : []),
    col('stage'),
    col('platform'),
  ];
  const PLACE_WIDTHS = [56, ...(countries ? [20] : []), 20, 22];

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
          .filter((n) => !(n.kind === 'price' && (b.facts!.price !== null || b.facts!.otherMoney)))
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
        col('tag'),
        col('demand'),
        col('source'),
        t('basis.filter'),
        t('results.ownPage'),
        t('results.page.read'),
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
      [
        24,
        ...PLACE_WIDTHS,
        20,
        14,
        24,
        18,
        44,
        48,
        14,
        28,
        14,
        14,
        26,
        16,
        48,
        18,
        22,
        32,
        18,
        18,
        14,
      ],
      entries.map((entry) => {
        const { row, detail } = entry;
        const reason = detail.why?.reasons[0];
        return [
          row.topic?.name ?? null,
          ...place(entry),
          row.tags.join('; '),
          ...basisCells(row, bases, words),
          row.page.pages[0]?.url ?? null,
          pageSays(t, row),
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
          cents(b.facts?.price) ?? (b.facts?.otherMoney ? t('results.facts.otherMoney') : null),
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
    | 'country'
    | 'tag'
    | 'demand'
    | 'source'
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

/** Bars and reasons the report shows; the other reasons are added up in one. */
const REPORT_RIVALS = 6;
const REPORT_REASONS = 5;

export interface ReportBar {
  label: string;
  value: string;
  /** Percent of the bar's full length. */
  length: number;
  own: boolean;
}

export interface ReportSection {
  /** The stage, and the country where the run has several. */
  heading: string;
  /** What it asks. */
  note: string;
  /** In how many decisions the brand came out. */
  headline: string;
  /** Who decided, and who came out most. */
  detail: string;
  brandsNote: string;
  brands: ReportBar[];
  reasons: ReportBar[];
  /** What to do first: each with its page, its prompts and its likely effect. */
  jobs: { text: string; where: string; steps: string[]; effect: string }[];
  tables: PromptTable[];
}

export interface SimulationReport {
  title: string;
  brand: string;
  days: string;
  notes: string[];
  /** What was simulated: how many prompts, where, on what. */
  scope: { label: string; value: string }[];
  sections: ReportSection[];
  /** Every prompt of the run by stage, with its page; the detailed report's. */
  all: PromptTable | null;
  tries: { question: string; changes: string; result: string; verdict: string }[];
  how: string | null;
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

/** Each value with how many prompts have it, the most common first. */
function counted(values: string[]): string {
  const times = new Map<string, number>();
  for (const value of values) times.set(value, (times.get(value) ?? 0) + 1);
  return [...times]
    .sort((a, b) => b[1] - a[1])
    .map(([value, count]) => `${value} (${count})`)
    .join(', ');
}

/**
 * The report in words, ready to draw: a part for each stage. The short one has
 * its prompts, the weakest first; the detailed one its topics and personas,
 * then every prompt with its page, and how it was worked out.
 */
export function simulationReport(
  source: DownloadSource,
  words: FileWords,
  { days, detailed = false }: { days: string; detailed?: boolean },
): SimulationReport {
  const { t, percent, country } = words;
  const entries = inOrder(source);
  const prompts = promptsOf(source.rows);
  const platforms = orderPlatforms([...new Set(source.rows.map((r) => r.platform))]);
  const names = platformNames(platforms);

  const lineOf = (q: QuestionResult, last: string): TableLine => ({
    text: q.text,
    scope: scopeText(q, words, source.bases),
    cells: cellsOf(platforms, (id) => q.byPlatform.get(id)?.share, percent),
    last,
  });
  const pageOf = (q: QuestionResult) => {
    const url = [...q.byPlatform.values()].flatMap((r) => r.page.pages[0]?.url ?? [])[0];
    return url ? shortUrl(url) : t('results.pageNotUsed');
  };

  // Each country has a part of its own: its answers are never averaged with another's.
  const regions = countriesOf(source.rows);
  type Place = { stage: ResultStage; region: string };
  const isAt =
    ({ stage, region }: Place) =>
    (r: Place) =>
      r.stage === stage && r.region === region;

  const weakest = (at: Place): PromptTable => ({
    heading: t('download.questions'),
    note: t(`results.${at.stage}.question`),
    first: t('results.questionColumn'),
    platforms: names,
    last: t('results.rivalColumn'),
    groups: [
      {
        band: null,
        lines: sortPrompts(prompts.filter(isAt(at)), 'weakest').map((q) =>
          lineOf(
            q,
            q.rival
              ? t('results.rivalCell', {
                  name: q.rival.name,
                  share: percent(q.rival.share),
                  platform: platformLabel(q.rival.platform),
                })
              : t('results.noRival'),
          ),
        ),
      },
    ],
  });
  const topics = (at: Place): PromptTable => ({
    heading: t('results.views.topics'),
    note: t('results.views.topicsHint'),
    first: t('results.topicColumn'),
    platforms: names,
    last: null,
    groups: [
      {
        band: null,
        lines: groupResults(source.rows.filter(isAt(at))).map((g) => ({
          text: g.topic?.name ?? t('results.noTopic'),
          scope: '',
          cells: cellsOf(platforms, (id) => platformAverage(g.questions, id), percent),
          last: '',
        })),
      },
    ],
  });
  const personas = (at: Place): PromptTable[] => {
    const list = source.personas.filter(isAt(at));
    if (!list.length) return [];
    return [
      {
        heading: t('results.views.personas'),
        note: t('results.views.personasHint'),
        first: t('results.personaColumn'),
        platforms: names,
        last: t('download.stopped'),
        groups: [
          {
            band: null,
            lines: list.map((p) => ({
              text: p.name,
              scope: '',
              cells: cellsOf(platforms, (id) => p.platforms[id], percent),
              last: p.reason ? wordedReason(t, p.reason) : '',
            })),
          },
        ],
      },
    ];
  };

  const sectionOf = (at: Place): ReportSection[] => {
    const { stage, region } = at;
    const list = entries.filter((e) => isAt(at)(e.row));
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
    const { top, rest } = topReasons(
      [...reasons].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
      REPORT_REASONS,
      missed,
    );
    const why = rest > 0 ? [...top, { label: t('results.otherReasons'), count: rest }] : top;
    const summary = source.stages.find(isAt(at));

    return [
      {
        heading: [
          regions.length > 1 && (country(region) || t('results.noCountry')),
          t(`results.stages.${stage}`),
        ]
          .filter(Boolean)
          .join(' · '),
        note: t(`results.${stage}.question`),
        headline: summary ? headlineText(t, summary, words.number) : percent(own),
        detail: summary
          ? `${readByText(t, summary)} ${headlineDetail(t, summary, words.number)}`
          : t(`results.${stage}.you`),
        brandsNote: t('download.average', { count: list.length }),
        brands: brands.map((b) => ({
          label: b.name,
          value: percent(b.share),
          length: b.share,
          own: b.own,
        })),
        reasons: why.map(({ label, count }) => ({
          label,
          value: percent((100 * count) / missed),
          // Of all, as the brands' bars above are.
          length: (100 * count) / missed,
          own: false,
        })),
        jobs: jobsOf(source.rows.filter(isAt(at))).map((job) => ({
          text: jobText(t, job),
          where: [job.url && shortUrl(job.url), jobPrompts(t, job)].filter(Boolean).join(' · '),
          steps: jobSteps(t, job),
          effect: t(`jobs.effect.${job.effect}`),
        })),
        tables: detailed ? [topics(at), ...personas(at)] : [weakest(at)],
      },
    ];
  };

  const stages = RESULT_STAGES.filter((stage) => prompts.some((q) => q.stage === stage));
  const all: PromptTable = {
    heading: t('download.allPrompts'),
    note: t('download.allPromptsNote'),
    first: t('results.questionColumn'),
    platforms: names,
    last: t('results.ownPage'),
    groups: stages.map((stage) => ({
      band: `${t(`results.stages.${stage}`)} · ${t(`results.${stage}.you`)}`,
      lines: prompts.filter((q) => q.stage === stage).map((q) => lineOf(q, pageOf(q))),
    })),
  };
  const agents = {
    agents: source.run.customers,
    personas: new Set(source.personas.map((p) => p.id)).size,
  };

  const tryLine = ({ row, detail }: Entry, made: SavedTry) => ({
    question: [row.text, ...row.regions.map(country), platformLabel(row.platform)].join(' · '),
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
    notes: [
      t('results.notForecast'),
      t('download.invented'),
      t('download.untested'),
      ...(source.rows.some((r) => r.otherMoney) ? [t('results.otherMoney')] : []),
    ],
    scope: [
      {
        label: t('results.views.prompts'),
        // One in two countries is one prompt.
        value: String(new Set(prompts.map((q) => q.promptId ?? q.text)).size),
      },
      {
        label: t('download.countries'),
        value: counted(prompts.flatMap((q) => q.regions.map(country))),
      },
      {
        label: t('results.views.topics'),
        value: counted(prompts.map((q) => q.topic?.name ?? t('results.noTopic'))),
      },
      {
        label: t('download.stages'),
        value: counted(prompts.map((q) => t(`results.stages.${q.stage}`))),
      },
      { label: t('results.platforms'), value: names.join(', ') },
      { label: t('download.agents'), value: t('download.agentsOf', agents) },
    ].filter((line) => line.value !== ''),
    sections: regions.flatMap((region) =>
      RESULT_STAGES.flatMap((stage) => sectionOf({ stage, region })),
    ),
    all: detailed ? all : null,
    tries: entries.flatMap((e) => e.detail.tries.map((made) => tryLine(e, made))),
    how: detailed ? t('download.how', agents) : null,
  };
}

const priceOf = (made: SavedTry, detail: DownloadRow) =>
  [made.price, detail.needs.find((n) => n.kind === 'price')?.currency].filter(Boolean).join(' ');
