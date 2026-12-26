'use client';

import { CardImageRow } from '@/components/card-image';
import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowRight } from 'lucide-react';
import { CLOSED_WEEK_DAYS } from '@/lib/action-center/actions-visit';
import type { PriorityLevel } from '@/lib/action-center/priority';
import { cn } from '@/lib/utils';
import { PRIORITY_BADGE } from './priority-tone';

/** What a summary card or link narrows the list to; the page holds the predicates. */
export type ActionsSummaryFocus = 'top' | 'atRisk' | 'opportunities' | 'inProgress' | 'closedWeek';

export interface ActionsSummaryCounts {
  /** Open actions: new, in progress or on hold (AC-01). */
  open: number;
  /** Created since the last visit; null on a first visit, when nothing is marked New. */
  newSinceVisit: number | null;
  /** Top actions: the highest-priority open ones (AC-006). */
  top: number;
  /** The highest level among open actions, or null when none is scored. */
  highest: PriorityLevel | null;
  /** Open Recover and Fix actions. */
  atRisk: number;
  /** Open Growth actions. */
  opportunities: number;
  inProgress: number;
  /** Counted on the server; null until read or when the read failed. */
  closedWeek: number | null;
  /** Replaced by a new action from fresh data this week; null until read. */
  refreshedWeek: number | null;
}

/**
 * The Actions list's summary as four cards (the redesign): the open actions,
 * with what is new, how they split between at risk, opportunities and the
 * rest, and what closed, is under way or was refreshed this week; then Start
 * here (the top actions and the highest priority), At risk and Opportunities.
 *
 * Every count but the open one narrows the table to what it counted, and a
 * second click lets it go (`onToggle`): the cards and the line's Closed this
 * week and In progress, as the cards and the line did before.
 */
export function ActionsSummary({
  counts,
  focus,
  onToggle,
}: {
  counts: ActionsSummaryCounts;
  focus: ActionsSummaryFocus | null;
  onToggle: (focus: ActionsSummaryFocus) => void;
}) {
  const t = useTranslations('actionCenter.actionsPage');
  const tLevels = useTranslations('actionCenter.actionsPage.priority.levels');
  const { open, atRisk, opportunities } = counts;
  const other = Math.max(0, open - atRisk - opportunities);
  const share = (count: number) => (open > 0 ? Math.round((count / open) * 100) : 0);
  const width = (count: number) => `${open > 0 ? (count / open) * 100 : 0}%`;

  return (
    <CardImageRow
      card="actions-figures"
      className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]"
    >
      {/* Where the actions went: the open count stays level as new ones come
          and others close, so the card says both. */}
      <div
        data-actions-summary=""
        className="flex flex-col gap-2.5 rounded-xl bg-card px-4 py-3.5 text-sm ring-1 ring-foreground/10"
      >
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="text-[28px] leading-none font-semibold tabular-nums">{open}</span>
          <span className="text-muted-foreground">{t('summary.openLabel', { count: open })}</span>
          {counts.newSinceVisit !== null && counts.newSinceVisit > 0 && (
            <span
              data-summary-new=""
              className="ms-auto rounded-full bg-blue-500/10 px-2 py-0.5 text-xs text-blue-700 dark:bg-blue-500/15 dark:text-blue-300"
            >
              {t('summary.new', { count: counts.newSinceVisit })}
            </span>
          )}
        </div>
        <div
          role="img"
          data-summary-bar=""
          aria-label={t('summary.bar', { atRisk, opportunities, other })}
          className="flex h-2 gap-0.5 overflow-hidden rounded bg-muted"
        >
          {atRisk > 0 && (
            <span className="bg-red-500 dark:bg-red-400" style={{ width: width(atRisk) }} />
          )}
          {opportunities > 0 && (
            <span
              className="bg-green-500 dark:bg-green-400"
              style={{ width: width(opportunities) }}
            />
          )}
          {other > 0 && <span className="flex-1 bg-muted-foreground/30" />}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {counts.closedWeek !== null && (
            <LineButton
              pressed={focus === 'closedWeek'}
              title={t('summary.closedHint', { days: CLOSED_WEEK_DAYS })}
              onClick={() => onToggle('closedWeek')}
            >
              {t('summary.closed', { count: counts.closedWeek })}
            </LineButton>
          )}
          <LineButton
            pressed={focus === 'inProgress'}
            title={t('summary.inProgressHint')}
            onClick={() => onToggle('inProgress')}
          >
            {t('summary.inProgress', { count: counts.inProgress })}
          </LineButton>
          {counts.refreshedWeek !== null && counts.refreshedWeek > 0 && (
            <span data-refreshed="" title={t('summary.refreshedHint', { days: CLOSED_WEEK_DAYS })}>
              {t('summary.refreshed', { count: counts.refreshedWeek })}
            </span>
          )}
        </div>
      </div>

      <SummaryCard
        card="top"
        pressed={focus === 'top'}
        highlight
        onClick={() => onToggle('top')}
        label={t('cards.startHere')}
        badge={
          counts.highest && (
            <span
              data-summary-highest={counts.highest}
              title={t('cards.highest', { level: tLevels(counts.highest) })}
              className={cn(
                'rounded-full border px-2 py-px text-[11px] font-medium normal-case tracking-normal',
                PRIORITY_BADGE[counts.highest],
              )}
            >
              <span aria-hidden="true">{tLevels(counts.highest)}</span>
              <span className="sr-only">
                {t('cards.highest', { level: tLevels(counts.highest) })}
              </span>
            </span>
          )
        }
        value={counts.top}
        unit={t('cards.topLabel', { count: counts.top })}
        sub={
          <>
            {t('cards.topNext')}
            <ArrowRight aria-hidden="true" className="ms-1 inline h-3 w-3 rtl:rotate-180" />
          </>
        }
      />
      <SummaryCard
        card="atRisk"
        pressed={focus === 'atRisk'}
        onClick={() => onToggle('atRisk')}
        dot="bg-red-500 dark:bg-red-400"
        label={t('cards.atRisk')}
        value={atRisk}
        unit={t('cards.share', { percent: share(atRisk) })}
        sub={t('cards.atRiskSub')}
      />
      <SummaryCard
        card="opportunities"
        pressed={focus === 'opportunities'}
        onClick={() => onToggle('opportunities')}
        dot="bg-green-500 dark:bg-green-400"
        label={t('cards.opportunities')}
        value={opportunities}
        unit={t('cards.share', { percent: share(opportunities) })}
        sub={t('cards.opportunitiesSub')}
      />
    </CardImageRow>
  );
}

/** A count on the open card's line that narrows the list, as a link reads. */
function LineButton({
  pressed,
  title,
  onClick,
  children,
}: {
  pressed: boolean;
  title: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      data-card-image="keep"
      title={title}
      className={cn(
        'rounded-sm underline-offset-2 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
        pressed && 'font-medium text-foreground underline',
      )}
    >
      {children}
    </button>
  );
}

/** Start here, At risk or Opportunities: a card that narrows the list to what it counts. */
function SummaryCard({
  card,
  pressed,
  highlight = false,
  onClick,
  dot,
  label,
  badge,
  value,
  unit,
  sub,
}: {
  card: ActionsSummaryFocus;
  pressed: boolean;
  /** Start here stands out a little: it is where to begin. */
  highlight?: boolean;
  onClick: () => void;
  /** The colour the bar gives its share. */
  dot?: string;
  label: string;
  badge?: ReactNode;
  value: number;
  unit: string;
  sub: ReactNode;
}) {
  return (
    <button
      type="button"
      data-summary-card={card}
      aria-pressed={pressed}
      data-card-image="keep"
      onClick={onClick}
      className={cn(
        'flex flex-col gap-1.5 rounded-xl bg-card px-4 py-3.5 text-start text-sm ring-1 transition-colors hover:ring-foreground/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        pressed
          ? 'bg-muted/40 ring-foreground/60'
          : highlight
            ? 'ring-foreground/25'
            : 'ring-foreground/10',
      )}
    >
      <span className="flex items-center justify-between gap-2 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
        <span className="flex items-center gap-1.5">
          {dot && <span aria-hidden="true" className={cn('h-2 w-2 rounded-full', dot)} />}
          {label}
        </span>
        {badge}
      </span>
      <span className="flex flex-wrap items-baseline gap-x-1.5">
        <span className="text-[28px] leading-tight font-semibold tabular-nums">{value}</span>
        <span className={cn(highlight ? 'font-medium' : 'text-xs text-muted-foreground')}>
          {unit}
        </span>
      </span>
      <span className="text-xs text-muted-foreground">{sub}</span>
    </button>
  );
}
