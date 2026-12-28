'use client';

import { useDotViewer } from '@/components/layout/menu-dot';
import { PageDot } from '@/components/layout/page-dot';
import type { DotViewer } from '@/lib/menu-dots';
import { draftDots, pickDot, weekEnd } from '@/lib/page-dots';
import { useFormatter, useTranslations } from 'next-intl';
import { Bot, EyeOff, MoreHorizontal, Star, User, UserPlus } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { PriorityBadge } from '@/components/action-center/action-table';
import { DRAFT_METHOD_BADGE, DRAFT_STATUS_BADGE } from '@/components/content/draft-badges';
import { PreviewBadge } from '@/components/content/maturity-notice';
import { contentEditorPath, isPageType } from '@/lib/content/drafts';
import { shownItem, type QueuedDraft } from '@/lib/content/draft-queue';
import { platformNames } from '@/lib/content/impact';
import { pagePath } from '@/lib/content/overlap';
import {
  planPriorityLevel,
  type PlanAction,
  type PlanPeriod,
  type PlanRow,
  type PlanScorePart,
  type PlanWhy,
} from '@/lib/content/plan';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { QueueBadge } from './_plan-queue';

/** Create blue, Optimize amber (as the drafts' method), Protect green. */
export const PLAN_ACTION_BADGE: Record<PlanAction, string> = {
  create: DRAFT_METHOD_BADGE.create,
  optimize: DRAFT_METHOD_BADGE.optimize,
  protect: DRAFT_STATUS_BADGE.ready,
};

/**
 * The Plan's priority list (CE-014): rank, the Priority Score (what the
 * list is ranked by, with how it was worked out), the page (a new one, or
 * the brand's own), the action, why for the period with where it comes from,
 * who is on it, the button that starts it — or opens its draft — and a row
 * menu: assign it to a teammate, and for admins and managers, mark it as a
 * priority or hide it.
 */
/**
 * A row's dot, from its draft: grey while the Content Agent writes it; yellow
 * in review, or due by the end of this week and not started; red when its
 * latest send to the CMS failed. None for a row with no draft yet.
 */
export function planRowDot(row: PlanRow, week: string, viewer: DotViewer) {
  const draft = row.draft;
  if (!draft?.status) return null;
  return pickDot(
    draftDots({
      status: draft.status,
      writing: draft.writing ?? false,
      sendFailed: draft.sendFailed ?? false,
      dueThisWeek: !!draft.dueDate && draft.dueDate <= week,
    }),
    viewer,
  );
}

/** The rows picked to act on together: admins and managers on an active plan. */
export interface PlanSelection {
  selected: ReadonlySet<string>;
  onToggle: (keys: string[], on: boolean) => void;
}

/** The drafts made one after another (bulk Create), by opportunity. */
export interface PlanQueue {
  byOpportunity: ReadonlyMap<string, QueuedDraft>;
  /** Cancels one not started; absent for those who may not. */
  onCancel?: (item: QueuedDraft) => void;
}

export function PlanTable({
  rows,
  days,
  canManage,
  selection,
  queue,
  onStart,
  onAssign,
  onPriority,
  onHide,
}: {
  rows: PlanRow[];
  days: PlanPeriod;
  canManage: boolean;
  /** Adds a box to each row, and one for all the rows shown. */
  selection?: PlanSelection;
  /** Says on each row where its queued draft stands. */
  queue?: PlanQueue;
  onStart: (row: PlanRow) => void;
  onAssign: (row: PlanRow) => void;
  onPriority: (row: PlanRow, priority: boolean) => void;
  onHide: (row: PlanRow) => void;
}) {
  const t = useTranslations('contentEditor.plan');
  const tTypes = useTranslations('contentEditor.pageTypes');
  const viewer = useDotViewer();
  const now = new Date();
  const week = weekEnd(now);
  const keys = rows.map((row) => row.key);
  const picked = selection ? keys.filter((key) => selection.selected.has(key)).length : 0;

  return (
    // On the list's card: the rows scroll inside it under a header that stays
    // (owner, 11 Dec 2026), so the card's tabs and chips stay in view.
    <Table stickyHeader scrollHint>
      <TableHeader>
        <TableRow>
          {selection && (
            <TableHead className="w-8 ps-4 pe-0">
              <Checkbox
                aria-label={t('bulk.selectAll')}
                checked={picked === 0 ? false : picked === keys.length ? true : 'indeterminate'}
                onCheckedChange={(checked) => selection.onToggle(keys, checked === true)}
              />
            </TableHead>
          )}
          <TableHead className={selection ? 'w-8 ps-2' : 'w-10 ps-6'}>#</TableHead>
          {/* Narrow windows: two lines, and the score without its level's name. */}
          <TableHead className="w-16 whitespace-normal leading-tight xl:w-auto xl:whitespace-nowrap">
            {t('columns.score')}
          </TableHead>
          <TableHead>{t('columns.page')}</TableHead>
          <TableHead>{t('columns.action')}</TableHead>
          <TableHead>{t('columns.why', { days })}</TableHead>
          {/* Wide windows only: the row's button says the same once a draft exists. */}
          <TableHead className="hidden xl:table-cell">{t('columns.who')}</TableHead>
          <TableHead>
            <span className="sr-only">{t('columns.start')}</span>
          </TableHead>
          <TableHead className="w-8 ps-0 pe-3">
            <span className="sr-only">{t('columns.menu')}</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row, i) => {
          const item = shownItem(row, queue?.byOpportunity.get(row.opportunityId ?? ''));
          return (
            <TableRow key={row.key}>
              {selection && (
                <TableCell className="w-8 ps-4 pe-0">
                  <Checkbox
                    aria-label={t('bulk.selectRow', { title: row.title })}
                    checked={selection.selected.has(row.key)}
                    onCheckedChange={(checked) => selection.onToggle([row.key], checked === true)}
                  />
                </TableCell>
              )}
              <TableCell
                className={cn('tabular-nums text-muted-foreground', selection ? 'ps-2' : 'ps-6')}
              >
                {i + 1}
              </TableCell>
              <TableCell>
                <ScoreBadge row={row} />
              </TableCell>
              {/* Narrower below xl, to leave room for the Priority Score at 1024 px. */}
              <TableCell className="max-w-[200px] xl:max-w-[250px]">
                <p className="flex min-w-0 items-center gap-1.5 font-medium">
                  <span className="truncate" title={row.title}>
                    {row.title}
                  </span>
                  <PageDot dot={planRowDot(row, week, viewer)} className="shrink-0" />
                  {row.priority && (
                    <Badge variant="outline" className="shrink-0 gap-1 font-normal">
                      <Star aria-hidden className="h-3 w-3" />
                      {t('priority')}
                    </Badge>
                  )}
                  {/* From an opportunity written on demand in the brand's first week. */}
                  {row.preview && <PreviewBadge className="shrink-0" />}
                </p>
                <p
                  className={cn(
                    'mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground',
                    item && 'flex-wrap',
                  )}
                >
                  {item && <QueueBadge item={item} />}
                  {isPageType(row.pageType) && (
                    <Badge variant="outline" className="shrink-0 font-normal">
                      {tTypes(row.pageType)}
                    </Badge>
                  )}
                  <span className="truncate" title={row.page ?? undefined}>
                    {row.page ? pagePath(row.page) : t('newPage')}
                  </span>
                </p>
              </TableCell>
              <TableCell>
                <Badge variant="outline" className={PLAN_ACTION_BADGE[row.action]}>
                  {t(`actions.${row.action}`)}
                </Badge>
              </TableCell>
              <TableCell className="min-w-[200px] max-w-[320px] whitespace-normal">
                <WhyText why={row.why} />
                <span className="ms-1.5 rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                  {t(`sources.${row.source}`)}
                </span>
              </TableCell>
              <TableCell className="hidden text-muted-foreground xl:table-cell">
                <PlanRowWho row={row} />
              </TableCell>
              <TableCell className="text-end">
                {item?.status === 'waiting' && queue?.onCancel ? (
                  <Button
                    size="sm"
                    variant="outline"
                    data-action="plan.queue.cancel"
                    onClick={() => queue.onCancel?.(item)}
                  >
                    {t('bulk.cancel')}
                  </Button>
                ) : (
                  <PlanRowStart row={row} onStart={onStart} />
                )}
              </TableCell>
              <TableCell className="ps-0 pe-3">
                <RowMenu
                  row={row}
                  canManage={canManage}
                  onAssign={onAssign}
                  onPriority={onPriority}
                  onHide={onHide}
                />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

/** Who is on a row: its task's assignee, else who writes its draft; a dash before a draft. */
export function PlanRowWho({ row }: { row: PlanRow }) {
  const t = useTranslations('contentEditor.plan');
  if (row.draft?.assignee) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <User aria-hidden className="h-3.5 w-3.5" />
        {row.draft.assignee.name}
      </span>
    );
  }
  if (!row.draft) return <>—</>;
  return (
    <span className="inline-flex items-center gap-1.5">
      {row.draft.author === 'agent' ? (
        <Bot aria-hidden className="h-3.5 w-3.5" />
      ) : (
        <User aria-hidden className="h-3.5 w-3.5" />
      )}
      {row.draft.author === 'agent'
        ? t('who.agent')
        : row.draft.isMine
          ? t('who.you')
          : t('who.team')}
    </span>
  );
}

/** A row's button: Open draft once one is being written, else the one that starts it. */
export function PlanRowStart({
  row,
  onStart,
  className,
}: {
  row: PlanRow;
  onStart: (row: PlanRow) => void;
  className?: string;
}) {
  const t = useTranslations('contentEditor.plan');
  return row.draft ? (
    <Link
      href={contentEditorPath(row.draft.id)}
      className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), className)}
    >
      {t('openDraft')}
    </Link>
  ) : (
    <Button
      size="sm"
      variant={row.action === 'protect' ? 'outline' : 'default'}
      className={className}
      onClick={() => onStart(row)}
    >
      {t(`start.${row.action}`)}
    </Button>
  );
}

export function RowMenu({
  row,
  canManage,
  onAssign,
  onPriority,
  onHide,
}: {
  row: PlanRow;
  canManage: boolean;
  onAssign: (row: PlanRow) => void;
  onPriority: (row: PlanRow, priority: boolean) => void;
  onHide: (row: PlanRow) => void;
}) {
  const t = useTranslations('contentEditor.plan.rowMenu');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="rounded p-1 text-muted-foreground hover:bg-muted"
        aria-label={t('label', { title: row.title })}
      >
        <MoreHorizontal className="h-4 w-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem onClick={() => onAssign(row)}>
          <UserPlus className="h-4 w-4" />
          {t('assign')}
        </DropdownMenuItem>
        {canManage && (
          <>
            <DropdownMenuItem onClick={() => onPriority(row, !row.priority)}>
              <Star className="h-4 w-4" />
              {row.priority ? t('unmarkPriority') : t('markPriority')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => onHide(row)}>
              <EyeOff className="h-4 w-4" />
              {t('hide')}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The row's Priority Score, coloured by its level in the Action Center's
 * colours but at the Plan's own cut-offs (planPriorityLevel), and on hover or
 * focus what it is made of.
 */
export function ScoreBadge({ row }: { row: PlanRow }) {
  const t = useTranslations('contentEditor.plan.score');
  const score = Math.round(row.score);
  return (
    <Tooltip>
      <TooltipTrigger
        delay={300}
        closeDelay={0}
        render={
          <button
            type="button"
            className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            aria-label={t('label', { score })}
          />
        }
      >
        <PriorityBadge
          score={score}
          level={planPriorityLevel(score)}
          levelClassName="hidden xl:inline"
        />
      </TooltipTrigger>
      <TooltipContent className="max-w-72 space-y-1">
        <p className="font-medium">{t('title')}</p>
        {row.scoreParts.map((part) => (
          <p key={part.kind}>
            <ScorePartText part={part} />
          </p>
        ))}
        <p className="opacity-80">{t('total', { score })}</p>
        {row.priority && <p className="opacity-80">{t('marked')}</p>}
        <p className="opacity-80">{t('planOnly')}</p>
      </TooltipContent>
    </Tooltip>
  );
}

/** One factor of the score, and the points it gives out of its weight. */
function ScorePartText({ part }: { part: PlanScorePart }) {
  const t = useTranslations('contentEditor.plan.score');
  const text = (() => {
    switch (part.kind) {
      case 'severity':
        return part.reason === 'drop'
          ? t('severity.drop', { pct: part.pct, lost: part.lost })
          : t(`severity.${part.reason}`);
      case 'opportunity':
        return part.score === null ? t('opportunityNone') : t('opportunity', { score: part.score });
      case 'pageValue':
        return part.reason !== 'visits'
          ? t(`pageValue.${part.reason}`)
          : part.conversions === null
            ? t('pageValue.visits', { visits: part.visits })
            : t('pageValue.visitsConversions', {
                visits: part.visits,
                conversions: part.conversions,
              });
      case 'citations':
        return t('citations', { citations: part.citations });
    }
  })();
  return t('points', { text, points: formatNumber(part.points), max: part.max });
}

export function WhyText({ why }: { why: PlanWhy }) {
  const t = useTranslations('contentEditor.plan.why');
  const format = useFormatter();
  switch (why.kind) {
    case 'competitors':
      return (
        <span>
          {why.visibility === null
            ? t('competitors', { names: format.list(why.names) })
            : t('competitorsVisibility', {
                names: format.list(why.names),
                visibility: formatNumber(why.visibility),
              })}
        </span>
      );
    case 'opportunity':
      return <span>{t('opportunity', { count: why.prompts })}</span>;
    case 'citationsDown':
      return (
        <span>
          <span className="font-medium text-red-600 dark:text-red-400">
            {t('citationsDown', { pct: why.pct })}
          </span>
          {why.platforms.length > 0 &&
            ` ${t('on', { platforms: format.list(platformNames(why.platforms)) })}`}
        </span>
      );
    case 'top':
      return (
        <span>
          {t('top', {
            citations: why.citations,
            citationsText: formatNumber(why.citations),
            visits: why.aiVisits,
            visitsText: formatNumber(why.aiVisits),
          })}
        </span>
      );
  }
}
