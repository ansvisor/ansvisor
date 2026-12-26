'use client';

import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { ArrowRight, ArrowUp, ChevronRight } from 'lucide-react';
import { useChatPanel } from '@/components/chat/panel/chat-panel-context';
import { CardImage } from '@/components/card-image';
import { Button } from '@/components/ui/button';
import { GoalCard, GoalEyebrow, goalMainButton } from '@/components/ui/goal-card';
import { buttonVariants } from '@/components/ui/button-variants';
import { Skeleton } from '@/components/ui/skeleton';
import { Link } from '@/i18n/navigation';
import { intlLocaleOf } from '@/lib/format';
import { cn } from '@/lib/utils';
import { numberFormat } from '@/lib/number-format';
import {
  NEAR_GAP,
  type BoardRow,
  type NextGoal,
  type PlatformLever,
  type Rung,
  type TopicLever,
} from '@/lib/competitors/next-goal';

/** How the picker's window reads in "this week / this month / this period". */
export type PeriodKind = 'week' | 'month' | 'other';

/** The topics' place, loading or read: their title and two rows of them. */
const TOPICS_PLACE = 'mt-3 lg:min-h-[72px]';

/**
 * "Your next goal" above the Tracked Competitors grid (the owner's mockup,
 * 1 Dec 2026): the rival right above you and the points between you, then
 * the fastest way up, the platform where their share leads yours most and
 * the topics where they score higher, with Build my plan (Chat's side panel,
 * the question in its box, unsent) and Compare head-to-head (as a click on
 * their card). First, it says how far behind the nearest follower is; on the
 * same score, that you're level. At #1, to stay there and show up in more
 * prompts, with Discover new prompts (Prompts › Suggestions). Scored on too few prompts, it says so and
 * sets no goal. `topics` is 'loading' while the head-to-head is read after
 * the page shows, null when there's none to show. The eyebrow names the
 * period the goal is set over, as Visibility's band does. It is the shared
 * dark goal card, the same as on Visibility and in the Playbook.
 */
export function NextGoalCard({
  goal,
  period,
  platform,
  topics,
  topicsPending = false,
  onCompare,
}: {
  goal: NextGoal;
  /** The picked range in words: "last 24 hours". */
  period: string;
  platform: PlatformLever | null;
  topics: TopicLever[] | 'loading' | null;
  /** The topics are the last range's, while the new one's are read: dimmed. */
  topicsPending?: boolean;
  onCompare: (competitorId: string) => void;
}) {
  const t = useTranslations('competitors.goal');
  const f = numberFormat(intlLocaleOf(useLocale()));
  const format = useFormatter();
  const panel = useChatPanel();

  const eyebrow = <GoalEyebrow>{t('eyebrow', { period })}</GoalEyebrow>;

  if (goal.kind === 'lowSample') {
    return (
      <GoalCard data-slot="next-goal" data-goal="lowSample">
        {eyebrow}
        <p className="mt-1 text-sm text-muted-foreground">{t('lowSample')}</p>
      </GoalCard>
    );
  }

  const compare = (row: BoardRow) =>
    row.id && (
      <Button
        type="button"
        variant="outline"
        data-action="competitors.goalCompare"
        onClick={() => onCompare(row.id!)}
      >
        {t('compare')}
      </Button>
    );

  if (goal.kind === 'top') {
    return (
      <GoalCard
        data-slot="next-goal"
        data-goal="top"
        className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0">
          {eyebrow}
          <h2 className="mt-1 text-xl font-bold tracking-tight">{t('topMore')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('topLine', { competitor: goal.follower.name, gap: f.number(goal.gap, 1) })}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Link
            href="/dashboard/prompts/suggestions"
            data-action="competitors.goalDiscoverPrompts"
            className={cn(buttonVariants(), goalMainButton)}
          >
            {t('discoverPrompts')}
            <ArrowRight className="h-4 w-4 rtl:-scale-x-100" aria-hidden />
          </Link>
          {compare(goal.follower)}
        </div>
      </GoalCard>
    );
  }

  const { you, rival } = goal;
  const rank = goal.kind === 'pass' ? rival.rank : you.rank;
  const topicList = Array.isArray(topics) ? topics : [];
  const showLevers = platform !== null || topics === 'loading' || topicList.length > 0;

  const askForPlan = () => {
    if (!panel) return;
    const parts = [
      t('planIntro', {
        kind: goal.kind,
        competitor: rival.name,
        rank,
        you: f.number(you.score),
        them: f.number(rival.score),
        gap: goal.kind === 'pass' ? f.number(goal.gap, 1) : f.number(0, 1),
      }),
    ];
    if (platform) {
      parts.push(
        t('planPlatform', {
          platform: platform.platform,
          competitor: rival.name,
          you: f.percent(platform.you),
          them: f.percent(platform.them),
        }),
      );
    }
    if (topicList.length > 0) {
      parts.push(
        t('planTopics', {
          count: topicList.length,
          topics: format.list(topicList.map((topic) => topic.topic)),
        }),
      );
    }
    parts.push(t('planAsk'));
    panel.fill(parts.join(' '));
    if (!panel.open) panel.toggle();
  };

  return (
    <GoalCard
      data-slot="next-goal"
      data-goal={goal.kind}
      // As tall as with two rows of topics: another rival's, read after the
      // card shows, don't move the road and the list under it.
      className="grid gap-4 lg:min-h-[186px] lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_auto] lg:items-center lg:gap-6"
    >
      <div className="min-w-0">
        {eyebrow}
        <h2 className="mt-1 text-xl font-bold tracking-tight">
          {goal.kind === 'pass'
            ? t('pass', { competitor: rival.name, rank })
            : t('level', { competitor: rival.name, rank })}
        </h2>
        {goal.kind === 'pass' ? (
          <>
            <p className="mt-1 text-sm text-muted-foreground">
              {t('away', {
                competitor: rival.name,
                gap: f.number(goal.gap, 1),
                you: f.number(you.score),
                them: f.number(rival.score),
              })}
            </p>
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={goal.progress}
              aria-label={t('progressLabel', {
                percent: f.percent(goal.progress),
                competitor: rival.name,
              })}
              className="mt-3 h-2 overflow-hidden rounded-full bg-muted"
            >
              <div
                data-slot="goal-progress"
                className="h-full rounded-full bg-green-600 dark:bg-green-400"
                style={{ width: `${goal.progress}%` }}
              />
            </div>
            <div className="mt-1.5 flex justify-between gap-2 text-xs text-muted-foreground tabular-nums">
              <span className="min-w-0 truncate">
                {t('you', { rank: you.rank, score: f.number(you.score) })}
              </span>
              <span className="hidden shrink-0 sm:inline">
                {t('progress', { percent: f.percent(goal.progress) })}
              </span>
              <span className="min-w-0 truncate text-end">
                {t('them', {
                  rank: rival.rank,
                  competitor: rival.name,
                  score: f.number(rival.score),
                })}
              </span>
            </div>
          </>
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">
            {t('levelLine', { score: f.number(you.score), rank })}
          </p>
        )}
      </div>

      {showLevers && (
        <div
          data-slot="goal-levers"
          className="min-w-0 border-t pt-4 lg:border-t-0 lg:border-s lg:pt-0 lg:ps-6"
        >
          <p className="text-xs text-muted-foreground">{t('fastest')}</p>
          {platform && (
            <p data-slot="goal-platform" className="mt-1 text-sm" title={t('platformTip')}>
              <span className="font-semibold">{platform.platform}</span>{' '}
              <span className="text-muted-foreground">
                ·{' '}
                {t('platform', {
                  competitor: rival.name,
                  you: f.percent(platform.you),
                  them: f.percent(platform.them),
                })}
              </span>
            </p>
          )}
          {topics === 'loading' ? (
            <div
              data-slot="goal-topics-loading"
              className={cn(TOPICS_PLACE, 'space-y-1.5')}
              aria-busy="true"
            >
              <span className="sr-only">{t('topicsLoading')}</span>
              <Skeleton className="h-4 w-40" />
              <div className="flex gap-1.5">
                <Skeleton className="h-5 w-24 rounded-full" />
                <Skeleton className="h-5 w-20 rounded-full" />
                <Skeleton className="h-5 w-16 rounded-full" />
              </div>
            </div>
          ) : (
            topicList.length > 0 && (
              <div
                aria-busy={topicsPending || undefined}
                className={cn(TOPICS_PLACE, 'transition-opacity', topicsPending && 'opacity-60')}
              >
                <p className="text-xs text-muted-foreground">{t('topics')}</p>
                <ul data-slot="goal-topics" className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
                  {topicList.map((topic) => (
                    <li
                      key={topic.topic}
                      title={t('topicTip', {
                        topic: topic.topic,
                        competitor: rival.name,
                        you: f.number(topic.you),
                        them: f.number(topic.them),
                      })}
                      className="max-w-full truncate rounded-full border bg-background px-2.5 py-0.5"
                    >
                      {topic.topic}
                    </li>
                  ))}
                </ul>
              </div>
            )
          )}
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row lg:flex-col">
        {panel?.available && (
          <Button
            type="button"
            data-action="competitors.goalPlan"
            title={t('planTip')}
            className={cn('gap-1.5', goalMainButton)}
            onClick={askForPlan}
          >
            {t('plan')}
            <ArrowRight className="h-4 w-4 rtl:-scale-x-100" aria-hidden />
          </Button>
        )}
        {compare(rival)}
      </div>
    </GoalCard>
  );
}

/** The goal's and the road's places while the first ranking is read, so the list under them doesn't move down. */
export function NextGoalSkeleton() {
  return (
    <div data-slot="next-goal-loading" aria-busy="true" className="space-y-3">
      <Skeleton className="h-72 rounded-xl border lg:h-[186px]" />
      <Skeleton className="h-[106px] rounded-xl border bg-card" />
    </div>
  );
}

/**
 * The Road to #1 under the goal: you, then each brand ranked above you, the
 * nearest first, with the points it is ahead. Those within NEAR_GAP points
 * stand out, the farther ones are muted, and with two or more within reach a
 * headline says how many. One line, scrolling sideways on a narrow screen.
 * Under it, the rivals you passed against the window of the same length
 * before, when there are any.
 */
export function RoadToTop({
  you,
  rungs,
  near,
  passed,
  periodKind,
}: {
  you: BoardRow;
  rungs: Rung[];
  near: number;
  passed: BoardRow[];
  periodKind: PeriodKind;
}) {
  const t = useTranslations('competitors.road');
  const f = numberFormat(intlLocaleOf(useLocale()));
  const format = useFormatter();
  const shownPassed = passed.slice(0, 3);
  const morePassed = passed.length - shownPassed.length;
  // "A and B"; with more after them, "A, B, C" and the count ("and 2 more").
  const passedNames = format.list(
    shownPassed.map((row) => row.name),
    morePassed > 0 ? { type: 'unit', style: 'short' } : undefined,
  );

  return (
    <section data-slot="road-to-top" data-card="box" className="rounded-xl border bg-card p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="text-sm font-semibold" data-card-image="skip">
            {t('title')}
          </h2>
          {near >= 2 && (
            <p
              data-slot="road-headline"
              className="text-sm font-medium text-green-700 dark:text-green-400"
            >
              {t('near', { count: near, points: f.number(NEAR_GAP) })}
            </p>
          )}
        </div>
        <CardImage card="road-to-1" title={t('title')} />
      </div>
      <ol
        aria-label={t('title')}
        className="mt-3 flex items-center gap-1.5 overflow-x-auto pb-1 text-sm whitespace-nowrap"
      >
        <li
          data-slot="road-you"
          className="shrink-0 rounded-lg border-2 border-primary bg-primary/5 px-2.5 py-1 dark:bg-primary/10"
        >
          <span className="font-semibold">{t('you', { rank: you.rank })}</span>{' '}
          <span className="text-muted-foreground tabular-nums">{f.number(you.score)}</span>
        </li>
        {rungs.map((rung) => (
          <li
            key={rung.row.id}
            data-slot="road-rung"
            data-near={rung.near}
            aria-label={t('rungLabel', {
              rank: rung.row.rank,
              competitor: rung.row.name,
              gap: f.number(rung.gap, 1),
            })}
            className="flex shrink-0 items-center gap-1.5"
          >
            <ChevronRight
              className="h-3.5 w-3.5 text-muted-foreground/60 rtl:-scale-x-100"
              aria-hidden
            />
            <span
              className={
                rung.near
                  ? 'rounded-lg border bg-background px-2.5 py-1'
                  : 'rounded-lg border border-dashed px-2.5 py-1 text-muted-foreground'
              }
            >
              {t('rung', { rank: rung.row.rank, competitor: rung.row.name })}{' '}
              <span
                className={
                  rung.near
                    ? 'font-medium text-green-700 tabular-nums dark:text-green-400'
                    : 'tabular-nums'
                }
              >
                {f.signed(rung.gap, 1)}
              </span>
            </span>
          </li>
        ))}
      </ol>
      {passed.length > 0 && (
        <p
          data-slot="road-passed"
          className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
        >
          <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 font-semibold text-green-700 dark:bg-green-900/40 dark:text-green-400">
            <ArrowUp className="h-3 w-3" aria-hidden />
            {t('passedBadge', { period: periodKind })}
          </span>
          {morePassed > 0
            ? t('passedMore', { names: passedNames, count: morePassed })
            : t('passed', { names: passedNames })}
        </p>
      )}
    </section>
  );
}
