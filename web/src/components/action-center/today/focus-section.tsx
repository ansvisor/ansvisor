'use client';

import { useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Check } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { track } from '@/lib/analytics';
import { actionTexts } from '@/lib/action-center/display';
import { priorityReasonText } from '@/lib/action-center/priority';
import { skipTodayFocus, type FocusCard } from '@/lib/actions/today-focus';
import {
  todayBoardColumns,
  todayColumnOf,
  todayPrimary,
  type TodayBoardCard,
} from '@/lib/action-center/today-board';
import { viewerTimeZone } from '@/lib/time-zone';
import { intlLocaleOf } from '@/lib/format';
import { actionHref, actionSources } from '@/lib/action-center/queue';
import { useChatAgentic } from '@/components/providers/chat-agentic-provider';
import { AgentWorkGear } from '@/components/action-center/agent-work-gear';
import { PRIORITY_BADGE } from '@/components/action-center/priority-tone';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';
import { ActionGroup, ActionRow, ROW_LINK, RowBadge, RowTag } from '../action-rows';
import { useTodayPart, useTodayRead, type TodayVisit } from './use-today';
import { useActionAiText } from '@/hooks/use-action-ai-text';
import { getActions, getTodayFocus } from '@/lib/action-center-reads';

/**
 * "Do these first": the person's 3 actions, held until they finish or skip
 * them (lib/action-center/focus.ts), each a compact row: its Priority Score,
 * why it matters and the steps done, with Start, Continue or Review, which
 * opens the action. "Let the agent do it" is offered where an agent can do
 * its first step, and "Skip for now" takes it out of this person's focus for
 * 7 days. What was completed today follows, ticked. Read with Today's other
 * parts from the person's last visit (for New), again after a skip, and
 * stays away when the read fails.
 */
export function FocusSection({
  brandId,
  read,
  visit,
  title,
  sub,
  onCards,
  onUpgrade,
  zone,
}: {
  brandId: string;
  /** The focus's read, started with Today's others; null until the day is known. */
  read: Promise<FocusCard[] | null> | null;
  visit: TodayVisit;
  /**
   * After the plan ended: read-only rows, each with "Needs a plan", which
   * opens the upgrade dialog; no Skip and no Agent work gear.
   */
  onUpgrade?: () => void;
  /** The open cards once everything here has read; null when the read failed. */
  onCards?: (cards: FocusCard[] | null) => void;
  title?: string;
  sub?: string;
  /** The person's clock, for what "today" is; the browser's when not given. */
  zone?: string;
}) {
  const t = useTranslations('actionCenter.today.focus');
  const tGroups = useTranslations('actionCenter.views.groups');
  const chatOn = useChatAgentic();
  const [version, setVersion] = useState(0);
  const [skipped, setSkipped] = useState<string[]>([]);
  const seenAt = visit.seenAt;
  const load = useTodayPart(read, () => getTodayFocus(brandId, seenAt ?? null), version);

  const { settle } = visit;
  const settled = load.status === 'loading' ? null : load.status;
  const count = load.status === 'ready' ? load.data.length : null;
  useEffect(() => {
    if (settled) settle('focus', count);
  }, [settled, count, settle]);
  const asRead = load.status === 'ready' ? load.data : null;

  // Today's done rows and each action's latest copy (its approval waiting), from the Actions
  // list, read again after a skip. Not while read-only: nothing there moves.
  const listedRead = useTodayRead(onUpgrade ? null : brandId, () => getActions(brandId), version);
  const listed = listedRead.status === 'ready' ? listedRead.data : null;
  // Rows wait for both reads, so done rows never pop in under the open ones.
  const waitList = !onUpgrade && listedRead.status === 'loading';
  const clock = zone ?? viewerTimeZone();
  const board = useMemo(
    () =>
      todayBoardColumns(
        (asRead ?? []).map((card) => ({ action: card.action, who: card.who, effort: card.effort })),
        listed,
        new Date(),
        clock,
      ),
    [asRead, listed, clock],
  );
  const latest = (card: FocusCard): TodayBoardCard =>
    [...board.todo, ...board.in_progress].find((c) => c.action.id === card.id) ?? {
      action: card.action,
      who: card.who,
      effort: card.effort,
    };
  // One completed since the focus read is listed with today's done ones.
  const doneIds = useMemo(() => new Set(board.done.map((card) => card.action.id)), [board]);
  const open = useMemo(
    () =>
      asRead && !waitList
        ? asRead.filter((card) => !skipped.includes(card.id) && !doneIds.has(card.id))
        : null,
    [asRead, waitList, skipped, doneIds],
  );
  useEffect(() => {
    if (settled === 'failed') onCards?.(null);
    else if (open) onCards?.(open);
  }, [settled, open, onCards]);

  if (load.status === 'failed') return null;

  const skip = async (card: FocusCard) => {
    setSkipped((ids) => [...ids, card.id]);
    track('today_focus_skipped', { action_kind: card.action.kind });
    const { ok } = await skipTodayFocus(brandId, card.id);
    if (!ok) {
      setSkipped((ids) => ids.filter((id) => id !== card.id));
      toast.error(t('skipFailed'));
      return;
    }
    toast.success(t('skipped'));
    setVersion((v) => v + 1);
  };

  return (
    <ActionGroup
      part="focus"
      title={title ?? tGroups('first')}
      aside={
        <span className="inline-flex items-center gap-2">
          {sub ?? (open && open.length > 0 ? tGroups('firstAside') : null)}
          {chatOn && !onUpgrade && <AgentWorkGear />}
        </span>
      }
    >
      {open === null ? (
        <FocusSkeleton />
      ) : (
        <>
          {open.length === 0 && (
            <p className="rounded-lg border border-dashed px-3 py-3 text-sm text-muted-foreground">
              {t('empty')}
            </p>
          )}
          <ul className="space-y-1.5">
            {open.map((card, index) => (
              <FocusRow
                key={card.id}
                card={card}
                latest={latest(card)}
                position={index + 1}
                onSkip={() => void skip(card)}
                onUpgrade={onUpgrade}
              />
            ))}
            {!onUpgrade && board.done.map((done) => <DoneRow key={done.action.id} card={done} />)}
          </ul>
        </>
      )}
    </ActionGroup>
  );
}

/** The group reading: three rows at their height. */
export function FocusSkeleton() {
  return (
    <div aria-hidden="true" data-skeleton="focus" className="space-y-1.5">
      {[0, 1, 2].map((row) => (
        <Skeleton key={row} className="h-[62px] w-full rounded-lg" />
      ))}
    </div>
  );
}

function FocusRow({
  card,
  latest,
  position,
  onSkip,
  onUpgrade,
}: {
  card: FocusCard;
  /** Its action's latest copy, from the Actions list once read: its status and approvals. */
  latest: TodayBoardCard;
  position: number;
  onSkip: () => void;
  onUpgrade?: () => void;
}) {
  const t = useTranslations('actionCenter.today.focus');
  const tBoard = useTranslations('actionCenter.today.board');
  const tViews = useTranslations('actionCenter.views');
  const tSource = useTranslations('actionCenter.today.queue');
  const tTexts = useTranslations('actionCenter.actionTexts');
  const tPriority = useTranslations('actionCenter.actionsPage.priority');
  const { action } = card;
  const primary = todayPrimary(latest) ?? 'start';
  const verb =
    primary === 'review'
      ? tViews('verbs.review')
      : latest.action.taskCompleted > 0
        ? t('continue')
        : t('start');
  // Its written title and "why" in the reader's language (LOC-010).
  const shownAction = useActionAiText([action]);
  const texts = actionTexts(shownAction(action), tTexts);
  const why = action.priorityReason
    ? priorityReasonText(action.priorityReason, tPriority)
    : texts.description;
  const { taskCompleted: done, taskTotal: total } = latest.action;
  const meta =
    total > 0
      ? t('steps', { done, total })
      : card.effort
        ? t('effort', { effort: card.effort })
        : null;
  const opened = () =>
    track('today_focus_clicked', {
      position,
      action_kind: action.kind,
      is_new: card.isNew,
      who: card.who,
    });
  const level = action.priorityLevel;

  return (
    <ActionRow
      data-focus-id={card.id}
      data-row-status-of={todayColumnOf(latest.action.status) ?? 'todo'}
      badge={
        <RowBadge
          className={level ? PRIORITY_BADGE[level] : undefined}
          title={level ? t('impact', { level: tPriority(`levels.${level}`) }) : undefined}
        >
          {action.priorityScore ?? '–'}
        </RowBadge>
      }
      title={texts.title}
      tags={
        <>
          {actionSources(action).map((source) => (
            <RowTag key={source} data-source={source} title={tSource(`sourceHint.${source}`)}>
              {tSource(`sources.${source}`)}
            </RowTag>
          ))}
          {card.isNew && <RowTag className="font-semibold text-foreground">{t('new')}</RowTag>}
        </>
      }
      why={why}
      meta={meta}
      buttons={
        onUpgrade ? (
          <button
            type="button"
            onClick={onUpgrade}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            {t('needsPlan')}
          </button>
        ) : (
          <>
            <button type="button" onClick={onSkip} title={t('skipHint')} className={ROW_LINK}>
              {t('skip')}
            </button>
            {primary === 'agent' && (
              <Link
                href={actionHref(card.id)}
                data-action="today.focus.agent"
                onClick={opened}
                className={ROW_LINK}
              >
                {tBoard('primary.agent')}
              </Link>
            )}
            <Link
              href={actionHref(card.id)}
              data-action={`today.focus.${primary === 'agent' ? 'start' : primary}`}
              onClick={opened}
              className={cn(
                buttonVariants({ variant: position === 1 ? 'default' : 'outline', size: 'sm' }),
              )}
            >
              {verb}
            </Link>
          </>
        )
      }
    />
  );
}

/**
 * A task completed today, after the open ones: ticked, with when it was done
 * and that its result is measured on the runs that follow (All › Completed
 * has it once measured). No button: it is done.
 */
function DoneRow({ card }: { card: TodayBoardCard }) {
  const tTexts = useTranslations('actionCenter.actionTexts');
  const tBoard = useTranslations('actionCenter.today.board');
  const tStatus = useTranslations('actionCenter.today.rowStatus');
  const locale = intlLocaleOf(useLocale());
  const shownAction = useActionAiText([card.action]);
  const title = actionTexts(shownAction(card.action), tTexts).title;
  const at = new Date(card.action.updatedAt).toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit',
  });
  return (
    <ActionRow
      data-done-id={card.action.id}
      className="border-dashed"
      badge={
        <RowBadge className="border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500">
          <Check role="img" aria-label={tStatus('done')} className="size-3.5" strokeWidth={3} />
        </RowBadge>
      }
      title={<span className="text-muted-foreground">{title}</span>}
      why={
        <>
          {at} · {tBoard('measured')}
        </>
      }
    />
  );
}
