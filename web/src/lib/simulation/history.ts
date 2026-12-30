import type { Sheet } from 'write-excel-file/browser';
import { platformLabel } from '@/config/platform-labels';
import { average, RESULT_STAGES, type ResultRow, type ResultStage } from './results';
import { orderPlatforms } from './setup';
import { wordedReason, type SimulationText } from './words';

/** A prompt that was simulated: its latest results, and every run's day. */
export interface HistoryRow {
  /** Null when it is no longer tracked. */
  promptId: string | null;
  times: number;
  /** The latest first. */
  dates: string[];
  results: ResultRow[];
}

export interface HistoryPage {
  total: number;
  topics: { id: string; name: string }[];
  rows: HistoryRow[];
  next: number | null;
}

export interface HistoryAsk {
  search: string;
  /** '' for every topic. */
  topic: string;
}

export const historyKey = ({ results: [first] }: HistoryRow) => first.promptKey;

/** The own brand's average over the platforms of the prompt's latest run. */
export const historyShare = ({ results }: HistoryRow) => average(results.map((r) => r.share)) ?? 0;

/** The results, the platforms people use most first. */
export const inPlatformOrder = (results: readonly ResultRow[]) =>
  orderPlatforms(results.map((r) => r.platform)).map(
    (id) => results.find((r) => r.platform === id)!,
  );

interface Words {
  t: SimulationText;
  country: (region: string) => string;
  day: (at: string) => string;
}

/** The list as a sheet: a row for each prompt on each platform. */
export function historyWorkbook(
  rows: HistoryRow[],
  { t, country, day }: Words,
  { rightToLeft = false } = {},
): Sheet<Blob>[] {
  const columns: [string, number][] = [
    [t('results.questionColumn'), 56],
    [t('download.columns.topic'), 24],
    [t('download.columns.country'), 20],
    [t('download.columns.stage'), 20],
    [t('results.ownPage'), 44],
    [t('download.columns.platform'), 22],
    [t('download.columns.measure'), 28],
    [t('download.columns.share'), 14],
    [t('download.columns.reason'), 48],
    [t('download.columns.last'), 18],
    [t('download.columns.times'), 12],
    [t('download.columns.dates'), 44],
  ];
  return [
    {
      sheet: t('tabs.history'),
      stickyRowsCount: 1,
      rightToLeft,
      columns: columns.map(([, width]) => ({ width })),
      data: [
        columns.map(([value]) => ({ value, fontWeight: 'bold' as const })),
        ...rows.flatMap(({ results, dates, times }) =>
          inPlatformOrder(results).map((r) => [
            r.text,
            r.topic?.name ?? null,
            r.regions.map(country).join('; '),
            t(`results.stages.${r.stage}`),
            r.page.pages[0]?.url ?? null,
            platformLabel(r.platform),
            t(`results.${r.stage}.you`),
            Math.round(r.share * 10) / 10,
            r.reason ? wordedReason(t, r.reason) : null,
            day(dates[0]),
            times,
            dates.map(day).join('; '),
          ]),
        ),
      ],
    },
  ] as Sheet<Blob>[];
}

/** A table of prompts with a column for each platform, as the PDF draws it. */
export interface PromptTable {
  heading: string;
  note: string;
  platforms: string[];
  /** The heading of the last column. */
  last: string;
  rows: {
    text: string;
    /** Topic and countries. */
    scope: string;
    cells: ({ value: string; share: number } | null)[];
    last: string;
  }[];
}

/** The list as tables, one for each stage: each stage measures something else. */
export function historyTables(
  rows: HistoryRow[],
  { t, country, day }: Words,
  percent: (share: number) => string,
): PromptTable[] {
  const platforms = orderPlatforms([
    ...new Set(rows.flatMap((r) => r.results.map((one) => one.platform))),
  ]);
  const tableOf = (stage: ResultStage): PromptTable[] => {
    const list = rows.filter((r) => r.results[0].stage === stage);
    if (!list.length) return [];
    return [
      {
        heading: t(`results.stages.${stage}`),
        note: t(`results.${stage}.question`),
        platforms: platforms.map((id) => platformLabel(id)),
        last: t('download.columns.last'),
        rows: list.map(({ results, dates }) => ({
          text: results[0].text,
          scope: [results[0].topic?.name, ...results[0].regions.map(country)]
            .filter(Boolean)
            .join(' · '),
          cells: platforms.map((id) => {
            const row = results.find((r) => r.platform === id);
            return row ? { value: percent(row.share), share: row.share } : null;
          }),
          last: day(dates[0]),
        })),
      },
    ];
  };
  return RESULT_STAGES.flatMap(tableOf);
}
