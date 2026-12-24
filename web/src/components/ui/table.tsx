'use client';

import * as React from 'react';

import { cn } from '@/lib/utils';

interface TableProps extends React.ComponentProps<'table'> {
  /** Pin the header row while the rows scroll underneath it. */
  stickyHeader?: boolean;
  /** Pin the first column while the table scrolls sideways (from `md` up). */
  stickyFirstColumn?: boolean;
  /**
   * Show that the table scrolls sideways: a thin scrollbar that stays in view
   * (macOS hides its own until you scroll) and a fade on each side with
   * columns out of view. For a table inside a card: the fade is the card's
   * colour. With a pinned first column only the end side fades from `md` up:
   * the pinned column stays clear, and its edge line shows what scrolled
   * under it.
   */
  scrollHint?: boolean;
}

/**
 * The sides of a sideways scroller with content out of view. In an RTL
 * (Arabic) page scrollLeft runs from 0 down, so its size is what's
 * scrolled; a pixel of slack, as a zoomed page scrolls by fractions.
 */
export function scrollEdges({
  scrollLeft,
  scrollWidth,
  clientWidth,
}: Pick<HTMLElement, 'scrollLeft' | 'scrollWidth' | 'clientWidth'>): {
  start: boolean;
  end: boolean;
} {
  const scrolled = Math.abs(scrollLeft);
  return { start: scrolled > 1, end: scrolled + clientWidth < scrollWidth - 1 };
}

/**
 * Container and table classes for the sticky options. A sticky cell pins to its
 * nearest scrolling ancestor, so a sticky table scrolls inside its own
 * height-capped container: that keeps both the header (vertical) and the first
 * column (horizontal) pinned. Sticky cells need an opaque background so rows
 * don't show through, and the first column repaints the row hover and
 * selected tints itself. The first column is pinned from `md` (768px) up
 * only: on a phone a wide first column (the prompt's, 320px and more) fills
 * the screen, so the table scrolled under it and seemed stuck (15 Dec 2026).
 * The container isolates its stacking: the pinned cells' z-index then only
 * orders them within the table, so they never paint over a pinned page
 * toolbar the table scrolls under (23 Dec 2026).
 */
export function stickyTableClasses({
  stickyHeader = false,
  stickyFirstColumn = false,
}: Pick<TableProps, 'stickyHeader' | 'stickyFirstColumn'>) {
  const sticky = stickyHeader || stickyFirstColumn;
  return {
    sticky,
    container: sticky ? 'isolate max-h-[calc(100dvh-12rem)] overflow-auto' : 'overflow-x-auto',
    table: cn(
      stickyHeader &&
        '[&_thead_th]:sticky [&_thead_th]:top-0 [&_thead_th]:z-10 [&_thead_th]:bg-card [&_thead_th]:shadow-[inset_0_-1px_0_var(--border)] data-[scrolled-y]:[&_thead_th]:shadow-[inset_0_-1px_0_var(--border),0_2px_4px_-2px_rgb(0_0_0/0.12)]',
      stickyFirstColumn &&
        'md:[&_tr>*:first-child]:sticky md:[&_tr>*:first-child]:start-0 md:[&_tr>*:first-child]:z-[5] md:[&_tr>*:first-child]:bg-card md:[&_tbody_tr:hover>*:first-child]:bg-[color-mix(in_oklab,var(--muted)_50%,var(--card))] md:[&_tbody_tr[data-state=selected]>*:first-child]:bg-[color-mix(in_oklab,var(--gold)_8%,var(--card))] md:dark:[&_tbody_tr[data-state=selected]>*:first-child]:bg-muted md:data-[scrolled-x]:[&_tbody_tr>*:first-child]:shadow-[inset_-1px_0_0_var(--border)]',
      stickyHeader && stickyFirstColumn && 'md:[&_thead_th:first-child]:z-20',
    ),
  };
}

function Table({
  className,
  stickyHeader,
  stickyFirstColumn,
  scrollHint = false,
  ...props
}: TableProps) {
  const classes = stickyTableClasses({ stickyHeader, stickyFirstColumn });
  // Only shows the edge shadows once the table has actually scrolled.
  const [scrolled, setScrolled] = React.useState({ y: false, x: false });
  const scrollerRef = React.useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(scrollerRef, scrollHint);

  const container = (
    <div
      ref={scrollerRef}
      data-slot="table-container"
      className={cn('relative w-full', classes.container, scrollHint && 'table-scroll')}
      onScroll={
        classes.sticky || scrollHint
          ? (e) => {
              if (classes.sticky) {
                const y = e.currentTarget.scrollTop > 0;
                const x = e.currentTarget.scrollLeft > 0;
                setScrolled((s) => (s.y === y && s.x === x ? s : { y, x }));
              }
              if (scrollHint) edges.measure();
            }
          : undefined
      }
    >
      <table
        data-slot="table"
        data-scrolled-y={scrolled.y || undefined}
        data-scrolled-x={scrolled.x || undefined}
        className={cn('w-full caption-bottom text-sm', classes.table, className)}
        {...props}
      />
    </div>
  );
  if (!scrollHint) return container;

  return (
    <div data-slot="table-frame" className="relative">
      {container}
      {/* With a pinned first column, the start fade only where it isn't pinned (phones). */}
      <TableScrollFade
        edge="start"
        shown={edges.start}
        className={stickyFirstColumn ? 'md:hidden' : undefined}
      />
      <TableScrollFade edge="end" shown={edges.end} bar={edges.bar} />
    </div>
  );
}

/**
 * Which sides of the table's container have columns out of view, read on
 * scroll and whenever the container or the table changes size (a narrower
 * window, more rows), and how wide its up-and-down scrollbar is (`bar`: a
 * pinned header's table scrolls down inside its own height). Off, it reads
 * nothing.
 */
function useScrollEdges(ref: React.RefObject<HTMLElement | null>, on: boolean) {
  const [edges, setEdges] = React.useState({ start: false, end: false, bar: 0 });
  const measure = React.useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const next = { ...scrollEdges(el), bar: Math.max(0, el.offsetWidth - el.clientWidth) };
    setEdges((e) =>
      e.start === next.start && e.end === next.end && e.bar === next.bar ? e : next,
    );
  }, [ref]);

  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!on || !el) return;
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, [ref, on, measure]);

  return { measure, ...edges };
}

/**
 * The fade over one side of a table that scrolls sideways, while columns are
 * out of view there. It stops above the scrollbar (`table-scroll`'s 6px),
 * the end one also short of an up-and-down scrollbar (`bar` px) so that one
 * stays in view, and it lets clicks through.
 */
function TableScrollFade({
  edge,
  shown,
  bar = 0,
  className,
}: {
  edge: 'start' | 'end';
  shown: boolean;
  bar?: number;
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      data-slot="table-scroll-fade"
      data-edge={edge}
      data-shown={shown || undefined}
      style={bar > 0 ? { insetInlineEnd: bar } : undefined}
      className={cn(
        'pointer-events-none absolute top-0 bottom-1.5 w-10 from-card to-transparent opacity-0 transition-opacity duration-200 data-shown:opacity-100',
        edge === 'start'
          ? 'start-0 bg-gradient-to-r rtl:bg-gradient-to-l'
          : 'end-0 bg-gradient-to-l rtl:bg-gradient-to-r',
        className,
      )}
    />
  );
}

function TableHeader({ className, ...props }: React.ComponentProps<'thead'>) {
  return <thead data-slot="table-header" className={cn('[&_tr]:border-b', className)} {...props} />;
}

function TableBody({ className, ...props }: React.ComponentProps<'tbody'>) {
  return (
    <tbody
      data-slot="table-body"
      className={cn('[&_tr:last-child]:border-0', className)}
      {...props}
    />
  );
}

function TableFooter({ className, ...props }: React.ComponentProps<'tfoot'>) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn('border-t bg-muted/50 font-medium [&>tr]:last:border-b-0', className)}
      {...props}
    />
  );
}

/**
 * A row warms from the left when pointed at, instead of a flat grey, and a
 * selected row (`data-state="selected"`) gets a gold edge on its first cell,
 * so the table stays calm and what's picked shows (the owner's mockup, idea
 * 12, 5 Dec 2026). In light mode the selected row is a faint warm white and
 * its edge 3px (owner, 6 Dec 2026); dark mode keeps its fill and 2px edge.
 */
function TableRow({ className, ...props }: React.ComponentProps<'tr'>) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        'border-b transition-colors hover:bg-sidebar-accent/55 data-[state=selected]:bg-[color-mix(in_oklab,var(--gold)_8%,var(--card))] data-[state=selected]:[&>*:first-child]:shadow-[inset_3px_0_0_var(--gold)] dark:data-[state=selected]:bg-sidebar-accent dark:data-[state=selected]:[&>*:first-child]:shadow-[inset_2px_0_0_var(--gold)]',
        className,
      )}
      {...props}
    />
  );
}

function TableHead({ className, ...props }: React.ComponentProps<'th'>) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        'h-10 px-2 text-start align-middle font-medium whitespace-nowrap text-foreground [&:has([role=checkbox])]:pe-0',
        className,
      )}
      {...props}
    />
  );
}

function TableCell({ className, ...props }: React.ComponentProps<'td'>) {
  return (
    <td
      data-slot="table-cell"
      className={cn('p-2 align-middle whitespace-nowrap [&:has([role=checkbox])]:pe-0', className)}
      {...props}
    />
  );
}

function TableCaption({ className, ...props }: React.ComponentProps<'caption'>) {
  return (
    <caption
      data-slot="table-caption"
      className={cn('mt-4 text-sm text-muted-foreground', className)}
      {...props}
    />
  );
}

export { Table, TableHeader, TableBody, TableFooter, TableHead, TableRow, TableCell, TableCaption };
