'use client';

import { LayoutDashboard, LayoutList, SquareKanban, type LucideIcon } from 'lucide-react';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { cn } from '@/lib/utils';

/** A page's two views: its list, or its Board. */
export type BoardView = 'list' | 'board';

const VIEWS: readonly BoardView[] = ['list', 'board'];
/** Actions has a third, its Summary (unified work, PR 5). */
const ICONS = { list: LayoutList, board: SquareKanban, summary: LayoutDashboard } as const;

/**
 * List or Board: two buttons, the one showing pressed, as Action Center's
 * Actions tab and Content's Opportunities have them. The one showing is white
 * with a thin gold ring, like every row of choices (`segmented.ts`), so it
 * stands out on the page and on a white card alike (owner, 11 Dec 2026).
 */
export function BoardViewToggle<V extends keyof typeof ICONS = BoardView>({
  view,
  onChange,
  label,
  labels,
  actionPrefix,
  views = VIEWS as readonly V[],
}: {
  view: V;
  onChange: (view: V) => void;
  /** The group's accessible name. */
  label: string;
  labels: Record<V, string>;
  /** The buttons' `data-action`, followed by `.list` or `.board`. */
  actionPrefix: string;
  /** The views offered, in order; List and Board by default. */
  views?: readonly V[];
}) {
  return (
    <div
      role="group"
      aria-label={label}
      // How the page is laid out: not part of a card's picture, nor of its title.
      data-card-image="skip"
      className="flex h-8 items-center gap-0.5 rounded-md border p-0.5 dark:bg-muted/40"
    >
      {views.map((key) => {
        const Icon: LucideIcon = ICONS[key];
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
              active ? SEGMENT_ON : SEGMENT_OFF,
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
