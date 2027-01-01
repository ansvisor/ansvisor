import type { Sheet } from 'write-excel-file/browser';
import {
  EFFECTS,
  comparedOn,
  sitesToBeOn,
  missingOf,
  suggestedOf,
  wayOf,
  type AgentResult,
  type AgentTaskRow,
} from './agent-results';
import {
  changePage,
  changeWords,
  conditionsText,
  factLabel,
  factText,
  noResultText,
  suggestionWords,
  type Numbers,
} from './agent-words';
import type { BasisById } from './basis';
import { basisCells, type FileWords } from './prompt-table';
import type { SimulationText } from './words';

/** One run of the AI agents as an Excel workbook, in the screen's words. */

export interface TaskRead {
  row: AgentTaskRow;
  /** Null for a task without a result. */
  result: AgentResult | null;
}

/** Each task's result, one after the other. Rejects when one can't be read: no half files. */
export async function readTasks(
  rows: readonly AgentTaskRow[],
  read: (id: string) => Promise<AgentResult>,
): Promise<TaskRead[]> {
  const all: TaskRead[] = [];
  for (const row of rows) all.push({ row, result: row.found ? await read(row.id) : null });
  return all;
}

type Cell = string | number | null;

export function agentWorkbook(
  tasks: readonly TaskRead[],
  t: SimulationText,
  numbers: Numbers,
  {
    country,
    bases,
    demand,
    source,
    rightToLeft = false,
  }: Pick<FileWords, 'country' | 'demand' | 'source'> & {
    bases: BasisById;
    rightToLeft?: boolean;
  },
): Sheet<Blob>[] {
  const col = (key: 'kind' | 'conditions' | 'rival' | 'rivalTries' | 'name' | 'type' | 'page') =>
    t(`aiAgents.results.file.${key}`);
  const TASK = t('aiAgents.pick.task');
  const sheet = (name: string, head: string[], widths: number[], data: Cell[][]) => ({
    sheet: name,
    stickyRowsCount: 1,
    rightToLeft,
    columns: widths.map((width) => ({ width })),
    data: [head.map((value) => ({ value, fontWeight: 'bold' as const })), ...data],
  });
  const read = tasks.flatMap(({ result }) => (result ? [result] : []));

  const summary = tasks.map(({ row, result }): Cell[] => {
    const names = result?.own ? result.outcome?.names?.[result.own] : null;
    return [
      row.text,
      ...basisCells(row, bases, { t, demand, source }),
      t(row.kind === 'inform' ? 'aiAgents.tasks.question' : 'aiAgents.pick.task'),
      result?.task.country ? country(result.task.country) : null,
      result ? conditionsText(t, numbers, result.task) || null : null,
      result ? null : noResultText(t, row.reason),
      ...(result ? wayOf(result).map((s) => s.left) : [null, null, null, null]),
      result?.outcome?.nobody ?? null,
      row.rival?.name ?? null,
      row.rival?.chosen ?? null,
      names?.recommended ?? null,
      names?.named ?? null,
      names?.link ?? null,
    ];
  });
  // A column for every thing some task compared.
  const compared = [...new Set(read.flatMap(comparedOn))];
  const labelled = compared.map((fact) => ({
    fact,
    label: factLabel(t, read.find((r) => comparedOn(r).includes(fact))!, fact),
  }));
  const pages = read.flatMap((result) =>
    result.companies.map((c): Cell[] => [
      result.task.text,
      c.own ? t('results.you') : c.name,
      t(`aiAgents.results.types.${c.type}`),
      c.url,
      result.outcome?.chosen[c.id] ?? 0,
      ...labelled.map(({ fact }) =>
        comparedOn(result).includes(fact)
          ? factText(t, numbers, c, fact, result.task.currency).text
          : null,
      ),
    ]),
  );
  const suggestions = read.flatMap((result) => [
    ...suggestedOf(result).map((one): Cell[] => {
      const { change, effect } = one;
      const { verb, title, why } = suggestionWords(t, result, one);
      return [
        result.task.text,
        `${verb}: ${title}`,
        why,
        changePage(result, change),
        t(`jobs.effect.${EFFECTS[effect]}`),
      ];
    }),
    ...missingOf(result).map(({ change }): Cell[] => {
      const { verb, title } = changeWords(t, result, change);
      return [
        result.task.text,
        `${verb}: ${title}`,
        t('aiAgents.results.suggestions.alone'),
        changePage(result, change),
        null,
      ];
    }),
    ...sitesToBeOn(result).map(({ company, times }): Cell[] => [
      result.task.text,
      `${t('jobs.verbs.list')}: ${company.name}`,
      t('aiAgents.results.sites.count', { count: times, tries: result.outcome!.tries }),
      null,
      null,
    ]),
  ]);

  return [
    sheet(
      t('aiAgents.check.tasks'),
      [
        TASK,
        t('download.columns.demand'),
        t('download.columns.source'),
        t('basis.filter'),
        col('kind'),
        t('download.columns.country'),
        col('conditions'),
        t('aiAgents.results.noResult'),
        t('aiAgents.results.way.steps.both.search'),
        t('aiAgents.results.way.steps.both.page'),
        t('aiAgents.results.way.steps.choose.conditions'),
        t('aiAgents.results.way.steps.choose.choice'),
        t('aiAgents.results.choose.nobody'),
        col('rival'),
        col('rivalTries'),
        t('aiAgents.results.names.recommended'),
        t('aiAgents.results.names.named'),
        t('aiAgents.results.names.link'),
      ],
      [60, 14, 24, 16, 14, 18, 34, 34, 16, 18, 24, 16, 18, 28, 18, 16, 16, 18],
      summary,
    ),
    sheet(
      t('aiAgents.results.file.pages'),
      [
        TASK,
        col('name'),
        col('type'),
        col('page'),
        t('aiAgents.results.file.tries'),
        ...labelled.map((l) => l.label),
      ],
      [60, 28, 16, 50, 18, ...labelled.map(() => 20)],
      pages,
    ),
    sheet(
      t('tabs.suggestions'),
      [
        TASK,
        t('aiAgents.results.file.what'),
        t('aiAgents.results.file.why'),
        col('page'),
        t('aiAgents.results.file.effect'),
      ],
      [60, 56, 56, 50, 20],
      suggestions,
    ),
    {
      ...sheet(
        t('download.sheets.about'),
        [t('title')],
        [90],
        [[t('results.notForecast')], [t('aiAgents.results.whatIf.estimate')]],
      ),
      stickyRowsCount: 0,
    },
  ] as Sheet<Blob>[];
}
