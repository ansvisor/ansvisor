'use client';

import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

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
}

/**
 * Cards in one column per status, as Action Center's Board shows actions,
 * Tracked Prompts' Board prompts and Content's Board opportunities. Each
 * column shows its first `pageSize` cards, then "Show more" for the next
 * ones (read from the server for a column with `onMore`). The page decides
 * the columns, the cards' order and what a card shows.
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
  gridClassName = 'md:grid-cols-2 xl:grid-cols-4',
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
  /** The grid's columns by width; four side by side on a wide screen by default. */
  gridClassName?: string;
}) {
  // Each column's "Show more": how many cards it shows past the first ones.
  const [shown, setShown] = useState<Record<string, number>>({});

  return (
    <div
      data-slot={slot}
      className={cn('grid gap-3', gridClassName)}
      aria-label={label}
      role="region"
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
            className="flex min-w-0 flex-col gap-2 rounded-xl bg-muted/50 p-3 dark:bg-muted/30"
          >
            <header className="px-1">
              <h3 id={headingId} className="flex items-center gap-2 text-sm font-semibold">
                <span aria-hidden="true" className={cn('h-2 w-2 rounded-full', column.dot)} />
                {column.title}
                <span className="rounded-full bg-background px-1.5 text-xs font-medium tabular-nums text-muted-foreground">
                  {count}
                </span>
              </h3>
              <p className="mt-0.5 text-xs text-muted-foreground">{column.hint}</p>
            </header>
            {column.placeholder ? (
              column.placeholder
            ) : cards.length === 0 ? (
              <p className="rounded-lg border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">
                {emptyText}
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {cards.slice(0, limit).map((item) => (
                  <li key={cardKey(item)}>{renderCard(item)}</li>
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
  );
}
