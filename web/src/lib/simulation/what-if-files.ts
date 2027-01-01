import type { Sheet } from 'write-excel-file/browser';
import { platformLabel } from '@/config/platform-labels';
import type { BasisById } from './basis';
import {
  cellsOf,
  platformNames,
  scopeText,
  type FileWords,
  type PromptTable,
  type TableCell,
} from './prompt-table';
import type { ResultNeed, TriedPrompt } from './results';
import type { WhatIf, WhatIfId } from './what-if';
import { changeText } from './words';

/** "What if?" for one prompt on all its platforms, as files. */

/** A platform's result now, with the choice, and with each change alone. */
export interface WhatIfPlatform {
  platform: string;
  now: number;
  /** Null where nothing is chosen, or its answers have it all already. */
  chosen: number | null;
  /** Only the changes its answers leave to be made. */
  alone: Map<WhatIfId, number>;
}

/** `base` is asked with nothing chosen: its effects are each change's alone. */
export const whatIfPlatform = (
  platform: string,
  base: WhatIf,
  chosen: WhatIf | null,
  customers: number,
): WhatIfPlatform => ({
  platform,
  now: base.before.share,
  chosen: chosen?.after?.share ?? null,
  alone: new Map(base.options.map((o) => [o.id, base.before.share + (100 * o.effect) / customers])),
});

const FIRST: WhatIfId[] = ['name', 'recommend', 'first'];

export interface WhatIfSource {
  prompt: TriedPrompt;
  needs: readonly ResultNeed[];
  platforms: WhatIfPlatform[];
  /** What is chosen, in words. */
  choice: string[];
  bases: BasisById;
}

/** Every change some platform's answers leave to be made, in the screen's order. */
function changesOf({ platforms, needs }: WhatIfSource): WhatIfId[] {
  const open = new Set(platforms.flatMap((p) => [...p.alone.keys()]));
  return [...FIRST, ...needs.map((n): WhatIfId => `need:${n.id}`)].filter((id) => open.has(id));
}

/** In whole points, as the two shares beside it are read. */
const points = (from: number, to: number) => Math.round(to) - Math.round(from);

/** Where the prompt belongs: under the report's title. */
export const whatIfScope = ({ prompt, bases }: WhatIfSource, words: FileWords) =>
  [scopeText(prompt, words, bases), words.t(`results.stages.${prompt.stage}`)]
    .filter(Boolean)
    .join(' · ');

export function whatIfTables(
  source: WhatIfSource,
  { t, percent, number }: FileWords & { number: (n: number, signed?: boolean) => string },
): PromptTable[] {
  const { prompt, needs, platforms, choice } = source;
  const ids = platforms.map((p) => p.platform);
  const of = new Map(platforms.map((p) => [p.platform, p]));
  const already: TableCell = { value: t('whatIf.already'), share: null };
  const measure = t(`results.${prompt.stage}.question`);
  const together: PromptTable = {
    heading: t('whatIf.together'),
    note: `${measure} ${choice.join(' + ')}`,
    first: t('results.platforms'),
    platforms: [t('whatIf.now'), t('whatIf.then'), t('whatIf.difference')],
    last: null,
    groups: [
      {
        band: null,
        lines: platforms.map((p) => ({
          text: platformLabel(p.platform),
          scope: '',
          cells: [
            { value: percent(p.now), share: p.now },
            p.chosen === null ? already : { value: percent(p.chosen), share: p.chosen },
            p.chosen === null
              ? null
              : { value: number(points(p.now, p.chosen), true), share: null },
          ],
          last: '',
        })),
      },
    ],
  };
  const alone: PromptTable = {
    heading: t('whatIf.alone'),
    note: measure,
    first: t('whatIf.change'),
    platforms: platformNames(ids),
    last: null,
    groups: [
      {
        band: null,
        lines: [
          {
            text: t('whatIf.now'),
            scope: '',
            cells: cellsOf(ids, (id) => of.get(id)!.now, percent),
            last: '',
          },
          ...changesOf(source).map((change) => ({
            text: changeText(t, change, needs),
            scope: '',
            cells: ids.map((id): TableCell => {
              const share = of.get(id)!.alone.get(change);
              return share === undefined ? already : { value: percent(share), share };
            }),
            last: '',
          })),
        ],
      },
    ],
  };
  return choice.length ? [together, alone] : [alone];
}

export function whatIfWorkbook(
  source: WhatIfSource,
  { t, country }: FileWords,
  { rightToLeft = false } = {},
): Sheet<Blob>[] {
  const { prompt, needs, platforms, choice } = source;
  const countries = prompt.regions.length > 0;
  const columns: [string, number][] = [
    [t('results.questionColumn'), 56],
    [t('download.columns.topic'), 24],
    ...(countries ? [[t('download.columns.country'), 20] as [string, number]] : []),
    [t('download.columns.stage'), 20],
    [t('download.columns.platform'), 22],
    [t('download.columns.measure'), 28],
    [t('whatIf.change'), 60],
    [t('download.columns.before'), 14],
    [t('download.columns.after'), 14],
    [t('whatIf.difference'), 16],
  ];
  const line = ({ platform, now }: WhatIfPlatform, change: string, then?: number | null) => [
    prompt.text,
    prompt.topic?.name ?? null,
    ...(countries ? [prompt.regions.map(country).join('; ')] : []),
    t(`results.stages.${prompt.stage}`),
    platformLabel(platform),
    t(`results.${prompt.stage}.you`),
    change,
    Math.round(now),
    then == null ? t('whatIf.already') : Math.round(then),
    then == null ? null : points(now, then),
  ];
  return [
    {
      sheet: t('download.sheets.results'),
      stickyRowsCount: 1,
      rightToLeft,
      columns: columns.map(([, width]) => ({ width })),
      data: [
        columns.map(([value]) => ({ value, fontWeight: 'bold' as const })),
        ...platforms.flatMap((p) => [
          ...(choice.length
            ? [line(p, `${t('whatIf.together')}: ${choice.join(' + ')}`, p.chosen)]
            : []),
          ...changesOf(source).map((id) => line(p, changeText(t, id, needs), p.alone.get(id))),
        ]),
      ],
    },
  ] as Sheet<Blob>[];
}
