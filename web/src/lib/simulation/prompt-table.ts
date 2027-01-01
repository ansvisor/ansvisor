import { platformLabel } from '@/config/platform-labels';
import type { DemandLevel } from '@/lib/prompt-demand';
import type { PromptOriginId } from '@/lib/prompt-origin';
import { basisOf, levelOf, type BasisById } from './basis';
import type { ResultRow } from './results';
import type { SimulationText } from './words';

/** The tables of the PDFs, in words, ready to draw (_report-pdf.tsx). */

/** How a file says things: the reader's language, numbers and places. */
export interface FileWords {
  t: SimulationText;
  percent: (share: number) => string;
  number: (n: number) => string;
  country: (region: string) => string;
  demand: (level: DemandLevel) => string;
  /** Where a prompt came from, as Tracked Prompts names it. */
  source: (source: PromptOriginId) => string;
}

/** A prompt's Demand, its source and whether it has a basis, as three cells of a sheet. */
export function basisCells(
  row: { promptId: string | null },
  bases: BasisById,
  { t, demand, source }: Pick<FileWords, 't' | 'demand' | 'source'>,
): (string | null)[] {
  const basis = basisOf(row, bases);
  if (!basis) return [null, null, null];
  const level = levelOf(basis);
  return [
    level ? demand(level) : null,
    source(basis.source),
    t(basis.asked ? 'basis.asked' : 'basis.guess'),
  ];
}

/** A value and how strong it is; without a share it is only words. */
export type TableCell = { value: string; share: number | null } | null;

export interface TableLine {
  text: string;
  /** Where the prompt belongs: its topic, country, demand and tags. */
  scope: string;
  cells: TableCell[];
  last: string;
}

/** Prompts, topics or personas, with a column for each platform. */
export interface PromptTable {
  heading: string;
  note: string;
  /** The heading of the first column. */
  first: string;
  platforms: string[];
  /** The heading of the last column; none without one. */
  last: string | null;
  /** The lines under their bands; a table of one kind has no band. */
  groups: { band: string | null; lines: TableLine[] }[];
}

export const platformNames = (platforms: readonly string[]) =>
  platforms.map((id) => platformLabel(id));

/** One line's cells, a platform without a result left empty. */
export const cellsOf = (
  platforms: readonly string[],
  shareOf: (platform: string) => number | null | undefined,
  percent: FileWords['percent'],
): TableCell[] =>
  platforms.map((id) => {
    const share = shareOf(id);
    return share == null ? null : { value: percent(share), share };
  });

/** What a prompt belongs to, in one line. */
export function scopeText(
  row: Pick<ResultRow, 'promptId' | 'topic' | 'regions' | 'tags'>,
  { t, country, demand }: FileWords,
  bases: BasisById,
): string {
  const basis = basisOf(row, bases);
  const level = levelOf(basis);
  return [
    row.topic?.name,
    ...row.regions.map(country),
    basis && t(basis.asked ? 'basis.asked' : 'basis.guess'),
    level && t('download.demandIs', { level: demand(level) }),
    row.tags.length > 0 && t('download.tagIs', { tags: row.tags.join(', ') }),
  ]
    .filter(Boolean)
    .join(' · ');
}
