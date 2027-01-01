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
} from './prompt-table';
import { average, RESULT_STAGES, type ResultRow } from './results';
import { orderPlatforms } from './setup';
import { wordedReason } from './words';

/** A prompt that was simulated in one country: its latest results, and every run's day. */
export interface HistoryRow {
  /** Null when it is no longer tracked. */
  promptId: string | null;
  /** What to run again (unit.ts); null when it is no longer tracked in that country. */
  again: string | null;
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
  bases?: BasisById;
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

export type HistoryWords = FileWords & { day: (at: string) => string };

/** The list as a sheet: a row for each prompt on each platform. */
export function historyWorkbook(
  rows: HistoryRow[],
  bases: BasisById,
  words: HistoryWords,
  { rightToLeft = false } = {},
): Sheet<Blob>[] {
  const { t, country, day } = words;
  // A column only where there is a country to tell from another.
  const countries = rows.some(({ results: [first] }) => first.regions.length);
  const columns: [string, number][] = [
    [t('results.questionColumn'), 56],
    [t('download.columns.topic'), 24],
    ...(countries ? [[t('download.columns.country'), 20] as [string, number]] : []),
    [t('download.columns.stage'), 20],
    [t('download.columns.tag'), 20],
    [t('download.columns.demand'), 14],
    [t('download.columns.source'), 24],
    [t('basis.filter'), 18],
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
            ...(countries ? [r.regions.map(country).join('; ')] : []),
            t(`results.stages.${r.stage}`),
            r.tags.join('; '),
            ...basisCells(r, bases, words),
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

/** The list as tables, one for each stage: each stage measures something else. */
export function historyTables(
  rows: HistoryRow[],
  bases: BasisById,
  words: HistoryWords,
): PromptTable[] {
  const { t, percent, day } = words;
  const platforms = orderPlatforms([
    ...new Set(rows.flatMap((r) => r.results.map((one) => one.platform))),
  ]);
  return RESULT_STAGES.flatMap((stage) => {
    const list = rows.filter((r) => r.results[0].stage === stage);
    if (!list.length) return [];
    const lines = list.map(({ results, dates }) => ({
      text: results[0].text,
      scope: scopeText(results[0], words, bases),
      cells: cellsOf(platforms, (id) => results.find((r) => r.platform === id)?.share, percent),
      last: day(dates[0]),
    }));
    return [
      {
        heading: t(`results.stages.${stage}`),
        note: t(`results.${stage}.question`),
        first: t('results.questionColumn'),
        platforms: platformNames(platforms),
        last: t('download.columns.last'),
        groups: [{ band: null, lines }],
      },
    ];
  });
}
