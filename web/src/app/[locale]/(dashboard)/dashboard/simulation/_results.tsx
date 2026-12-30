'use client';

import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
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
  type SimulationResults,
} from '@/lib/simulation/results';
import { orderPlatforms } from '@/lib/simulation/setup';
import { cn } from '@/lib/utils';
import { PredictionView } from './_prediction';
import { ResultCard, ShareBars, usePercent } from './_result-parts';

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
      month: 'short',
      timeZone: 'UTC',
    });
  const cell = (share: number | null) => (share === null ? '–' : percent(share));

  return (
    <div className="space-y-4">
      <Untested text={t('days', { from: day(run.fromDay), to: day(run.toDay) })} />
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
      <ResultCard title={t(`${stage}.question`)} hint={t('tableHelp')}>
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
                <TableRow
                  key={`topic-${group.topic?.id ?? ''}`}
                  className="bg-muted/40 font-medium"
                >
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
                  <TableCell className="break-words whitespace-normal">{q.text}</TableCell>
                  {platforms.map((id) => {
                    const row = q.byPlatform.get(id);
                    return (
                      <TableCell key={id} className="text-end tabular-nums">
                        {row ? (
                          <button
                            type="button"
                            onClick={() => setOpen(row.id)}
                            aria-label={t('openCell', {
                              question: q.text,
                              platform: platformLabel(id),
                              share: percent(row.share),
                            })}
                            className="cursor-pointer rounded-md border px-2 py-1 font-medium transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                          >
                            {percent(row.share)}
                          </button>
                        ) : (
                          '–'
                        )}
                      </TableCell>
                    );
                  })}
                  <TableCell className="whitespace-normal">
                    {q.rival
                      ? t('rivalCell', {
                          name: q.rival.name,
                          share: percent(q.rival.share),
                          platform: platformLabel(q.rival.platform),
                        })
                      : t('noRival')}
                  </TableCell>
                </TableRow>
              )),
            ])}
          </TableBody>
        </Table>
      </ResultCard>
      {bars.length > 1 && (
        <ResultCard title={t('platforms')}>
          <ShareBars bars={bars} />
        </ResultCard>
      )}
    </div>
  );
}

/** What every result says first: it is a simulation, and unproven so far. */
function Untested({ text }: { text: string }) {
  const t = useTranslations('simulation.results');
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[13px] font-medium text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
        {t('untested')}
      </span>
      <span className="text-muted-foreground">
        {t('notForecast')} {text}
      </span>
    </div>
  );
}
