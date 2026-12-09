'use client';

import { LayoutList, SquareKanban } from 'lucide-react';
import { cn } from '@/lib/utils';

/** A page's two views: its list, or its Board. */
export type BoardView = 'list' | 'board';

const VIEWS: readonly BoardView[] = ['list', 'board'];
const ICONS = { list: LayoutList, board: SquareKanban } as const;

/**
 * List or Board: two buttons, the one showing pressed, as Action Center's
 * Actions tab and Content's Opportunities have them.
 */
export function BoardViewToggle({
  view,
  onChange,
  label,
  labels,
  actionPrefix,
}: {
  view: BoardView;
  onChange: (view: BoardView) => void;
  /** The group's accessible name. */
  label: string;
  labels: Record<BoardView, string>;
  /** The buttons' `data-action`, followed by `.list` or `.board`. */
  actionPrefix: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex h-8 items-center rounded-md border bg-muted/40 p-0.5"
    >
      {VIEWS.map((key) => {
        const Icon = ICONS[key];
        const active = view === key;
        return (
          <button
            key={key}
            type="button"
            aria-pressed={active}
            data-action={`${actionPrefix}.${key}`}
            onClick={() => onChange(key)}
            className={cn(
              'flex h-full items-center gap-1.5 rounded-[5px] px-2.5 text-xs font-medium transition-colors',
              active
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            {labels[key]}
          </button>
        );
      })}
    </div>
  );
}
