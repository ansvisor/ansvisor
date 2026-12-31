'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { platformLabel } from '@/config/platform-labels';
import {
  sortPrompts,
  type Comparison,
  type PromptSort,
  type QuestionResult,
  type ResultRow,
  type ResultStage,
} from '@/lib/simulation/results';
import { Change } from './_compare';
import { Choice } from './_choice';
import { PlatformRows } from './_platform-rows';
import {
  Line,
  PromptScope,
  ResultCard,
  ShareButton,
  TableOrList,
  usePercent,
} from './_result-parts';

const SORTS: PromptSort[] = ['weakest', 'strongest', 'name'];
const LAYOUTS = ['table', 'detailed'] as const;

/** Each prompt on its own: a table of numbers, or each platform's page and main reason. */
export function PromptsView({
  stage,
  questions,
  platforms,
  onOpen,
  changes = {},
}: {
  stage: ResultStage;
  questions: QuestionResult[];
  platforms: string[];
  onOpen: (id: string) => void;
  /** Against the run before, while the two are compared. */
  changes?: Comparison['results'];
}) {
  const t = useTranslations('simulation.results');
  const percent = usePercent();
  const [sort, setSort] = useState<PromptSort>('weakest');
  const [layout, setLayout] = useState<(typeof LAYOUTS)[number]>('table');
  const sorted = sortPrompts(questions, sort);
  const sorts = SORTS.map((value) => ({ value, label: t(`sort.${value}`) }));

  const rivalOf = (q: QuestionResult) =>
    q.rival
      ? t('rivalCell', {
          name: q.rival.name,
          share: percent(q.rival.share),
          platform: platformLabel(q.rival.platform),
        })
      : t('noRival');
  const share = (q: QuestionResult, row: ResultRow) => (
    <>
      <ShareButton
        share={row.share}
        label={t('openCell', {
          question: q.text,
          platform: platformLabel(row.platform),
          share: percent(row.share),
        })}
        onClick={() => onOpen(row.id)}
      />
      <Change of={changes[row.id]} />
    </>
  );

  const table = (
    <Table scrollHint>
      <TableHeader>
        <TableRow>
          <TableHead className="min-w-56">{t('questionColumn')}</TableHead>
          {platforms.map((id) => (
            <TableHead key={id} className="text-end">
              {platformLabel(id)}
            </TableHead>
          ))}
          <TableHead className="min-w-40">{t('rivalColumn')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sorted.map((q) => (
          <TableRow key={q.key}>
            <TableCell className="break-words whitespace-normal">
              <bdi>{q.text}</bdi>
              <PromptScope topic={q.topic} regions={q.regions} />
            </TableCell>
            {platforms.map((id) => {
              const row = q.byPlatform.get(id);
              return (
                <TableCell key={id} className="text-end tabular-nums">
                  {row ? share(q, row) : '–'}
                </TableCell>
              );
            })}
            <TableCell className="whitespace-normal">{rivalOf(q)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
  const list = (
    <ul className="divide-y">
      {sorted.map((q) => (
        <li key={q.key} className="space-y-2 py-3 first:pt-0 last:pb-0">
          <p className="font-medium break-words">
            <bdi>{q.text}</bdi>
            <PromptScope topic={q.topic} regions={q.regions} />
          </p>
          {platforms.map((id) => {
            const row = q.byPlatform.get(id);
            return (
              row && (
                <Line key={id} label={platformLabel(id)}>
                  {share(q, row)}
                </Line>
              )
            );
          })}
          <p className="break-words text-muted-foreground">
            {t('rivalColumn')}: <span className="text-foreground">{rivalOf(q)}</span>
          </p>
        </li>
      ))}
    </ul>
  );
  const detailed = (
    <ul className="@container space-y-5">
      {sorted.map((q) => (
        <li key={q.key} className="space-y-2">
          <p className="font-medium break-words">
            <bdi>{q.text}</bdi>
            <PromptScope topic={q.topic} regions={q.regions} />
          </p>
          <PlatformRows
            rows={platforms.flatMap((id) => q.byPlatform.get(id) ?? [])}
            onOpen={onOpen}
            changes={changes}
          />
        </li>
      ))}
    </ul>
  );

  return (
    <ResultCard image="simulation-results" title={t(`${stage}.question`)} hint={t('tableHelp')}>
      <div
        className="mb-4 flex flex-wrap items-center justify-between gap-2"
        data-card-image="skip"
      >
        <Select items={sorts} value={sort} onValueChange={(next) => next && setSort(next)}>
          <SelectTrigger className="pe-3" aria-label={t('sort.label')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {sorts.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div role="group" aria-label={t('layout.label')} className="flex gap-1.5">
          {LAYOUTS.map((id) => (
            <Choice
              key={id}
              on={id === layout}
              onClick={() => setLayout(id)}
              className="px-2.5 py-1"
            >
              {t(`layout.${id}`)}
            </Choice>
          ))}
        </div>
      </div>
      {layout === 'table' ? <TableOrList table={table} list={list} /> : detailed}
    </ResultCard>
  );
}
