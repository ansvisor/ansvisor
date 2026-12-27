'use client';

import type { ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Plus } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { useBrandFreshness, useStaleDay } from '@/components/providers/brand-freshness-provider';
import { buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { Skeleton } from '@/components/ui/skeleton';
import { useFirstRun } from '@/hooks/use-first-run';
import { useUserRole } from '@/hooks/use-user-role';
import { ACTION_CENTER_ALL, ACTION_VIEW_PAGES, type ActionViewKey } from '@/lib/action-center/tabs';
import type { ViewFacts } from '@/lib/action-center/view-facts';
import { viewerTimeZone } from '@/lib/time-zone';
import { cn } from '@/lib/utils';
import { changeTone, useScore } from './today/today-parts';
import { useViewFacts } from './use-view-facts';

/**
 * The Actions tab's frame (owner, 27 Dec 2026: one place for the work): under
 * the tabs one thin row of facts, then one card headed "Actions" with the
 * switch Today | Playbook | All and a line saying what the view is. The three
 * keep their own addresses and share this frame, so only the rows change.
 */

/** One fact: its name, its figure, and a few words after it. */
export interface Fact {
  key: string;
  label: ReactNode;
  /** Undefined while it reads; null shows a dash. */
  value: ReactNode | null | undefined;
  note?: ReactNode;
}

/** The thin facts row: four cells on one line, two by two where it is narrow. */
export function FactsRow({ facts }: { facts: readonly Fact[] }) {
  const t = useTranslations('actionCenter.views');
  return (
    <div className="@container">
      <dl
        aria-label={t('factsLabel')}
        data-slot="action-facts"
        className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border @2xl:grid-cols-4"
      >
        {facts.map((fact) => (
          <div key={fact.key} data-fact={fact.key} className="min-w-0 bg-card px-4 py-2.5">
            <dt className="text-xs text-muted-foreground">{fact.label}</dt>
            <dd className="mt-0.5 min-h-6 text-[13px] text-muted-foreground">
              {fact.value === undefined ? (
                <Skeleton className="h-5 w-20" />
              ) : (
                <>
                  <span className="text-base font-bold tracking-tight text-foreground tabular-nums">
                    {fact.value ?? '–'}
                  </span>
                  {fact.note && <> {fact.note}</>}
                </>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/**
 * The facts of a normal day: the visibility score and its change, the rank,
 * what was done this week and the playbook. Before the first AI answers the
 * score waits for them and the third cell counts the answers in.
 */
export function BrandFacts({ brandId }: { brandId: string | null }) {
  const facts = useViewFacts(brandId);
  return <FactsRow facts={useBrandFacts(facts)} />;
}

function useBrandFacts(facts: ViewFacts): Fact[] {
  const t = useTranslations('actionCenter.views.facts');
  const tStand = useTranslations('actionCenter.today.stand');
  const { score, change } = useScore();
  const { stale, paused } = useBrandFreshness();
  const staleDay = useStaleDay();
  const firstRun = useFirstRun();
  const { standing, playbook } = facts;
  const waiting = facts.lastRunAt === null;
  const reading = !waiting && standing === undefined;

  return [
    {
      key: 'score',
      label: tStand('scoreLabel'),
      value: reading ? undefined : standing ? score(standing.score) : null,
      note: standing ? (
        <>
          <span>{tStand('outOf')}</span>{' '}
          {stale
            ? staleDay && tStand(paused ? 'pausedLastRun' : 'noRunSince', { date: staleDay })
            : standing.change !== null && (
                <span className={cn('font-medium', changeTone(standing.change))}>
                  {standing.change === 0
                    ? tStand('noChange')
                    : tStand('change', { change: change(standing.change) })}
                </span>
              )}
        </>
      ) : waiting ? (
        t('afterFirst')
      ) : null,
    },
    {
      key: 'rank',
      label: t('rank'),
      value: reading ? undefined : standing?.neighbour ? `#${standing.rank}` : null,
      note: standing?.neighbour ? t('of', { count: standing.of }) : null,
    },
    waiting
      ? {
          key: 'answers',
          label: t('answers'),
          value: firstRun?.progress ? t('ratio', firstRun.progress) : null,
          note: firstRun?.progress ? t('soFar') : null,
        }
      : {
          key: 'done',
          label: t('done'),
          value: facts.doneThisWeek,
          note:
            typeof facts.doneThisWeek === 'number' ? (
              <>
                {t('doneUnit', { count: facts.doneThisWeek })}
                {facts.measuring ? (
                  <>
                    {' · '}
                    <Link
                      href="/dashboard/reports/impact"
                      data-facts-measuring
                      className="underline underline-offset-2 hover:text-foreground"
                    >
                      {t('measuring', { count: facts.measuring })}
                    </Link>
                  </>
                ) : null}
              </>
            ) : null,
        },
    {
      key: 'playbook',
      label: t('playbook'),
      value:
        playbook === undefined
          ? undefined
          : playbook?.started
            ? t('ratio', { current: playbook.complete, total: playbook.total })
            : null,
      note: !playbook
        ? null
        : !playbook.started
          ? t('notStarted')
          : playbook.complete < playbook.total
            ? t('steps', { day: Math.min(playbook.day ?? 1, 14) })
            : t('allSteps'),
    },
  ];
}

/** "Tuesday, Nov 11 · Brewline Coffee · AI answers updated 1 hour ago", the same on the three views. */
export function ActionsLine({
  brandId,
  brand,
  paused = null,
}: {
  brandId: string | null;
  brand: string | null;
  /** After the plan ended: "tracking paused since Nov 14", in place of when answers came in. */
  paused?: string | null;
}) {
  const t = useTranslations('actionCenter.today');
  const format = useFormatter();
  const { lastRunAt, zone } = useViewFacts(brandId);
  const now = new Date();
  const parts = [
    format.dateTime(now, {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
      timeZone: zone ?? viewerTimeZone(),
    }),
    brand,
    paused
      ? paused
      : lastRunAt === undefined
        ? null
        : lastRunAt === null
          ? t('noAnswersYet')
          : t('updated', { ago: format.relativeTime(new Date(lastRunAt), now) }),
  ];
  return <>{parts.filter(Boolean).join(' · ')}</>;
}

/** Today | Playbook | All, each with its count once known. */
function ViewSwitch({ view, facts }: { view: ActionViewKey; facts: ViewFacts }) {
  const t = useTranslations('actionCenter.views');
  const { playbook } = facts;
  const counts: Record<ActionViewKey, number | null> = {
    today: facts.todayRows ?? null,
    // Steps left; none before a route is picked, or once all are done.
    playbook: playbook?.started ? playbook.total - playbook.complete || null : null,
    all: facts.openActions ?? null,
  };
  return (
    <nav
      aria-label={t('label')}
      className="flex max-w-full flex-wrap gap-0.5 rounded-lg border bg-transparent p-0.5 dark:bg-muted/40"
    >
      {ACTION_VIEW_PAGES.map(({ key, href }) => {
        const current = key === view;
        const count = counts[key];
        return (
          <Link
            key={key}
            href={href}
            aria-current={current ? 'page' : undefined}
            data-action-view={key}
            className={cn(
              'inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium whitespace-nowrap transition-colors',
              current ? SEGMENT_ON : SEGMENT_OFF,
            )}
          >
            {t(key)}
            {count !== null && (
              <span data-count={key} className="text-xs font-normal tabular-nums opacity-80">
                {count}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

/** The card's head: "Actions", the switch, what sits at its right, and the view's line. */
export function ActionsCardHead({
  brandId,
  view,
  line,
  aside,
}: {
  brandId: string | null;
  view: ActionViewKey;
  /** What the view is, when it isn't its usual line. */
  line?: ReactNode;
  aside?: ReactNode;
}) {
  const t = useTranslations('actionCenter.views');
  const facts = useViewFacts(brandId);
  return (
    <div className="space-y-2" data-slot="actions-card-head">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="text-base font-semibold">{t('title')}</h2>
        <ViewSwitch view={view} facts={facts} />
        {aside && <div className="ms-auto flex items-center gap-1.5">{aside}</div>}
      </div>
      <p className="text-[13px] text-muted-foreground">{line ?? t(`lines.${view}`)}</p>
    </div>
  );
}

/** Today's and the Playbook's card: the head, then their groups. */
export function ActionsCard({
  children,
  ...head
}: {
  brandId: string | null;
  view: ActionViewKey;
  line?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card data-slot="actions-card" className="gap-0 py-0">
      <div className="space-y-4 p-4">
        <ActionsCardHead {...head} />
        {children}
      </div>
    </Card>
  );
}

/** ＋ New action on Today and the Playbook: opens All with its panel (admins and managers). */
export function NewActionLink() {
  const t = useTranslations('actionCenter.actionsPage');
  const { canManage } = useUserRole();
  if (!canManage) return null;
  return (
    <Link
      href={`${ACTION_CENTER_ALL}?new=1`}
      data-action="actions.newAction"
      className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'gap-1.5')}
    >
      <Plus className="h-4 w-4" aria-hidden="true" />
      {t('newAction.button')}
    </Link>
  );
}
