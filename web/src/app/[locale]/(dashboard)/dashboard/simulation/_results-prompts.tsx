'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronRight } from 'lucide-react';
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
  shortUrl,
  sortPrompts,
  type PromptSort,
  type QuestionResult,
  type ResultRow,
  type ResultStage,
} from '@/lib/simulation/results';
import { wordedReason } from '@/lib/simulation/words';
import { Choice } from './_choice';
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
}: {
  stage: ResultStage;
  questions: QuestionResult[];
  platforms: string[];
  onOpen: (id: string) => void;
}) {
  const t = useTranslations('simulation.results');
  const tAll = useTranslations('simulation');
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
    <ShareButton
      share={row.share}
      label={t('openCell', {
        question: q.text,
        platform: platformLabel(row.platform),
        share: percent(row.share),
      })}
      onClick={() => onOpen(row.id)}
    />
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
          <ul className="divide-y rounded-lg border">
            {platforms.map((id) => {
              const row = q.byPlatform.get(id);
              if (!row) return null;
              const [page] = row.page.pages;
              return (
                <li key={id}>
                  <button
                    type="button"
                    data-card-image="keep"
                    onClick={() => onOpen(row.id)}
                    className="grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto_1rem] items-center gap-x-3 gap-y-1 px-3 py-2.5 text-start transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none @2xl:grid-cols-[9rem_3.5rem_minmax(0,1fr)_1rem]"
                  >
                    <span className="min-w-0 break-words">{platformLabel(id)}</span>
                    <span className="text-end font-medium tabular-nums">{percent(row.share)}</span>
                    <span className="col-span-2 row-start-2 min-w-0 text-[13px] @2xl:col-span-1 @2xl:col-start-3 @2xl:row-start-1">
                      {page ? (
                        <span dir="ltr" className="block text-start break-all rtl:text-right">
                          {shortUrl(page.url)}
                        </span>
                      ) : (
                        <span className="block text-muted-foreground">{t('pageNotUsed')}</span>
                      )}
                      {row.reason && (
                        <span className="block break-words text-muted-foreground">
                          {wordedReason(tAll, row.reason)}
                        </span>
                      )}
                    </span>
                    <ChevronRight
                      className="col-start-3 row-start-1 size-4 text-muted-foreground @2xl:col-start-4 rtl:rotate-180"
                      aria-hidden
                    />
                  </button>
                </li>
              );
            })}
          </ul>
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
