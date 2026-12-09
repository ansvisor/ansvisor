'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Link } from '@/i18n/navigation';
import { track } from '@/lib/analytics';
import { actionTexts, taskText } from '@/lib/action-center/display';
import { priorityReasonText } from '@/lib/action-center/priority';
import { shownPastResult } from '@/components/action-center/past-result-tag';
import { getTodayFocus, skipTodayFocus, type FocusCard } from '@/lib/actions/today-focus';
import { getTodayQueue, type TodayQueueRead } from '@/lib/actions/today-queue';
import {
  actionHref,
  actionSources,
  chipCounts,
  inChip,
  shownChips,
  type QueueChip,
  type QueueSource,
} from '@/lib/action-center/queue';
import { useChatAgentic } from '@/components/providers/chat-agentic-provider';
import { AgentWorkGear } from '@/components/action-center/agent-work-gear';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';
import { TodaySection } from './today-parts';
import { useTodayPart, type TodayVisit } from './use-today';
import { useActionAiText } from '@/hooks/use-action-ai-text';
import { LaterLink, QueueChips, SourceTags, UpNextList } from './queue-parts';

/**
 * Today's focus: the person's 3 actions, held until they
 * finish or skip them (lib/action-center/focus.ts). Each card says why it
 * matters, its impact, effort and steps done, and opens the action at its
 * first step. "Skip for now" takes it out of this person's focus for 7
 * days. Read with Today's other parts from the person's last visit (for
 * New), again after a skip, and stays away when the read fails.
 *
 * Under the focus, Today's queue (development plan, item 02): Up next, the
 * ranking's next actions, and Later, how many more are on the Board. Chips
 * show only the actions from one source, each card tagged with its own.
 * The queue is read after the focus, stays away when its read fails, and
 * isn't shown while the workspace is read-only.
 */
export function FocusSection({
  brandId,
  read,
  visit,
  title,
  sub,
  onCards,
  onUpgrade,
}: {
  brandId: string;
  /** The focus's read, started with Today's others; null until the day is known. */
  read: Promise<FocusCard[] | null> | null;
  visit: TodayVisit;
  /**
   * After the plan ended: read-only cards, each with "Needs a plan", which
   * opens the upgrade dialog; no Skip and no Agent work gear.
   */
  onUpgrade?: () => void;
  /** The cards as read, for Waiting for you's "A good day to finish one". */
  onCards?: (cards: FocusCard[]) => void;
  /** Monday's "This week's focus"; Today's own title otherwise. */
  title?: string;
  sub?: string;
}) {
  const t = useTranslations('actionCenter.today.focus');
  const tToday = useTranslations('actionCenter.today');
  const tQueue = useTranslations('actionCenter.today.queue');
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
  useEffect(() => {
    if (asRead) onCards?.(asRead);
  }, [asRead, onCards]);

  const focusIds = asRead && !onUpgrade ? asRead.map((card) => card.id).join(',') : null;
  const queue = useTodayQueue(brandId, focusIds);
  const [chip, setChip] = useState<QueueChip>('all');

  const cards =
    load.status === 'ready' ? load.data.filter((card) => !skipped.includes(card.id)) : [];
  const sourcesOf = (action: FocusCard['action']): QueueSource[] =>
    actionSources(action, queue !== null && action.id === queue.suggestedId);
  const focusQueue = cards.map((card) => ({ card, sources: sourcesOf(card.action) }));
  const upNext = (queue?.upNext ?? []).map((item) => ({ item, sources: sourcesOf(item.action) }));
  const counts = chipCounts([...focusQueue, ...upNext]);
  const chips = queue ? shownChips(counts) : [];
  // A chip whose actions are gone (finished, skipped) gives way to All.
  const shown: QueueChip = chips.includes(chip) ? chip : 'all';
  const focusShown = focusQueue.filter(({ sources }) => inChip(sources, shown));
  const upNextShown = upNext.filter(({ sources }) => inChip(sources, shown));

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
    <TodaySection
      part="focus"
      title={title ?? t('title')}
      sub={sub ?? t('body')}
      link={
        onUpgrade
          ? undefined
          : { href: '/dashboard/action-center/actions', label: tToday('allActions') }
      }
      aside={chatOn && !onUpgrade ? <AgentWorkGear /> : null}
    >
      {chips.length > 0 && (
        <QueueChips chips={chips} counts={counts} chip={shown} onChange={setChip} />
      )}
      {load.status === 'loading' ? (
        <FocusSkeleton />
      ) : cards.length === 0 ? (
        <p className="border-t pt-3 text-sm text-muted-foreground">{t('empty')}</p>
      ) : focusShown.length === 0 && upNextShown.length === 0 ? (
        <p className="border-t pt-3 text-sm text-muted-foreground">
          {tQueue('noneInChip', { source: tQueue(`sources.${shown}`) })}
        </p>
      ) : (
        <ul>
          {focusShown.map(({ card, sources }) => (
            <FocusRow
              key={card.id}
              card={card}
              sources={sources}
              position={cards.indexOf(card) + 1}
              onSkip={() => void skip(card)}
              onUpgrade={onUpgrade}
            />
          ))}
        </ul>
      )}
      {queue && (
        <>
          <UpNextList items={upNextShown} />
          {shown === 'all' && <LaterLink count={queue.more} />}
        </>
      )}
    </TodaySection>
  );
}

/** Today's focus reading: three rows shaped as its cards, with the button's place. */
export function FocusSkeleton() {
  return (
    <ul aria-hidden="true" data-skeleton="focus">
      {[0, 1, 2].map((row) => (
        <li key={row} className="flex items-center gap-3.5 border-t py-3.5">
          <div className="min-w-0 flex-1 space-y-1">
            <Skeleton className="h-6 w-2/5" />
            <Skeleton className="h-[23px] w-4/5" />
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-4 w-1/4" />
          </div>
          <Skeleton className="h-10 w-20 shrink-0" />
        </li>
      ))}
    </ul>
  );
}

function FocusRow({
  card,
  sources = [],
  position,
  onSkip,
  onUpgrade,
}: {
  card: FocusCard;
  /** Where it came from (Today's queue); none while the queue reads. */
  sources?: readonly QueueSource[];
  position: number;
  onSkip: () => void;
  onUpgrade?: () => void;
}) {
  const t = useTranslations('actionCenter.today.focus');
  const tTexts = useTranslations('actionCenter.actionTexts');
  const tTasks = useTranslations('actionCenter.actionTasks');
  const tPriority = useTranslations('actionCenter.actionsPage.priority');
  const { action } = card;
  // Its written title and "why" in the reader's language (LOC-010).
  const shownAction = useActionAiText([action]);
  const texts = actionTexts(shownAction(action), tTexts);
  const why = action.priorityReason
    ? priorityReasonText(action.priorityReason, tPriority)
    : texts.description;
  const step = card.firstStep ? taskText(card.firstStep, tTasks) : null;
  // How its kind did here before, once there are two results or more: a track, not a forecast.
  const past = shownPastResult(action.priorityReason);
  const meta = [
    action.priorityLevel
      ? t('impact', { level: tPriority(`levels.${action.priorityLevel}`) })
      : null,
    card.effort ? t('effort', { effort: card.effort }) : null,
    action.taskTotal > 0
      ? t('steps', { done: action.taskCompleted, total: action.taskTotal })
      : null,
    past ? t('past', { improved: past.improved, results: past.results }) : null,
  ].filter(Boolean);

  return (
    <li
      data-focus-id={card.id}
      className="flex flex-wrap items-center gap-x-3.5 gap-y-2 border-t py-3.5"
    >
      <div className="min-w-0 flex-[999_1_360px] space-y-1">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{texts.title}</span>
          <SourceTags sources={sources} />
          {card.isNew && (
            <span className="inline-flex h-5 items-center rounded-full border px-1.5 text-[11px] font-semibold">
              {t('new')}
            </span>
          )}
        </p>
        {why && <p className="text-sm leading-relaxed text-muted-foreground">{why}</p>}
        {meta.length > 0 && <p className="text-xs text-muted-foreground">{meta.join(' · ')}</p>}
        {step && <p className="text-xs text-muted-foreground">{t('firstStep', { step })}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {onUpgrade ? (
          <button
            type="button"
            onClick={onUpgrade}
            className="inline-flex h-9 items-center rounded-lg border px-3 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            {t('needsPlan')}
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={onSkip}
              title={t('skipHint')}
              className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              {t('skip')}
            </button>
            <Link
              href={actionHref(card.id)}
              className={cn(buttonVariants(), 'h-10 px-3.5')}
              onClick={() =>
                track('today_focus_clicked', {
                  position,
                  action_kind: action.kind,
                  is_new: card.isNew,
                  who: card.who,
                })
              }
            >
              {action.taskCompleted > 0 ? t('continue') : t('start')}
            </Link>
          </>
        )}
      </div>
    </li>
  );
}

/**
 * Today's queue after the focus, read once the focus is (its ids, joined;
 * null before, or while read-only) and again when they change, as after a
 * skip. Null while it reads or when the read fails: the focus then shows
 * on its own.
 */
function useTodayQueue(brandId: string, focusIds: string | null): TodayQueueRead | null {
  const [read, setRead] = useState<{ key: string; data: TodayQueueRead } | null>(null);
  const key = focusIds === null ? null : `${brandId}|${focusIds}`;
  useEffect(() => {
    if (key === null || focusIds === null) return;
    let live = true;
    getTodayQueue(brandId, focusIds ? focusIds.split(',') : [])
      .then((data) => {
        if (live) setRead({ key, data });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [brandId, focusIds, key]);
  return read && read.key === key ? read.data : null;
}
