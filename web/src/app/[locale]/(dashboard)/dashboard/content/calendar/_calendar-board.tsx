'use client';

import { useState, type DragEvent, type KeyboardEvent } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Bot, FileText, Lightbulb, Lock, MoreHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/utils';
import { isPastDate, type CalendarItem, type CalendarKind } from '@/lib/content/calendar';

/**
 * Each kind's colour, as the Library's status badges (draft-badges.tsx):
 * In progress grey, In review amber, Ready green, Published blue; an
 * opportunity gold, as New waits for you on the Opportunities list.
 */
export const KIND_TEXT: Record<CalendarKind, string> = {
  opportunity: 'text-gold-foreground dark:text-gold',
  draft: 'text-muted-foreground',
  in_review: 'text-amber-700 dark:text-amber-400',
  ready: 'text-green-600 dark:text-green-400',
  published: 'text-blue-600 dark:text-blue-400',
};
export const KIND_BAR: Record<CalendarKind, string> = {
  opportunity: 'bg-gold',
  draft: 'bg-muted-foreground/60',
  in_review: 'bg-amber-500',
  ready: 'bg-green-500',
  published: 'bg-blue-500',
};

/** How many cards a day shows in the four weeks before "+n more". */
const DAY_CARDS = 3;
/** What a drag carries: the card's key. */
const DRAG_TYPE = 'application/x-ansvisor-calendar';

export interface CalendarBoardHandlers {
  /** Plans a card for a day, or takes its day off (null). */
  onMove: (item: CalendarItem, day: string | null) => void;
  /** Opens the Set date dialog on a card. */
  onSetDate: (item: CalendarItem) => void;
  /** Space on a card: pick it up to move it with the keyboard. */
  onPickUp: (item: CalendarItem) => void;
  /** "+n more": the week of that day, in Week. */
  onShowWeek: (day: string) => void;
}

/** Whether this person can move this card: drafts anyone who edits; opportunities admins and managers. */
export type CanMove = (item: CalendarItem) => boolean;

function ItemCard({
  item,
  today,
  tall,
  unscheduled = false,
  lifted,
  canMove,
  handlers,
}: {
  item: CalendarItem;
  today: string;
  tall: boolean;
  /** In Unscheduled, which has room for the status's word. */
  unscheduled?: boolean;
  lifted: boolean;
  canMove: CanMove;
  handlers: CalendarBoardHandlers;
}) {
  const t = useTranslations('contentEditor.calendar');
  const format = useFormatter();
  const movable = item.movable && canMove(item);
  const late = isPastDate(item, today);
  const href =
    item.source === 'draft'
      ? `/dashboard/content/editor/${item.id}`
      : `/dashboard/content?opportunity=${item.id}`;
  const kindLabel = t(`kinds.${item.kind}`);
  const dayLabel = item.day
    ? format.dateTime(new Date(`${item.day}T12:00:00`), {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      })
    : t('item.noDay');
  const KindIcon =
    item.kind === 'published' ? Lock : item.source === 'draft' ? FileText : Lightbulb;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || !movable) return;
    if (e.key === ' ') {
      e.preventDefault();
      handlers.onPickUp(item);
    }
  };
  const onDragStart = (e: DragEvent<HTMLDivElement>) => {
    e.dataTransfer.setData(DRAG_TYPE, item.key);
    e.dataTransfer.effectAllowed = 'move';
  };

  return (
    <div
      data-slot="calendar-item"
      data-key={item.key}
      data-kind={item.kind}
      role="button"
      tabIndex={0}
      draggable={movable}
      onDragStart={movable ? onDragStart : undefined}
      onKeyDown={onKeyDown}
      aria-label={[
        t('item.label', { title: item.title, kind: kindLabel, day: dayLabel }),
        late ? t('pastDate') : null,
        item.kind === 'published' ? t('item.locked') : movable ? t('item.move') : null,
      ]
        .filter(Boolean)
        .join(' ')}
      title={item.title}
      className={cn(
        'group/item relative flex w-full flex-col gap-0.5 rounded-lg py-1.5 ps-2.5 pe-1.5 text-start text-xs ring-1 ring-foreground/10 outline-none',
        'focus-visible:ring-2 focus-visible:ring-ring',
        item.kind === 'published' ? 'bg-transparent ring-border' : 'bg-card dark:bg-muted/70',
        movable && 'cursor-grab hover:shadow-sm',
        lifted && '-rotate-1 shadow-lg ring-2 ring-ring',
        tall && 'gap-1 py-2',
      )}
    >
      <span
        aria-hidden
        className={cn('absolute inset-y-1 start-0 w-[3px] rounded-full', KIND_BAR[item.kind])}
      />
      <span
        className={cn(
          'pe-4 font-medium',
          tall ? 'line-clamp-3 text-[13px] leading-[18px]' : 'line-clamp-2 leading-4',
        )}
      >
        {item.title}
      </span>
      <span className="flex min-w-0 items-center gap-1 text-[11px] text-muted-foreground">
        <span className={cn('flex min-w-0 items-center gap-1', KIND_TEXT[item.kind])}>
          <KindIcon aria-hidden className="size-[11px] shrink-0" />
          {late ? (
            <span className="truncate font-medium text-red-600 dark:text-red-400">
              {t('pastDate')}
            </span>
          ) : (
            // Below 1280px a day is narrow in the four weeks: its stripe and
            // icon say the status, the card's label reads it out.
            <span
              data-slot="calendar-kind"
              className={cn('truncate', !tall && !unscheduled && 'hidden xl:inline')}
            >
              {kindLabel}
            </span>
          )}
        </span>
        {item.agent ? (
          <span
            title={t('author.agent')}
            className="ms-auto inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-gold/30"
          >
            <Bot aria-hidden className="size-2.5 text-foreground" />
          </span>
        ) : item.authorName ? (
          <span
            title={t('item.author', { name: item.authorName })}
            className="ms-auto inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-muted text-[9px] font-semibold text-foreground dark:bg-accent"
          >
            {initials(item.authorName)}
          </span>
        ) : null}
      </span>
      {item.kind !== 'published' && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t('menu.label', { title: item.title })}
                className="absolute end-0.5 top-0.5 size-5 opacity-0 group-hover/item:opacity-100 focus-visible:opacity-100 data-[popup-open]:opacity-100"
              />
            }
          >
            <MoreHorizontal aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-44">
            <DropdownMenuItem render={<Link href={href} />}>
              {item.source === 'draft' ? t('menu.open') : t('menu.openOpportunity')}
            </DropdownMenuItem>
            {movable && (
              <DropdownMenuItem onClick={() => handlers.onSetDate(item)}>
                {t('menu.setDate')}
              </DropdownMenuItem>
            )}
            {movable && item.day && (
              <DropdownMenuItem onClick={() => handlers.onMove(item, null)}>
                {t('menu.clearDate')}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

/** A name's initials for its small avatar: "Mia Kent" → "MK". */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : ''))
    .toUpperCase()
    .slice(0, 2);
}

/** Where a drop lands: a day, or Unscheduled (null). */
function useDrop(
  items: readonly CalendarItem[],
  onMove: CalendarBoardHandlers['onMove'],
  canMove: CanMove,
) {
  const [over, setOver] = useState<string | null>(null);
  const props = (target: string, day: string | null) => ({
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (over !== target) setOver(target);
    },
    onDragLeave: (e: DragEvent) => {
      if (!(e.currentTarget as Node).contains(e.relatedTarget as Node | null)) setOver(null);
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setOver(null);
      const item = items.find((i) => i.key === e.dataTransfer.getData(DRAG_TYPE));
      if (item && item.movable && canMove(item) && item.day !== day) onMove(item, day);
    },
  });
  return { over, props };
}

/**
 * The calendar: weeks as rows of seven days, each day with its cards, and
 * Unscheduled beside them. A card is dragged to a day or to Unscheduled;
 * with the keyboard the page moves the card picked up (`lifted`, shown on
 * `target`).
 */
export function CalendarBoard({
  days,
  today,
  tall,
  scheduled,
  unscheduled,
  canMove,
  lifted,
  target,
  handlers,
}: {
  days: string[];
  today: string;
  /** Week: one tall week, every card shown. */
  tall: boolean;
  scheduled: CalendarItem[];
  unscheduled: CalendarItem[];
  canMove: CanMove;
  /** The card picked up with the keyboard, and the day it would drop on. */
  lifted: string | null;
  target: string | null;
  handlers: CalendarBoardHandlers;
}) {
  const t = useTranslations('contentEditor.calendar');
  const format = useFormatter();
  const all = [...scheduled, ...unscheduled];
  const { over, props } = useDrop(all, handlers.onMove, canMove);
  const weeks = Array.from({ length: days.length / 7 }, (_, w) => days.slice(w * 7, w * 7 + 7));
  const at = (day: string) => new Date(`${day}T12:00:00`);
  const card = (item: CalendarItem) => (
    <ItemCard
      key={item.key}
      item={item}
      today={today}
      tall={tall}
      unscheduled={!item.day}
      lifted={lifted === item.key}
      canMove={canMove}
      handlers={handlers}
    />
  );
  const draftsUnscheduled = unscheduled.filter((i) => i.source === 'draft');
  const oppsUnscheduled = unscheduled.filter((i) => i.source === 'opportunity');

  return (
    <div
      data-slot="calendar-board"
      className="grid grid-cols-[minmax(0,1fr)_196px] xl:grid-cols-[minmax(0,1fr)_232px]"
    >
      <div role="grid" aria-label={t('gridLabel')} className="min-w-0 border-e">
        <div role="row" className="grid grid-cols-[48px_repeat(7,minmax(0,1fr))] border-b">
          <span role="columnheader" />
          {weeks[0].map((day) => (
            <span
              key={day}
              role="columnheader"
              className="px-2 pt-2 pb-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase"
            >
              {format.dateTime(at(day), { weekday: 'short' })}
            </span>
          ))}
        </div>
        {weeks.map((week) => {
          const count = scheduled.filter((i) => i.day && week.includes(i.day)).length;
          return (
            <div
              key={week[0]}
              role="row"
              className={cn(
                'grid grid-cols-[48px_repeat(7,minmax(0,1fr))] border-b last:border-b-0',
                tall ? 'min-h-[440px]' : 'min-h-32',
              )}
            >
              <span
                role="rowheader"
                className="border-e px-1.5 py-2 text-[11px] leading-tight text-muted-foreground"
              >
                <b className="block text-xs font-semibold text-foreground">
                  {t('weekLabel', { week: isoWeek(week[0]) })}
                </b>
                <span className="mt-1 block">{t('weekItems', { count })}</span>
              </span>
              {week.map((day, i) => {
                const items = scheduled.filter((item) => item.day === day);
                const shown = tall ? items : items.slice(0, DAY_CARDS);
                const date = at(day);
                const weekend = date.getDay() === 0 || date.getDay() === 6;
                const isToday = day === today;
                return (
                  <div
                    key={day}
                    role="gridcell"
                    data-day={day}
                    aria-label={`${format.dateTime(date, { weekday: 'long', month: 'long', day: 'numeric' })}, ${t('weekItems', { count: items.length })}`}
                    {...props(day, day)}
                    className={cn(
                      'relative flex min-w-0 flex-col gap-1 border-e px-1.5 pt-1.5 pb-2 last:border-e-0',
                      weekend && 'bg-muted/45',
                      (over === day || target === day) &&
                        'bg-gold/15 shadow-[inset_0_0_0_2px_var(--gold)]',
                    )}
                  >
                    <span
                      className={cn(
                        'flex h-5 items-center gap-1 text-xs font-medium',
                        day < today && 'text-muted-foreground',
                      )}
                    >
                      <span
                        aria-current={isToday ? 'date' : undefined}
                        className={cn(
                          isToday &&
                            'inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-gold px-1.5 font-semibold text-[#1c1a17]',
                        )}
                      >
                        {date.getDate()}
                      </span>
                      {(date.getDate() === 1 || (i === 0 && week === weeks[0])) && (
                        <span className="font-normal text-muted-foreground">
                          {format.dateTime(date, { month: 'short' })}
                        </span>
                      )}
                    </span>
                    {shown.map(card)}
                    {items.length > shown.length && (
                      <button
                        type="button"
                        onClick={() => handlers.onShowWeek(day)}
                        className="px-1 text-start text-[11px] text-muted-foreground hover:text-foreground hover:underline"
                      >
                        {t('more', { count: items.length - shown.length })}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      <aside
        aria-label={t('unscheduled.title')}
        data-slot="calendar-unscheduled"
        {...props('unscheduled', null)}
        className={cn(
          'flex min-w-0 flex-col gap-1.5 p-3',
          over === 'unscheduled' && 'bg-gold/10 shadow-[inset_0_0_0_2px_var(--gold)]',
        )}
      >
        <h3 className="flex items-center gap-1.5 text-[13px] font-semibold">
          {t('unscheduled.title')}
          <span className="text-xs font-normal text-muted-foreground">{unscheduled.length}</span>
        </h3>
        <p className="mb-0.5 text-xs text-muted-foreground">
          {unscheduled.length ? t('unscheduled.hint') : t('unscheduled.empty')}
        </p>
        {draftsUnscheduled.length > 0 && (
          <>
            <h4 className="mt-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              {t('unscheduled.drafts')}
            </h4>
            {draftsUnscheduled.map(card)}
          </>
        )}
        {oppsUnscheduled.length > 0 && (
          <>
            <h4 className="mt-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              {t('unscheduled.opportunities')}
            </h4>
            {oppsUnscheduled.map(card)}
            <Link
              href="/dashboard/content"
              className="mt-0.5 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
              {t('unscheduled.seeAll')}
            </Link>
          </>
        )}
      </aside>
    </div>
  );
}

/** A day's ISO week number, as the row's label: W52. */
export function isoWeek(day: string): number {
  const d = new Date(`${day}T00:00:00Z`);
  const n = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - n);
  const year = Date.UTC(d.getUTCFullYear(), 0, 1);
  return Math.ceil(((d.getTime() - year) / 86_400_000 + 1) / 7);
}
