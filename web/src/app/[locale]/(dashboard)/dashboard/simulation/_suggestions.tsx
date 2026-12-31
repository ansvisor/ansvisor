'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { getPathSuggestions } from '@/lib/actions/simulation-path';
import { jobsOf, type Job, type JobEffect } from '@/lib/simulation/jobs';
import { shortUrl, type ResultRow } from '@/lib/simulation/results';
import {
  asksOf,
  firstSuggestions,
  type ArticleSuggestion,
  type PathSuggestions,
  type SiteSuggestion,
  type Suggestion,
} from '@/lib/simulation/suggestions';
import { jobPrompts, jobSteps, jobText, type SimulationText } from '@/lib/simulation/words';
import { Chip } from './_answer-path';
import { ResultCard } from './_result-parts';

const TONES: Record<JobEffect, 'good' | 'some' | 'none'> = {
  high: 'good',
  medium: 'some',
  low: 'none',
};

/** Undefined while they are read, null when they can't be. */
type Found = PathSuggestions | null | undefined;

/**
 * Articles to write and sites to be on, for one country's results: read once
 * for the summary and the list of all of them.
 */
export function usePathSuggestions(brandId: string, rows: ResultRow[]) {
  const { asks, left } = asksOf(rows);
  // As one text: the lists themselves are new at every draw.
  const asked = JSON.stringify(asks);
  const [read, setRead] = useState<{ asked: string; found: PathSuggestions | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (asked === '[]') return;
    let current = true;
    getPathSuggestions(brandId, JSON.parse(asked))
      .catch(() => null)
      .then((found) => {
        if (current) setRead({ asked, found });
      });
    return () => {
      current = false;
    };
  }, [brandId, asked, attempt]);
  const found: Found = !asks.length
    ? { articles: [], sites: [] }
    : read?.asked === asked
      ? read.found
      : undefined;
  return {
    found,
    left,
    looked: asks.length,
    retry: () => {
      setRead(null);
      setAttempt((n) => n + 1);
    },
  };
}
export type Suggestions = ReturnType<typeof usePathSuggestions>;

interface Opens {
  /** A result, by its prediction. */
  onOpen: (id: string) => void;
  /** A prompt's way into the answers. */
  onPath: (promptKey: string) => void;
}

/** What a page job asks for: to add only what the page was read to lack. */
function jobAsks(job: Job): { verb: 'add' | 'clear' | 'check'; needs: string[] | null } {
  if (job.says?.missing.length) return { verb: 'add', needs: job.says.missing };
  if (job.says?.yes.length) return { verb: 'clear', needs: job.says.yes };
  return { verb: 'check', needs: null };
}

function Item({
  verb,
  title,
  details,
  effect,
  openName,
  onOpen,
}: {
  verb: string;
  title: string;
  details: { text: string; address?: boolean }[];
  effect?: JobEffect;
  openName: string;
  onOpen: () => void;
}) {
  const t = useTranslations('simulation');
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-[1_1_14rem] space-y-0.5">
        <p className="font-medium break-words">
          <span className="me-2 inline-block rounded-md bg-muted px-2 py-0.5 text-[13px]">
            {verb}
          </span>
          <bdi>{title}</bdi>
        </p>
        {details.map(({ text, address }) => (
          <p
            key={text}
            className={address ? 'break-all' : 'text-[13px] break-words text-muted-foreground'}
          >
            <bdi dir={address ? 'ltr' : undefined}>{text}</bdi>
          </p>
        ))}
      </div>
      <div className="flex items-center gap-2">
        {effect && <Chip tone={TONES[effect]}>{t(`jobs.effect.${effect}`)}</Chip>}
        <Button
          variant="outline"
          size="sm"
          data-card-image="skip"
          aria-label={t('results.openOne', { name: openName })}
          onClick={onOpen}
        >
          {t('results.open')}
        </Button>
      </div>
    </li>
  );
}

function useItems({ onOpen, onPath }: Opens) {
  const t: SimulationText = useTranslations('simulation');
  const tPath = useTranslations('simulation.answerPath');
  const tKind = useTranslations('citations.categories');
  return {
    /** `short`: what to do, without how. */
    page: (job: Job, short = false) => {
      const { verb, needs } = jobAsks(job);
      return (
        <Item
          key={`page ${job.open}`}
          verb={t(`jobs.verbs.${verb}`)}
          title={needs?.join(', ') ?? jobText(t, job)}
          details={[
            ...(job.url ? [{ text: shortUrl(job.url), address: true }] : []),
            { text: jobPrompts(t, job) },
            ...(short ? [] : jobSteps(t, job).map((text) => ({ text }))),
          ]}
          effect={job.effect}
          openName={job.prompts[0]}
          onOpen={() => onOpen(job.open)}
        />
      );
    },
    article: ({ key, title, prompts }: ArticleSuggestion) => (
      <Item
        key={`article ${key}`}
        verb={t('jobs.verbs.write')}
        title={title}
        details={
          prompts.length > 1 || prompts[0] !== title ? [{ text: jobPrompts(t, { prompts }) }] : []
        }
        openName={title}
        onOpen={() => onPath(key)}
      />
    ),
    site: ({ key, site, kind, answers, rival }: SiteSuggestion) => (
      <Item
        key={`site ${site}`}
        verb={t('jobs.verbs.list')}
        title={site}
        details={[
          {
            text: [
              tKind(kind),
              tPath('sources.count', { count: answers }),
              ...(rival ? [tPath('rival', { name: rival })] : []),
            ].join(' · '),
          },
        ]}
        openName={site}
        onOpen={() => onPath(key)}
      />
    ),
  };
}

/** The first few for one stage, on the summary. */
export function FirstSuggestions({
  rows,
  suggestions: { found },
  onAll,
  ...opens
}: Opens & { rows: ResultRow[]; suggestions: Suggestions; onAll: () => void }) {
  const t = useTranslations('simulation');
  const items = useItems(opens);
  // Not before all are read: the list would change under the hand.
  if (found === undefined) return <Skeleton className="h-48 w-full rounded-xl" />;
  const first = firstSuggestions(rows, found);
  if (!first.length) return null;
  const draw = (one: Suggestion) =>
    one.kind === 'page'
      ? items.page(one.job, true)
      : one.kind === 'article'
        ? items.article(one.article)
        : items.site(one.site);
  return (
    <ResultCard image="simulation-jobs" title={t('jobs.title')} hint={t('jobs.help')}>
      <ul className="divide-y">{first.map(draw)}</ul>
      <Button variant="outline" size="sm" className="mt-4" data-card-image="skip" onClick={onAll}>
        {t('results.seeAll')}
      </Button>
    </ResultCard>
  );
}

/** Everything to do after a simulation in one country: pages, articles and sites. */
export function SuggestionsView({
  rows,
  suggestions: { found, left, looked, retry },
  ...opens
}: Opens & { rows: ResultRow[]; suggestions: Suggestions }) {
  const t = useTranslations('simulation');
  const items = useItems(opens);
  const jobs = jobsOf(rows, Infinity);
  const card = (image: string, title: string, list: ReactNode[], hint?: string) =>
    list.length > 0 && (
      <ResultCard image={image} title={title} hint={hint}>
        <ul className="divide-y">{list}</ul>
      </ResultCard>
    );
  return (
    <>
      {card(
        'simulation-jobs',
        t('answerPath.moves.page.title'),
        jobs.map((job) => items.page(job)),
        t('jobs.help'),
      )}
      {found === undefined && <Skeleton className="h-64 w-full rounded-xl" />}
      {found === null && (
        <div
          role="alert"
          className="space-y-3 rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10"
        >
          <p>{t('jobs.failed')}</p>
          <Button variant="outline" onClick={retry}>
            {t('retry')}
          </Button>
        </div>
      )}
      {found && (
        <>
          {card(
            'simulation-articles',
            t('answerPath.moves.article.title'),
            found.articles.map(items.article),
            t('jobs.articleHelp'),
          )}
          {card(
            'simulation-sites',
            t('answerPath.moves.sources.title'),
            found.sites.map(items.site),
            t('jobs.siteHelp'),
          )}
          {!jobs.length && !found.articles.length && !found.sites.length && (
            <p className="text-sm text-muted-foreground">{t('jobs.empty')}</p>
          )}
          {left > 0 && (
            <p className="text-sm text-muted-foreground">
              {t('jobs.looked', { count: looked, left })}
            </p>
          )}
        </>
      )}
    </>
  );
}
