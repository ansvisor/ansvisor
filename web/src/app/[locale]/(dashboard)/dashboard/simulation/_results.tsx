'use client';

import { Fragment, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { CardImageScope } from '@/components/card-image';
import { InfoTip } from '@/components/settings/info-tip';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { GOLD_SELECTED } from '@/components/ui/selected';
import { platformLabel } from '@/config/platform-labels';
import {
  groupResults,
  platformAverage,
  RESULT_STAGES,
  type ResultRow,
  type SimulationResults,
} from '@/lib/simulation/results';
import { orderPlatforms } from '@/lib/simulation/setup';
import { cn } from '@/lib/utils';
import { DownloadAll } from './_download';
import { PredictionView } from './_prediction';
import { ResultCard, ShareBars, TableOrList, Untested, usePercent } from './_result-parts';

/** The latest run's results: one stage at a time, then one question in detail. */
export function ResultsView({ brandId, results }: { brandId: string; results: SimulationResults }) {
  const t = useTranslations('simulation.results');
  const format = useFormatter();
  const percent = usePercent();
  const { run, rows } = results;
  const stages = RESULT_STAGES.filter((stage) => rows.some((r) => r.stage === stage));
  const [picked, setStage] = useState(stages[0]);
  const [open, setOpen] = useState<string | null>(null);
  // A newer run may have no row of the stage picked before.
  const stage = stages.includes(picked) ? picked : stages[0];

  const shown = rows.filter((r) => r.stage === stage);
  const platforms = orderPlatforms([...new Set(shown.map((r) => r.platform))]);
  const topics = groupResults(shown);
  const questions = topics.flatMap((group) => group.questions);
  const bars = platforms
    .map((id) => ({
      id,
      label: platformLabel(id),
      share: platformAverage(questions, id) ?? 0,
      own: true,
    }))
    .sort((a, b) => b.share - a.share);

  if (!run || !stage) return <p className="text-sm text-muted-foreground">{t('none')}</p>;

  const opened = rows.find((r) => r.id === open);
  if (opened) {
    return (
      <PredictionView
        key={opened.id}
        brandId={brandId}
        row={opened}
        others={rows.filter((r) => r.promptKey === opened.promptKey && r.stage === opened.stage)}
        onOpen={setOpen}
        onBack={() => setOpen(null)}
      />
    );
  }

  // A run without topics has no heading rows to show.
  const withTopics = topics.some((g) => g.topic);
  const day = (value: string) =>
    format.dateTime(new Date(`${value}T00:00:00Z`), {
      day: 'numeric',
      // Not the short one: it ends in a dot in some languages, and so does the sentence.
      month: 'long',
      timeZone: 'UTC',
    });
  const cell = (share: number | null) => (share === null ? '–' : percent(share));

  type Question = (typeof questions)[number];
  const rivalOf = (q: Question) =>
    q.rival
      ? t('rivalCell', {
          name: q.rival.name,
          share: percent(q.rival.share),
          platform: platformLabel(q.rival.platform),
        })
      : t('noRival');
  /** Opens one result; `named` says its platform too, where no column does. */
  const openButton = (q: Question, row: ResultRow, named = false) => (
    <button
      key={row.id}
      type="button"
      // Its number is the result: it stays in the card's picture.
      data-card-image="keep"
      onClick={() => setOpen(row.id)}
      aria-label={t('openCell', {
        question: q.text,
        platform: platformLabel(row.platform),
        share: percent(row.share),
      })}
      className={cn(
        'cursor-pointer rounded-md border px-2 py-1 font-medium tabular-nums transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        named && 'flex w-full items-center justify-between gap-3 px-3 py-2',
      )}
    >
      {named && <span className="font-normal">{platformLabel(row.platform)}</span>}
      <span>{percent(row.share)}</span>
    </button>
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
        {topics.flatMap((group) => [
          withTopics && (
            <TableRow key={`topic-${group.topic?.id ?? ''}`} className="bg-muted/40 font-medium">
              <TableCell className="whitespace-normal">
                {group.topic?.name ?? t('noTopic')}
              </TableCell>
              {platforms.map((id) => (
                <TableCell key={id} className="text-end tabular-nums">
                  {cell(platformAverage(group.questions, id))}
                </TableCell>
              ))}
              <TableCell />
            </TableRow>
          ),
          ...group.questions.map((q) => (
            <TableRow key={q.key}>
              <TableCell className="break-words whitespace-normal">
                <bdi>{q.text}</bdi>
              </TableCell>
              {platforms.map((id) => {
                const row = q.byPlatform.get(id);
                return (
                  <TableCell key={id} className="text-end tabular-nums">
                    {row ? openButton(q, row) : '–'}
                  </TableCell>
                );
              })}
              <TableCell className="whitespace-normal">{rivalOf(q)}</TableCell>
            </TableRow>
          )),
        ])}
      </TableBody>
    </Table>
  );
  const list = (
    <div className="space-y-5">
      {topics.map((group) => (
        <section key={group.topic?.id ?? ''} className="space-y-3">
          {withTopics && (
            <div className="rounded-lg bg-muted/40 px-3 py-2">
              <h3 className="font-medium break-words">{group.topic?.name ?? t('noTopic')}</h3>
              <p className="text-[13px] text-muted-foreground">
                {platforms.map((id, i) => (
                  <Fragment key={id}>
                    {i > 0 && ' · '}
                    <span className="whitespace-nowrap">
                      {platformLabel(id)} {cell(platformAverage(group.questions, id))}
                    </span>
                  </Fragment>
                ))}
              </p>
            </div>
          )}
          <ul className="divide-y">
            {group.questions.map((q) => (
              <li key={q.key} className="space-y-2 py-3 first:pt-0 last:pb-0">
                <p className="font-medium break-words">
                  <bdi>{q.text}</bdi>
                </p>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,11rem),1fr))] gap-1.5">
                  {platforms.map((id) => {
                    const row = q.byPlatform.get(id);
                    return row && openButton(q, row, true);
                  })}
                </div>
                <p className="break-words text-muted-foreground">
                  {t('rivalColumn')}: <span className="text-foreground">{rivalOf(q)}</span>
                </p>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );

  const days = t('days', { from: day(run.fromDay), to: day(run.toDay) });

  return (
    // A picture leaves the page, so it says what it is too.
    <CardImageScope range={`${days} ${t('notForecast')}`}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Untested text={days} />
          <DownloadAll brandId={brandId} results={results} days={days} />
        </div>
        {stages.length > 1 && (
          <div className="flex flex-wrap items-center gap-2">
            {stages.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={id === stage}
                onClick={() => setStage(id)}
                className={cn(
                  'cursor-pointer rounded-lg border px-3 py-1.5 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                  id === stage ? cn('border-transparent', GOLD_SELECTED) : 'bg-card hover:bg-muted',
                )}
              >
                {t(`stages.${id}`)}
              </button>
            ))}
            <InfoTip label={t('stageHelpLabel')} text={t('stageHelp')} />
          </div>
        )}
        <ResultCard image="simulation-results" title={t(`${stage}.question`)} hint={t('tableHelp')}>
          <TableOrList table={table} list={list} />
        </ResultCard>
        {bars.length > 1 && (
          <ResultCard image="simulation-platforms" title={t('platforms')}>
            <ShareBars bars={bars} />
          </ResultCard>
        )}
      </div>
    </CardImageScope>
  );
}
