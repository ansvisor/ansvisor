'use client';

import { useTranslations } from 'next-intl';
import { ArrowLeft } from 'lucide-react';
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
  platformAverage,
  shortUrl,
  type QuestionResult,
  type ResultStage,
  type TopicResult,
  type TopicSummary,
} from '@/lib/simulation/results';
import { topReasons, wordedReason } from '@/lib/simulation/words';
import {
  Line,
  PromptScope,
  ResultCard,
  ShareBars,
  ShareButton,
  TableOrList,
  usePercent,
} from './_result-parts';

/** Each topic's average on each platform. A topic opens to its prompts. */
export function TopicsView({
  stage,
  topics,
  summaryOf,
  platforms,
  onOpen,
}: {
  stage: ResultStage;
  topics: TopicResult[];
  summaryOf: (id: string) => TopicSummary | undefined;
  platforms: string[];
  onOpen: (id: string) => void;
}) {
  const t = useTranslations('simulation.results');
  const percent = usePercent();
  const lines = topics.map(({ topic, questions }) => {
    const id = topic?.id ?? '';
    const rival = summaryOf(id)?.brands[1];
    const name = topic?.name ?? t('noTopic');
    return {
      id,
      name,
      count: questions.length,
      cell: (platform: string) => {
        const share = platformAverage(questions, platform);
        return share === null ? '–' : percent(share);
      },
      rival: rival ? `${rival.name}, ${percent(rival.share)}` : t('noRival'),
      open: (
        <Button
          variant="outline"
          size="sm"
          aria-label={t('openOne', { name })}
          onClick={() => onOpen(id)}
        >
          {t('open')}
        </Button>
      ),
    };
  });
  const title = (line: (typeof lines)[number]) => (
    <>
      <bdi className="font-medium">{line.name}</bdi>{' '}
      <span className="text-muted-foreground tabular-nums">({line.count})</span>
    </>
  );
  return (
    <ResultCard image="simulation-topics" title={t(`${stage}.question`)}>
      <TableOrList
        table={
          <Table scrollHint>
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-40">{t('topicColumn')}</TableHead>
                {platforms.map((id) => (
                  <TableHead key={id} className="text-end">
                    {platformLabel(id)}
                  </TableHead>
                ))}
                <TableHead className="min-w-36">{t('rivalColumn')}</TableHead>
                <TableHead>
                  <span className="sr-only">{t('open')}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.map((line) => (
                <TableRow key={line.id}>
                  <TableCell className="break-words whitespace-normal">{title(line)}</TableCell>
                  {platforms.map((id) => (
                    <TableCell key={id} className="text-end tabular-nums">
                      {line.cell(id)}
                    </TableCell>
                  ))}
                  <TableCell className="whitespace-normal">
                    <bdi>{line.rival}</bdi>
                  </TableCell>
                  <TableCell className="text-end">{line.open}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        }
        list={
          <ul className="divide-y">
            {lines.map((line) => (
              <li key={line.id} className="space-y-1.5 py-3 first:pt-0 last:pb-0">
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 break-words">{title(line)}</p>
                  {line.open}
                </div>
                {platforms.map((id) => (
                  <Line key={id} label={platformLabel(id)}>
                    {line.cell(id)}
                  </Line>
                ))}
                <p className="break-words text-muted-foreground">
                  {t('rivalColumn')}: <bdi className="text-foreground">{line.rival}</bdi>
                </p>
              </li>
            ))}
          </ul>
        }
      />
    </ResultCard>
  );
}

/** One topic: whom the agents ended up with, why not the brand, and its prompts. */
export function TopicView({
  stage,
  topic: { topic, questions },
  summary,
  platforms,
  onOpen,
  onBack,
}: {
  stage: ResultStage;
  topic: TopicResult;
  summary: TopicSummary;
  platforms: string[];
  onOpen: (id: string) => void;
  onBack: () => void;
}) {
  const t = useTranslations('simulation.results');
  const tAll = useTranslations('simulation');
  const percent = usePercent();
  // The server sends the most common ones only.
  const { top, rest } = topReasons(summary.reasons, summary.reasons.length, summary.missed);
  const share = (q: QuestionResult, platform: string) => {
    const row = q.byPlatform.get(platform);
    return row ? (
      <ShareButton
        share={row.share}
        label={t('openCell', {
          question: q.text,
          platform: platformLabel(platform),
          share: percent(row.share),
        })}
        onClick={() => onOpen(row.id)}
      />
    ) : (
      '–'
    );
  };
  /** The page most cited in the prompt's answers on any platform. */
  const pageOf = (q: QuestionResult) => {
    const [page] = [...q.byPlatform.values()]
      .flatMap((r) => r.page.pages)
      .sort((a, b) => b.answers - a.answers);
    return page ? (
      <span dir="ltr" className="break-all">
        {shortUrl(page.url)}
      </span>
    ) : (
      <span className="text-muted-foreground">{t('pageNotUsed')}</span>
    );
  };
  return (
    <>
      <Button variant="outline" size="sm" onClick={onBack}>
        <ArrowLeft className="rtl:rotate-180" aria-hidden />
        {tAll('steps.back')}
      </Button>
      <h2 className="text-lg font-semibold break-words">
        <bdi>{topic?.name ?? t('noTopic')}</bdi>
      </h2>
      <div className="grid gap-4 xl:grid-cols-2">
        <ResultCard
          image="simulation-topic-who"
          title={t(`${stage}.who`)}
          hint={stage === 'bofu' ? undefined : t('several')}
        >
          <ShareBars bars={summary.brands.map((b) => ({ ...b, label: b.name }))} />
        </ResultCard>
        {summary.missed > 0 && (
          <ResultCard
            image="simulation-topic-reasons"
            title={t('topicWhy')}
            hint={t('topicWhyHelp')}
          >
            <ShareBars
              bars={[
                ...top.map((r) => ({
                  id: `${r.key}:${r.need ?? ''}`,
                  label: wordedReason(tAll, r),
                  share: (100 * r.count) / summary.missed,
                })),
                ...(rest > 0
                  ? [{ id: 'rest', label: t('otherReasons'), share: (100 * rest) / summary.missed }]
                  : []),
              ]}
            />
          </ResultCard>
        )}
      </div>
      <ResultCard image="simulation-topic-prompts" title={t('topicPrompts')} hint={t('tableHelp')}>
        <TableOrList
          table={
            <Table scrollHint>
              <TableHeader>
                <TableRow>
                  <TableHead className="min-w-56">{t('questionColumn')}</TableHead>
                  {platforms.map((id) => (
                    <TableHead key={id} className="text-end">
                      {platformLabel(id)}
                    </TableHead>
                  ))}
                  <TableHead className="min-w-40">{t('ownPage')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {questions.map((q) => (
                  <TableRow key={q.key}>
                    <TableCell className="break-words whitespace-normal">
                      <bdi>{q.text}</bdi>
                      <PromptScope topic={null} regions={q.regions} />
                    </TableCell>
                    {platforms.map((id) => (
                      <TableCell key={id} className="text-end tabular-nums">
                        {share(q, id)}
                      </TableCell>
                    ))}
                    <TableCell className="whitespace-normal">{pageOf(q)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          }
          list={
            <ul className="divide-y">
              {questions.map((q) => (
                <li key={q.key} className="space-y-2 py-3 first:pt-0 last:pb-0">
                  <p className="font-medium break-words">
                    <bdi>{q.text}</bdi>
                    <PromptScope topic={null} regions={q.regions} />
                  </p>
                  {platforms.map((id) => (
                    <Line key={id} label={platformLabel(id)}>
                      {share(q, id)}
                    </Line>
                  ))}
                  <p>{pageOf(q)}</p>
                </li>
              ))}
            </ul>
          }
        />
      </ResultCard>
    </>
  );
}
