'use client';

import { useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ArrowRight, Check, CirclePlay, Hourglass, Loader2 } from 'lucide-react';
import type { ActionDismissReason } from '@/lib/action-center/registry';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { StatusBoard } from '@/components/board/status-board';
import { PageDot } from '@/components/layout/page-dot';
import { useDotViewer } from '@/components/layout/menu-dot';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useActionAiText } from '@/hooks/use-action-ai-text';
import type { ActionItem } from '@/lib/actions/action-center';
import type { ActionStatus } from '@/lib/action-center/registry';
import { actionCode } from '@/lib/action-center/action-ref';
import { actionTexts, assigneeLabel } from '@/lib/action-center/display';
import {
  BOARD_COLUMNS,
  BOARD_COLUMN_CARDS,
  BOARD_COMPLETED_DAYS,
  boardColumns,
  isInReview,
  isSuggested,
  nextBoardStatus,
  type BoardColumn,
} from '@/lib/action-center/board';
import { actionDots, localDay, pickDot } from '@/lib/page-dots';
import { intlLocaleOf } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ActionMenu, AssigneeAvatar, NewMark, PRIORITY_BADGE } from './action-table';
import { SourceBadge } from './source-badge';
import { AreaCards } from './area-cards';
import type { SuggestedAreaCards } from '@/lib/action-center/suggested-areas';
import { DismissReasonDialog } from './dismiss-reason-dialog';

/** Each column's dot, the colour its status badge has in the list. */
const COLUMN_DOT: Record<BoardColumn, string> = {
  suggested: 'bg-amber-400',
  new: 'bg-blue-500',
  in_progress: 'bg-teal-500',
  on_hold: 'bg-amber-500',
  completed: 'bg-green-500',
};

/** The button on a card, by where it takes the action. */
const MOVE_ICON = { new: ArrowRight, in_progress: Check, on_hold: CirclePlay } as const;

/**
 * The Actions tab's Board (development plan, item 02): one column per status,
 * New, In Progress, On Hold and Completed (the last 30 days), each ordered by
 * the Priority Score. A card opens the action's drawer; its button moves it
 * on: New starts, In Progress is done, On Hold resumes. The list's filters
 * apply here too; Dismissed actions stay on the list and History.
 */
export function ActionBoard({
  actions,
  newIds,
  onSelect,
  onMove,
  onAccept,
  busyIds,
  canMove = true,
  areaCards,
  onDelete,
  onKeep,
  onStartNow,
  canDelete = false,
}: {
  /** The actions the list's filters keep, whatever their status. */
  actions: ActionItem[];
  newIds?: Set<string>;
  onSelect: (action: ActionItem) => void;
  onMove: (action: ActionItem, status: ActionStatus, reason?: ActionDismissReason | null) => void;
  /** Accept a suggested action: it moves to To do (acceptAction). */
  onAccept?: (action: ActionItem) => void;
  busyIds?: Set<string>;
  canMove?: boolean;
  /** Suggested's live Audit, Content and Prompts cards; undefined while read. */
  areaCards?: SuggestedAreaCards | null;
  /** With it, each card has the list's ... menu: a status, keep, start, delete. */
  onDelete?: (action: ActionItem) => void;
  onKeep?: (action: ActionItem) => void;
  onStartNow?: (action: ActionItem) => void;
  canDelete?: boolean;
}) {
  const t = useTranslations('actionCenter.actionsPage');
  const tTexts = useTranslations('actionCenter.actionTexts');
  // Read once for the whole board, as the list does: titles in the person's language.
  const shownAction = useActionAiText(actions);
  const columns = useMemo(() => boardColumns(actions), [actions]);

  return (
    <StatusBoard
      slot="action-board"
      label={t('board.label')}
      idPrefix="board"
      pageSize={BOARD_COLUMN_CARDS}
      columns={BOARD_COLUMNS.map((column) => ({
        key: column,
        title:
          column === 'suggested'
            ? t('board.suggested')
            : column === 'new'
              ? t('board.toDo')
              : t(`status.${column}`),
        hint:
          column === 'completed'
            ? t('board.columns.completed', { days: BOARD_COMPLETED_DAYS })
            : t(`board.columns.${column}`),
        dot: COLUMN_DOT[column],
        items: columns[column],
        lead: column === 'suggested' && areaCards ? <AreaCards cards={areaCards} /> : undefined,
      }))}
      cardKey={(action) => action.id}
      renderCard={(action) => (
        <BoardCard
          action={action}
          title={actionTexts(shownAction(action), tTexts).title}
          isNew={newIds?.has(action.id) ?? false}
          busy={busyIds?.has(action.id) ?? false}
          canMove={canMove}
          onSelect={onSelect}
          onMove={onMove}
          onAccept={onAccept}
          menu={
            onDelete ? (
              <ActionMenu
                action={action}
                title={actionTexts(shownAction(action), tTexts).title}
                canDelete={canDelete}
                disabled={busyIds?.has(action.id) ?? false}
                onStatusChange={onMove}
                onKeep={onKeep}
                onDelete={onDelete}
                onStartNow={onStartNow}
              />
            ) : null
          }
        />
      )}
      emptyText={t('board.empty')}
      moreText={(count) => t('board.more', { count })}
      moreAction="actions.board.more"
    />
  );
}

function BoardCard({
  action,
  title,
  isNew,
  busy,
  canMove,
  onSelect,
  onMove,
  onAccept,
  menu,
}: {
  action: ActionItem;
  title: string;
  isNew: boolean;
  busy: boolean;
  canMove: boolean;
  onSelect: (action: ActionItem) => void;
  onMove: (action: ActionItem, status: ActionStatus, reason?: ActionDismissReason | null) => void;
  onAccept?: (action: ActionItem) => void;
  /** The list's ... menu, at the card's top right. */
  menu?: React.ReactNode;
}) {
  const t = useTranslations('actionCenter.actionsPage');
  const tCategories = useTranslations('actionCenter.actionCategories');
  const tActions = useTranslations('readOnly.actions');
  const locale = intlLocaleOf(useLocale());
  const viewer = useDotViewer();
  const { guard } = useUpgradeGate();
  const [dismissing, setDismissing] = useState(false);
  const suggested = isSuggested(action);
  const next = suggested ? null : nextBoardStatus(action.status);
  const MoveIcon = next ? MOVE_ICON[action.status as keyof typeof MOVE_ICON] : null;
  const moveLabel = next ? t(`board.move.${action.status}`) : null;
  const who = action.assignee ? assigneeLabel(action.assignee) : t('everyone');
  const date =
    action.status === 'completed'
      ? new Date(action.updatedAt).toLocaleDateString(locale, { month: 'short', day: 'numeric' })
      : action.dueDate
        ? new Date(`${action.dueDate}T00:00:00Z`).toLocaleDateString(locale, {
            month: 'short',
            day: 'numeric',
            timeZone: 'UTC',
          })
        : null;

  return (
    <div
      data-slot="board-card"
      data-action-id={action.id}
      className="rounded-lg border bg-card p-3 shadow-xs transition-colors hover:border-foreground/20"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        {action.priorityScore !== null && action.priorityLevel !== null ? (
          <Badge
            variant="outline"
            className={cn('font-semibold tabular-nums', PRIORITY_BADGE[action.priorityLevel])}
            title={t(`priority.levels.${action.priorityLevel}`)}
          >
            {action.priorityScore}
          </Badge>
        ) : null}
        <SourceBadge action={action} />
        <Badge variant="outline" className="text-[10px]">
          {tCategories(action.category)}
        </Badge>
        {isInReview(action) && (
          <Badge
            variant="outline"
            data-slot="board-in-review"
            className="gap-1 border-indigo-500/30 bg-indigo-500/10 text-[10px] text-indigo-700 dark:text-indigo-300"
            title={t('board.inReviewHint')}
          >
            <Hourglass aria-hidden="true" className="h-3 w-3" />
            {t('board.inReview')}
          </Badge>
        )}
        {isNew && <NewMark />}
        <PageDot dot={pickDot(actionDots(action, action.dotFacts, localDay(new Date())), viewer)} />
        {menu && (
          <div className="-my-1 -me-1 ms-auto" data-slot="board-card-menu">
            {menu}
          </div>
        )}
      </div>

      <button
        type="button"
        data-action="actions.board.open"
        onClick={() => onSelect(action)}
        className="mt-2 block w-full text-start text-sm font-medium leading-snug hover:underline focus-visible:underline focus-visible:outline-none"
      >
        <span className="sr-only">{actionCode(action)} · </span>
        <span className="line-clamp-3">{title}</span>
      </button>

      {action.taskTotal > 0 && action.status !== 'completed' && (
        <div className="mt-2" data-slot="board-steps">
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>{t('board.steps')}</span>
            <span className="tabular-nums">
              {t('board.stepsValue', { completed: action.taskCompleted, total: action.taskTotal })}
            </span>
          </div>
          <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-amber-500/80"
              style={{
                width: `${Math.round((action.taskCompleted / action.taskTotal) * 100)}%`,
              }}
            />
          </div>
        </div>
      )}

      <div className="mt-2.5 flex items-center gap-2">
        <AssigneeAvatar assignee={action.assignee} />
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {action.assignee ? who : null}
          {action.assignee && date ? ' · ' : null}
          {date
            ? action.status === 'completed'
              ? t('board.completedOn', { date })
              : t('board.due', { date })
            : null}
        </span>
        {next && MoveIcon && moveLabel && canMove && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-7 w-7 shrink-0"
            aria-label={moveLabel}
            title={moveLabel}
            data-action={`actions.board.move.${action.status}`}
            disabled={busy}
            onClick={guard(() => onMove(action, next), {
              action: tActions('changeActionStatus'),
            })}
          >
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <MoveIcon className="h-3.5 w-3.5" />
            )}
          </Button>
        )}
      </div>

      {suggested && canMove && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5" data-slot="board-suggested">
          {onAccept && (
            <Button
              type="button"
              size="sm"
              className="h-7 rounded-full px-3 text-xs"
              data-action="actions.board.accept"
              disabled={busy}
              title={t('board.acceptHint')}
              onClick={guard(() => onAccept(action), { action: tActions('changeActionStatus') })}
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {t('board.accept')}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 rounded-full px-3 text-xs"
            data-action="actions.board.assign"
            disabled={busy}
            onClick={() => onSelect(action)}
          >
            {t('board.assign')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 rounded-full px-2 text-xs text-muted-foreground"
            data-action="actions.board.dismiss"
            disabled={busy}
            onClick={guard(() => setDismissing(true), { action: tActions('changeActionStatus') })}
          >
            {t('board.dismiss')}
          </Button>
          <DismissReasonDialog
            open={dismissing}
            onOpenChange={setDismissing}
            onChoose={(reason) => onMove(action, 'dismissed', reason)}
          />
        </div>
      )}
    </div>
  );
}
