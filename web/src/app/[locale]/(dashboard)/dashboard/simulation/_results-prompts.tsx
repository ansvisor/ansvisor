'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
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
  mostToGain,
  type PromptLayout,
  type QuestionResult,
  type ResultRow,
} from '@/lib/simulation/results';
import { basisOf, type BasisById } from '@/lib/simulation/basis';
import { BasisMark } from './_basis';
import { Change, type Changes } from './_compare';
import { PlatformRows } from './_platform-rows';
import {
  Line,
  PromptScope,
  ShareButton,
  TableOrList,
  shortName,
  usePercent,
} from './_result-parts';

/** Each prompt on its own: a table of numbers, or each platform's page and main reason. */
export function PromptsView({
  questions,
  layout,
  platforms,
  onOpen,
  changes,
  bases = {},
}: {
  questions: QuestionResult[];
  layout: PromptLayout;
  platforms: string[];
  onOpen: (id: string) => void;
  /** Against each prompt's result before, while they are compared. */
  changes?: Changes;
  bases?: BasisById;
}) {
  const t = useTranslations('simulation.results');
  const percent = usePercent();

  const rivalOf = (q: QuestionResult) =>
    q.rival
      ? t('rivalCell', {
          name: shortName(q.rival.name),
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
      <Change changes={changes} id={row.id} />
    </>
  );

  /** To the platform with the most to win. */
  const open = (q: QuestionResult) => (
    <Button
      variant="outline"
      size="sm"
      data-card-image="skip"
      aria-label={t('openOne', { name: q.text })}
      onClick={() => onOpen(mostToGain([...q.byPlatform.values()]).id)}
    >
      {t('open')}
    </Button>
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
          <TableHead>
            <span className="sr-only">{t('open')}</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {questions.map((q) => (
          <TableRow key={q.key}>
            <TableCell className="break-words whitespace-normal">
              <bdi>{q.text}</bdi>
              <PromptScope topic={q.topic} regions={q.regions} />
              <BasisMark basis={basisOf(q, bases)} />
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
            <TableCell className="text-end">{open(q)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
  const list = (
    <ul className="divide-y">
      {questions.map((q) => (
        <li key={q.key} className="space-y-2 py-3 first:pt-0 last:pb-0">
          <p className="font-medium break-words">
            <bdi>{q.text}</bdi>
            <PromptScope topic={q.topic} regions={q.regions} />
            <BasisMark basis={basisOf(q, bases)} />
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
      {questions.map((q) => (
        <li key={q.key} className="space-y-2">
          <p className="font-medium break-words">
            <bdi>{q.text}</bdi>
            <PromptScope topic={q.topic} regions={q.regions} />
            <BasisMark basis={basisOf(q, bases)} />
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

  return layout === 'table' ? <TableOrList table={table} list={list} /> : detailed;
}
