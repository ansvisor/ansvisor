'use client';

import { useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ArrowRight, Check, Hourglass, Loader2 } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { track } from '@/lib/analytics';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { StatusBoard } from '@/components/board/status-board';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { WentLiveDialog, useMarkLive } from '@/components/action-center/went-live-dialog';
import { PRIORITY_BADGE } from '@/components/action-center/priority-tone';
import { useActionAiText } from '@/hooks/use-action-ai-text';
import { useAuthStore } from '@/stores/use-auth-store';
import { updateActionStatus, type ActionItem } from '@/lib/actions/action-center';
import type { FocusCard } from '@/lib/actions/today-focus';
import type { ActionStatus } from '@/lib/action-center/registry';
import { actionTexts } from '@/lib/action-center/display';
import { priorityReasonText } from '@/lib/action-center/priority';
import { actionHref } from '@/lib/action-center/queue';
import { nextBoardStatus } from '@/lib/action-center/board';
import {
  COLUMN_STATUS,
  TODAY_BOARD_COLUMNS,
  cardReach,
  doneYesterday,
  inTodayChip,
  shownTime,
  todayBoardColumns,
  todayChips,
  todayPrimary,
  totalMinutes,
  effortMinutes,
  type TodayBoardCard,
  type TodayBoardColumn,
  type TodayChip,
} from '@/lib/action-center/today-board';
import { intlLocaleOf } from '@/lib/format';
import { cn } from '@/lib/utils';
import { TodayFocusStrip } from './focus-strip';
import { useTodayPart, useTodayRead, type TodayVisit } from './use-today';
import { getActions, getTodayFocus } from '@/lib/action-center-reads';

/** Each column's dot: the colour its status has on the Actions board. */
const COLUMN_DOT: Record<TodayBoardColumn, string> = {
  todo: 'bg-blue-500',
  in_progress: 'bg-teal-500',
  done: 'bg-green-500',
};

/**
 * Action Center › Today as a Board (Plan v3, item 8; `?view=board`): the
 * dark "Today's focus" strip, chips that show only some of the cards, and
 * three columns. To do and In progress hold the person's focus, as Today's
 * focus reads it; Done holds what was completed on the brand today, from
 * the Actions list. A card opens its action with its one main button; it
 * moves to the next column with its small button or by dragging, which
 * changes the action's status as the Actions board does (completing asks
 * when the change went live). A done card says its result is measured on
 * the runs that follow. Under the board, how many were done yesterday.
 */
export function TodayBoardView({
  brandId,
  read,
  visit,
  zone,
}: {
  brandId: string;
  /** The focus's read, started with Today's others; null until the day is known. */
  read: Promise<FocusCard[] | null> | null;
  visit: TodayVisit;
  /** The person's clock, for what "today" and "yesterday" are. */
  zone: string;
}) {
  const t = useTranslations('actionCenter.today.board');
  const tActions = useTranslations('actionCenter.actionsPage');
  const tPriority = useTranslations('actionCenter.actionsPage.priority');
  const tReadOnly = useTranslations('readOnly.actions');
  const tCategories = useTranslations('actionCenter.actionCategories');
  const tTexts = useTranslations('actionCenter.actionTexts');
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const { guard } = useUpgradeGate();
  const markLive = useMarkLive(brandId);

  const [version, setVersion] = useState(0);
  const focus = useTodayPart(read, () => getTodayFocus(brandId, visit.seenAt ?? null), version);
  const actions = useTodayRead(brandId, () => getActions(brandId), version);
  const listed = actions.status === 'ready' ? actions.data : null;

  const { settle } = visit;
  const settled = focus.status === 'loading' ? null : focus.status;
  const focusCount = focus.status === 'ready' ? focus.data.length : null;
  useEffect(() => {
    if (settled) settle('focus', focusCount);
  }, [settled, focusCount, settle]);

  const focusCards = useMemo<TodayBoardCard[]>(
    () =>
      focus.status === 'ready'
        ? focus.data.map((card) => ({ action: card.action, who: card.who, effort: card.effort }))
        : [],
    [focus],
  );
  const now = new Date();
  const columns = todayBoardColumns(focusCards, listed, now, zone);
  const allCards = TODAY_BOARD_COLUMNS.flatMap((column) => columns[column]);
  const shownAction = useActionAiText(allCards.map((card) => card.action));
  const chips = todayChips(allCards, userId);
  const [chip, setChip] = useState<TodayChip>('all');
  const shown: TodayChip = chips.includes(chip) ? chip : 'all';

  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());
  const [goingLive, setGoingLive] = useState<ActionItem | null>(null);
  const [liveBusy, setLiveBusy] = useState(false);

  if (focus.status === 'failed') return null;

  const setBusy = (id: string, on: boolean) =>
    setBusyIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const change = async (action: ActionItem, status: ActionStatus, toastDone: boolean) => {
    setBusy(action.id, true);
    try {
      await updateActionStatus(brandId, action.id, status);
      track('today_board_moved', { to: status, action_kind: action.kind });
      if (toastDone)
        toast.success(tActions('rowMenu.statusChanged', { status: tActions(`status.${status}`) }));
    } catch {
      toast.error(tActions('updateFailed'));
    } finally {
      setBusy(action.id, false);
      setVersion((v) => v + 1);
    }
  };
  // As the Actions board: completing asks when the change went live (Proof Engine PR 2).
  const move = (action: ActionItem, status: ActionStatus) => {
    if (status === action.status) return;
    if (status === 'completed') {
      setGoingLive(action);
      return;
    }
    void change(action, status, true);
  };
  const onDrop = guard(
    (key: string, column: string) => {
      const card = allCards.find((c) => c.action.id === key);
      if (!card) return;
      // A done card stays done here: reopening it is the Actions list's.
      if (card.action.status === 'completed') {
        toast.info(t('doneStays'));
        return;
      }
      move(card.action, COLUMN_STATUS[column as TodayBoardColumn]);
    },
    { action: tReadOnly('changeActionStatus') },
  );

  const first = [...columns.todo, ...columns.in_progress];
  const firstReason = first[0]?.action.priorityReason
    ? priorityReasonText(first[0].action.priorityReason, tPriority)
    : null;
  const yesterday = listed ? doneYesterday(listed, now, zone) : 0;
  const waitingReview = columns.in_progress.filter(
    (card) => todayPrimary(card) === 'review',
  ).length;
  const hint = (column: TodayBoardColumn) => {
    if (column === 'done') return t('hint.done');
    if (column === 'in_progress' && waitingReview > 0)
      return t('hint.review', { count: waitingReview });
    const minutes = totalMinutes(columns[column]);
    const time = minutes === null ? null : shownTime(minutes);
    return time ? t(`hint.time.${time.unit}`, { count: time.count }) : t(`hint.${column}`);
  };

  return (
    <div data-today-view="board" className="space-y-4">
      <TodayFocusStrip
        open={focus.status === 'ready' ? first : null}
        done={columns.done.length}
        reason={firstReason}
        view="board"
      />
      {chips.length > 1 && (
        <div role="group" aria-label={t('chipsLabel')} className="flex flex-wrap gap-1.5">
          {chips.map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={shown === key}
              data-today-chip={key}
              onClick={() => setChip(key)}
              className={cn(
                'h-7 rounded-full border px-3 text-xs font-medium transition-colors',
                shown === key ? SEGMENT_ON : SEGMENT_OFF,
              )}
            >
              {key.startsWith('category:')
                ? tCategories(key.slice('category:'.length))
                : t(`chips.${key as 'all' | 'agent' | 'high' | 'mine'}`)}
            </button>
          ))}
        </div>
      )}
      <StatusBoard
        slot="today-board"
        label={t('label')}
        idPrefix="today-board"
        pageSize={20}
        columns={TODAY_BOARD_COLUMNS.map((column) => ({
          key: column,
          title: t(`columns.${column}`),
          hint: hint(column),
          dot: COLUMN_DOT[column],
          items: columns[column].filter((card) => inTodayChip(card, shown, userId)),
          placeholder:
            focus.status === 'loading' || (column === 'done' && actions.status === 'loading') ? (
              <div aria-hidden="true" className="h-24 animate-pulse rounded-lg bg-muted" />
            ) : undefined,
        }))}
        cardKey={(card) => card.action.id}
        renderCard={(card) => (
          <TodayCard
            card={card}
            title={actionTexts(shownAction(card.action), tTexts).title}
            busy={busyIds.has(card.action.id)}
            onMove={guard((status: ActionStatus) => move(card.action, status), {
              action: tReadOnly('changeActionStatus'),
            })}
          />
        )}
        emptyText={t('empty')}
        moreText={(count) => tActions('board.more', { count })}
        moreAction="today.board.more"
        onDropCard={onDrop}
      />
      {yesterday > 0 && (
        <p data-today-yesterday className="text-sm text-muted-foreground">
          {t('yesterday', { count: yesterday })}
        </p>
      )}
      <WentLiveDialog
        open={goingLive !== null}
        onOpenChange={(open) => !open && setGoingLive(null)}
        busy={liveBusy}
        defaults={{ changeType: 'content', url: '', targetPrompts: null }}
        onSkip={() => {
          const action = goingLive;
          setGoingLive(null);
          if (action) void change(action, 'completed', true);
        }}
        onStart={async (input) => {
          const action = goingLive;
          if (!action) return;
          setLiveBusy(true);
          const measured = await markLive(action.id, input);
          setLiveBusy(false);
          if (!measured) return;
          setGoingLive(null);
          void change(action, 'completed', false);
        }}
      />
    </div>
  );
}

/** The small button that moves a card on, by the column it is in. */
const MOVE_ICON = { new: ArrowRight, in_progress: Check, on_hold: ArrowRight } as const;

/**
 * One task on Today's Board (the mockup's card): its impact, "Agent can do"
 * and category; about how long its first step takes; its title and why it
 * matters; the platform and prompts its payload names; one main button that
 * opens it (Let the agent do it, Review and approve, Continue or Start) and
 * a small one that moves it on. A done card says when it was done and that
 * its result is measured on the runs that follow.
 */
function TodayCard({
  card,
  title,
  busy,
  onMove,
}: {
  card: TodayBoardCard;
  title: string;
  busy: boolean;
  onMove: (status: ActionStatus) => void;
}) {
  const t = useTranslations('actionCenter.today.board');
  const tActions = useTranslations('actionCenter.actionsPage');
  const tPriority = useTranslations('actionCenter.actionsPage.priority');
  const tTexts = useTranslations('actionCenter.actionTexts');
  const tCategories = useTranslations('actionCenter.actionCategories');
  const locale = intlLocaleOf(useLocale());
  const { action } = card;
  const done = action.status === 'completed';
  const primary = todayPrimary(card);
  const next = nextBoardStatus(action.status);
  const MoveIcon = next ? MOVE_ICON[action.status as keyof typeof MOVE_ICON] : null;
  const moveLabel = next ? tActions(`board.move.${action.status as 'new'}`) : null;
  const why = action.priorityReason
    ? priorityReasonText(action.priorityReason, tPriority)
    : actionTexts(action, tTexts).description;
  const minutes = effortMinutes(card.effort);
  const time = minutes === null ? null : shownTime(minutes);
  const reach = cardReach(action);
  const reachText = [
    reach.platform
      ? reach.morePlatforms > 0
        ? t('morePlatforms', { platform: reach.platform, count: reach.morePlatforms })
        : reach.platform
      : null,
    reach.prompts > 0 ? t('prompts', { count: reach.prompts }) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const doneAt = done
    ? new Date(action.updatedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
    : null;

  return (
    <div
      data-slot="today-board-card"
      data-action-id={action.id}
      className="rounded-lg border bg-card p-3 shadow-xs transition-colors hover:border-foreground/20"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {action.priorityLevel && !done && (
            <Badge
              variant="outline"
              className={cn('text-[10px]', PRIORITY_BADGE[action.priorityLevel])}
            >
              {t('impact', { level: tPriority(`levels.${action.priorityLevel}`) })}
            </Badge>
          )}
          {card.who === 'agent' && !done && (
            <Badge
              variant="outline"
              data-slot="today-board-agent"
              className="border-blue-500/30 bg-blue-500/10 text-[10px] text-blue-700 dark:text-blue-300"
            >
              {t('agentCan')}
            </Badge>
          )}
          <Badge variant="outline" className="text-[10px]">
            {tCategories(action.category)}
          </Badge>
        </div>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {done ? doneAt : time ? t(`cardTime.${time.unit}`, { count: time.count }) : null}
        </span>
      </div>

      <p
        className={cn(
          'mt-2 line-clamp-3 text-sm font-medium leading-snug',
          done && 'text-muted-foreground',
        )}
      >
        {title}
      </p>
      {why && !done && (
        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{why}</p>
      )}

      {action.taskTotal > 0 && action.status === 'in_progress' && (
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={action.taskTotal}
          aria-valuenow={action.taskCompleted}
          aria-label={tActions('board.stepsValue', {
            completed: action.taskCompleted,
            total: action.taskTotal,
          })}
          className="mt-2 h-1 w-full overflow-hidden rounded-full bg-muted"
        >
          <div
            className="h-full rounded-full bg-blue-500/80"
            style={{ width: `${Math.round((action.taskCompleted / action.taskTotal) * 100)}%` }}
          />
        </div>
      )}

      <div className="mt-2.5 flex items-center gap-2">
        <span
          className="min-w-0 flex-1 truncate text-xs text-muted-foreground"
          title={done ? t('measured') : reachText || undefined}
        >
          {done ? t('measured') : reachText}
        </span>
        {done ? (
          <Hourglass aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        ) : (
          <>
            {next && MoveIcon && moveLabel && (
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-7 w-7 shrink-0"
                aria-label={moveLabel}
                title={moveLabel}
                data-action={`today.board.move.${action.status}`}
                disabled={busy}
                onClick={() => onMove(next)}
              >
                {busy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <MoveIcon className="h-3.5 w-3.5" />
                )}
              </Button>
            )}
            {primary && (
              <Link
                href={actionHref(action.id)}
                data-action={`today.board.${primary}`}
                onClick={() => track('today_board_opened', { primary, action_kind: action.kind })}
                className={cn(
                  buttonVariants({ size: 'sm' }),
                  'h-7 max-w-[11rem] shrink-0 rounded-full px-3 text-xs',
                )}
              >
                <span className="truncate">{t(`primary.${primary}`)}</span>
              </Link>
            )}
          </>
        )}
      </div>
    </div>
  );
}
