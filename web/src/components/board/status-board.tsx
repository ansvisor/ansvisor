'use client';

import { useLayoutEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** What a dragged card carries: its key, under the board's own type. */
const DRAG_TYPE = 'application/x-status-board-card';

/** One column of a status board: a status, and its cards in the order shown. */
export interface StatusBoardColumn<T> {
  /** The status the column holds: its `data-column` and its heading's id. */
  key: string;
  title: string;
  /** The line under the title: what the column holds. */
  hint: string;
  /** The column's dot: the colour its status has in the list. */
  dot: string;
  items: readonly T[];
  /**
   * For a column read from the server a page at a time: how many cards it
   * holds in all (its count), and what reads the next ones. Without them the
   * column holds every card and shows more of them itself.
   */
  total?: number;
  onMore?: () => void;
  /** The next cards are being read: "Show more" waits. */
  loadingMore?: boolean;
  /** Shown instead of the cards, such as while the column is read or after it failed. */
  placeholder?: ReactNode;
  /**
   * Shown above the cards and never paged, such as the Action Center's area
   * cards in Suggested. With it, an empty column doesn't say it's empty.
   */
  lead?: ReactNode;
}

/**
 * Cards in one column per status, as Action Center's Board shows actions,
 * Tracked Prompts' Board prompts and Content's Board opportunities. Each
 * column shows its first `pageSize` cards, then "Show more" for the next
 * ones (read from the server for a column with `onMore`). The page decides
 * the columns, the cards' order and what a card shows.
 *
 * The columns sit side by side in one row, their titles level, at least
 * 13rem each: four fit at 1024 px and five at 1280 px with the menu folded. When they don't fit,
 * the board scrolls sideways, and its scrollbar stays in view (`table-scroll`)
 * so it shows there is more. Each column's title stays in view as it
 * scrolls down. The board ends at the window's bottom edge
 * (boardMaxHeight), so that bar is on screen from the start and never under
 * a long column: a long column scrolls inside it (owner, 10 Dec 2026:
 * columns that wrapped to a second row got lost at the bottom).
 */
export function StatusBoard<T>({
  slot,
  label,
  idPrefix,
  columns,
  pageSize,
  cardKey,
  renderCard,
  emptyText,
  moreText,
  moreAction,
  onDropCard,
}: {
  /** The board's `data-slot`. */
  slot: string;
  /** The board's accessible name. */
  label: string;
  /** Prefix of the column headings' ids, unique on the page. */
  idPrefix: string;
  columns: StatusBoardColumn<T>[];
  pageSize: number;
  cardKey: (item: T) => string;
  renderCard: (item: T) => ReactNode;
  /** What an empty column says. */
  emptyText: string;
  /** "Show more"'s text, for the number of cards it adds. */
  moreText: (count: number) => string;
  /** "Show more"'s `data-action`. */
  moreAction: string;
  /**
   * Cards can be dragged to another column: called with the card's key and
   * the column it was dropped on. Without it, cards don't drag.
   */
  onDropCard?: (cardKey: string, columnKey: string) => void;
}) {
  // Each column's "Show more": how many cards it shows past the first ones.
  const [shown, setShown] = useState<Record<string, number>>({});
  const boardRef = useRef<HTMLDivElement>(null);
  const [maxHeight, setMaxHeight] = useState<number | null>(null);
  // The column a dragged card is over, outlined while it is.
  const [dropOn, setDropOn] = useState<string | null>(null);
  useLayoutEffect(() => {
    const fit = () => {
      const el = boardRef.current;
      if (el) setMaxHeight(boardMaxHeight(el.getBoundingClientRect().top, window.innerHeight));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  return (
    <div
      ref={boardRef}
      data-slot={slot}
      // The surface the board sits on, for the column titles' solid shade:
      // a card's inside one, the page's elsewhere.
      className="table-scroll max-h-[calc(100dvh-12rem)] overflow-auto [--board-surface:var(--background)] in-data-[slot=card]:[--board-surface:var(--card)]"
      style={maxHeight === null ? undefined : { maxHeight }}
      aria-label={label}
      role="region"
    >
      <div
        data-slot="status-board-row"
        className="grid auto-cols-[minmax(13rem,1fr)] grid-flow-col gap-3 pb-1"
      >
        {columns.map((column) => {
          const cards = column.items;
          const fromServer = column.onMore !== undefined;
          // A column read from the server shows every card it has read so far.
          const limit = fromServer ? cards.length : (shown[column.key] ?? pageSize);
          const count = column.total ?? cards.length;
          const left = fromServer ? count - cards.length : cards.length - limit;
          const headingId = `${idPrefix}-${column.key}`;
          return (
            <section
              key={column.key}
              data-column={column.key}
              aria-labelledby={headingId}
              className={cn(
                'flex min-w-0 flex-col gap-2 rounded-xl bg-muted/50 p-3 dark:bg-muted/30',
                dropOn === column.key && 'ring-2 ring-primary/40',
              )}
              {...(onDropCard
                ? {
                    onDragOver: (event: DragEvent) => {
                      if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = 'move';
                      if (dropOn !== column.key) setDropOn(column.key);
                    },
                    onDragLeave: (event: DragEvent) => {
                      if (!event.currentTarget.contains(event.relatedTarget as Node | null))
                        setDropOn(null);
                    },
                    onDrop: (event: DragEvent) => {
                      const key = event.dataTransfer.getData(DRAG_TYPE);
                      setDropOn(null);
                      if (!key) return;
                      event.preventDefault();
                      onDropCard(key, column.key);
                    },
                  }
                : {})}
            >
              {/* The column's title stays in view as the board scrolls down
                  (owner, 10 Dec 2026), as Tracked Prompts' table head does. It
                  is solid, the column's shade over the board's surface, so
                  the cards pass under it unseen. */}
              <header
                data-slot="status-board-head"
                className="sticky top-0 z-10 -mx-3 -mt-3 -mb-2 rounded-t-xl bg-[color-mix(in_srgb,var(--muted)_50%,var(--board-surface))] px-4 pt-3 pb-2 dark:bg-[color-mix(in_srgb,var(--muted)_30%,var(--board-surface))]"
              >
                <h3 id={headingId} className="flex items-center gap-2 text-sm font-semibold">
                  <span aria-hidden="true" className={cn('h-2 w-2 rounded-full', column.dot)} />
                  {column.title}
                  <span className="rounded-full bg-background px-1.5 text-xs font-medium tabular-nums text-muted-foreground">
                    {count}
                  </span>
                </h3>
                <p className="mt-0.5 text-xs text-muted-foreground">{column.hint}</p>
              </header>
              {!column.placeholder && column.lead}
              {column.placeholder ? (
                column.placeholder
              ) : cards.length === 0 ? (
                column.lead ? null : (
                  <p className="rounded-lg border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">
                    {emptyText}
                  </p>
                )
              ) : (
                <ul className="flex flex-col gap-2">
                  {cards.slice(0, limit).map((item) => (
                    <li
                      key={cardKey(item)}
                      {...(onDropCard
                        ? {
                            draggable: true,
                            onDragStart: (event: DragEvent) => {
                              event.dataTransfer.setData(DRAG_TYPE, cardKey(item));
                              event.dataTransfer.effectAllowed = 'move';
                            },
                            onDragEnd: () => setDropOn(null),
                            className: 'cursor-grab active:cursor-grabbing',
                          }
                        : {})}
                    >
                      {renderCard(item)}
                    </li>
                  ))}
                </ul>
              )}
              {!column.placeholder && left > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-xs"
                  data-action={moreAction}
                  disabled={column.loadingMore}
                  onClick={() =>
                    column.onMore
                      ? column.onMore()
                      : setShown((prev) => ({ ...prev, [column.key]: limit + pageSize }))
                  }
                >
                  {moreText(Math.min(pageSize, left))}
                </Button>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** A board never shorter than this, however low on the page it starts. */
export const BOARD_MIN_HEIGHT = 320;

/**
 * How tall the board may be, from where its top is in the window when it
 * opens: down to the window's bottom edge, less a 16px margin, so its
 * sideways scrollbar shows without scrolling the page. A board that opens
 * scrolled above the window takes the window's height; one that starts low
 * keeps BOARD_MIN_HEIGHT.
 */
export function boardMaxHeight(top: number, windowHeight: number): number {
  const fromTop = windowHeight - Math.max(top, 0) - 16;
  return Math.max(BOARD_MIN_HEIGHT, Math.min(fromTop, windowHeight - 32));
}
