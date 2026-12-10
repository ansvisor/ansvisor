'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { Star } from 'lucide-react';
import { useDotViewer } from '@/components/layout/menu-dot';
import { PageDot } from '@/components/layout/page-dot';
import { Badge } from '@/components/ui/badge';
import { StatusBoard } from '@/components/board/status-board';
import { PreviewBadge } from '@/components/content/maturity-notice';
import { isPageType } from '@/lib/content/drafts';
import { pagePath } from '@/lib/content/overlap';
import type { PlanRow } from '@/lib/content/plan';
import {
  PLAN_BOARD_CARDS,
  PLAN_BOARD_COLUMNS,
  planBoardColumns,
  type PlanBoardColumn,
} from '@/lib/content/plan-board';
import type { DotViewer } from '@/lib/menu-dots';
import { weekEnd } from '@/lib/page-dots';
import { cn } from '@/lib/utils';
import {
  PLAN_ACTION_BADGE,
  PlanRowStart,
  PlanRowWho,
  RowMenu,
  ScoreBadge,
  WhyText,
  planRowDot,
} from './_plan-table';

/**
 * Each column's dot, as the draft's status badge (Draft grey, In review
 * amber, Ready green); a ring for the rows with no draft yet.
 */
const COLUMN_DOT: Record<PlanBoardColumn, string> = {
  not_started: 'bg-transparent ring-1 ring-inset ring-muted-foreground/60',
  draft: 'bg-muted-foreground/60',
  in_review: 'bg-amber-500',
  ready: 'bg-green-500',
};

/** What a card does: the table's row handlers, guarded the same way. */
export interface PlanRowHandlers {
  onStart: (row: PlanRow) => void;
  onAssign: (row: PlanRow) => void;
  onPriority: (row: PlanRow, priority: boolean) => void;
  onHide: (row: PlanRow) => void;
}

/**
 * Content › Plan's Board: the rows the cards and the mix keep, one column per
 * step of their draft (not started, in progress, in review, ready), each in
 * the Plan's order and numbered as in the list. A card starts its row or
 * opens its draft, as the list's button does, and has the row's menu; it
 * moves as its draft does, in the Editor.
 */
export function PlanBoard({
  rows,
  canManage,
  ...handlers
}: {
  /** The rows the list shows, in its order. */
  rows: PlanRow[];
  canManage: boolean;
} & PlanRowHandlers) {
  const t = useTranslations('contentEditor.plan.board');
  const tTabs = useTranslations('contentEditor.library.tabs');
  const viewer = useDotViewer();
  const week = weekEnd(new Date());
  const columns = useMemo(() => planBoardColumns(rows), [rows]);
  // Each card's number in the list.
  const rank = useMemo(() => new Map(rows.map((row, i) => [row.key, i + 1])), [rows]);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-muted-foreground">{t('note')}</p>
      <StatusBoard
        slot="plan-board"
        label={t('label')}
        idPrefix="plan-board"
        pageSize={PLAN_BOARD_CARDS}
        columns={PLAN_BOARD_COLUMNS.map((column) => ({
          key: column,
          title: column === 'not_started' ? t('notStarted') : tTabs(column),
          hint: t(`columns.${column}`),
          dot: COLUMN_DOT[column],
          items: columns[column],
        }))}
        cardKey={(row) => row.key}
        renderCard={(row) => (
          <PlanCard
            row={row}
            rank={rank.get(row.key) ?? 0}
            week={week}
            viewer={viewer}
            canManage={canManage}
            {...handlers}
          />
        )}
        emptyText={t('empty')}
        moreText={(count) => t('more', { count })}
        moreAction="plan.board.more"
      />
    </div>
  );
}

function PlanCard({
  row,
  rank,
  week,
  viewer,
  canManage,
  onStart,
  onAssign,
  onPriority,
  onHide,
}: {
  row: PlanRow;
  rank: number;
  week: string;
  viewer: DotViewer;
  canManage: boolean;
} & PlanRowHandlers) {
  const t = useTranslations('contentEditor.plan');
  const tTypes = useTranslations('contentEditor.pageTypes');

  return (
    <div
      data-slot="plan-card"
      data-row-key={row.key}
      className="rounded-lg border bg-card p-3 shadow-xs transition-colors hover:border-foreground/20"
    >
      <div className="flex items-center gap-1.5">
        <span className="text-xs tabular-nums text-muted-foreground">#{rank}</span>
        <ScoreBadge row={row} />
        {row.priority && (
          <Badge variant="outline" className="shrink-0 gap-1 font-normal">
            <Star aria-hidden className="h-3 w-3" />
            {t('priority')}
          </Badge>
        )}
        {/* From an opportunity written on demand in the brand's first week. */}
        {row.preview && <PreviewBadge className="shrink-0" />}
        <div className="ms-auto">
          <RowMenu
            row={row}
            canManage={canManage}
            onAssign={onAssign}
            onPriority={onPriority}
            onHide={onHide}
          />
        </div>
      </div>

      <p className="mt-2 flex items-start gap-1.5 text-sm font-medium leading-snug">
        <span className="line-clamp-3 wrap-break-word" title={row.title}>
          {row.title}
        </span>
        <PageDot dot={planRowDot(row, week, viewer)} className="mt-1.5 shrink-0" />
      </p>
      <p className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
        {isPageType(row.pageType) && (
          <Badge variant="outline" className="shrink-0 font-normal">
            {tTypes(row.pageType)}
          </Badge>
        )}
        <span className="truncate" title={row.page ?? undefined}>
          {row.page ? pagePath(row.page) : t('newPage')}
        </span>
      </p>

      <div className="mt-2 flex flex-col items-start gap-1 text-xs">
        <Badge variant="outline" className={PLAN_ACTION_BADGE[row.action]}>
          {t(`actions.${row.action}`)}
        </Badge>
        <p data-slot="plan-card-why" className="line-clamp-3 text-muted-foreground">
          <WhyText why={row.why} />
        </p>
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className={cn('min-w-0 truncate', !row.draft && 'invisible')}>
          {row.draft && <PlanRowWho row={row} />}
        </span>
        <PlanRowStart row={row} onStart={onStart} className="h-7 shrink-0 text-xs" />
      </div>
    </div>
  );
}
