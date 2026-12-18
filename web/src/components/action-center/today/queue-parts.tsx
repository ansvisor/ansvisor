'use client';

import { useTranslations } from 'next-intl';
import { ArrowRight } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { track } from '@/lib/analytics';
import { actionTexts } from '@/lib/action-center/display';
import { actionHref, type QueueChip, type QueueSource } from '@/lib/action-center/queue';
import type { UpNextItem } from '@/lib/actions/today-queue';
import { useActionAiText } from '@/hooks/use-action-ai-text';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { todayColumnOf } from '@/lib/action-center/today-board';
import { StatusBox } from './today-parts';

/**
 * Today's queue (development plan, item 02): the chips that show the
 * actions from one source, a card's source tags, "Up next" after the
 * focus, and "Later", the rest on the Board.
 */

/** The chips over the focus: All, then each source with an action in the queue. */
export function QueueChips({
  chips,
  counts,
  chip,
  onChange,
}: {
  chips: QueueChip[];
  counts: Record<QueueChip, number>;
  chip: QueueChip;
  onChange: (chip: QueueChip) => void;
}) {
  const t = useTranslations('actionCenter.today.queue');
  return (
    <div role="group" aria-label={t('chipsLabel')} className="flex flex-wrap gap-2">
      {chips.map((key) => (
        <button
          key={key}
          type="button"
          aria-pressed={chip === key}
          data-chip={key}
          title={key === 'all' ? undefined : t(`sourceHint.${key}`)}
          onClick={() => {
            if (key === chip) return;
            track('today_queue_chip', { chip: key });
            onChange(key);
          }}
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition-colors',
            chip === key
              ? 'border-foreground bg-foreground text-background'
              : 'text-foreground hover:bg-muted/50',
          )}
        >
          {key === 'all' ? t('all') : t(`sources.${key}`)}
          <span
            className={cn(
              'tabular-nums',
              chip === key ? 'text-background/70' : 'text-muted-foreground',
            )}
          >
            {counts[key]}
          </span>
        </button>
      ))}
    </div>
  );
}

/** Where an action came from, as small tags beside its title. */
export function SourceTags({ sources }: { sources: readonly QueueSource[] }) {
  const t = useTranslations('actionCenter.today.queue');
  if (sources.length === 0) return null;
  return (
    <>
      {sources.map((source) => (
        <span
          key={source}
          data-source={source}
          title={t(`sourceHint.${source}`)}
          className="inline-flex h-5 items-center rounded-full bg-muted px-2 text-[11px] font-medium text-muted-foreground"
        >
          {t(`sources.${source}`)}
        </span>
      ))}
    </>
  );
}

/**
 * Up next: the ranking's actions after the focus, in its order, each with
 * its status box, score, sources and steps done; its button, the same width
 * on every row, opens the action.
 */
export function UpNextList({
  items,
}: {
  items: readonly { item: UpNextItem; sources: readonly QueueSource[] }[];
}) {
  const t = useTranslations('actionCenter.today.queue');
  const tFocus = useTranslations('actionCenter.today.focus');
  const tTexts = useTranslations('actionCenter.actionTexts');
  const shownAction = useActionAiText(items.map(({ item }) => item.action));
  if (items.length === 0) return null;
  return (
    <div data-slot="today-up-next" className="space-y-1 pt-2">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {t('upNext', { count: items.length })}
      </p>
      <ul>
        {items.map(({ item, sources }, index) => {
          const { action } = item;
          const title = actionTexts(shownAction(action), tTexts).title;
          return (
            <li
              key={item.id}
              data-up-next-id={item.id}
              className="flex items-center gap-3 border-t py-2.5"
            >
              <StatusBox status={todayColumnOf(action.status) ?? 'todo'} />
              <span
                title={t('score', { score: action.priorityScore ?? '—' })}
                className="flex h-8 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-sm font-semibold tabular-nums"
              >
                {action.priorityScore ?? '—'}
              </span>
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="truncate text-sm font-medium">{title}</p>
                <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <SourceTags sources={sources} />
                  {action.taskTotal > 0 && (
                    <span>
                      {tFocus('steps', { done: action.taskCompleted, total: action.taskTotal })}
                    </span>
                  )}
                </p>
              </div>
              <Link
                href={actionHref(item.id)}
                className={cn(
                  buttonVariants({ variant: 'outline', size: 'sm' }),
                  'w-40 shrink-0 justify-center',
                )}
                onClick={() =>
                  track('today_up_next_clicked', { position: index + 1, action_kind: action.kind })
                }
              >
                <span className="truncate">
                  {action.taskCompleted > 0 ? tFocus('continue') : tFocus('start')}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Later: how many more the ranking has, on the Board. */
export function LaterLink({ count }: { count: number }) {
  const t = useTranslations('actionCenter.today.queue');
  if (count <= 0) return null;
  return (
    <Link
      href="/dashboard/action-center/actions?view=board"
      data-slot="today-later"
      className="inline-flex items-center gap-1 pt-1 text-sm font-medium hover:underline"
    >
      {t('later', { count })}
      <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
    </Link>
  );
}
