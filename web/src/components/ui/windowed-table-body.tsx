'use client';

import {
  cloneElement,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import { TableBody } from '@/components/ui/table';
import { CARD_IMAGE_AFTER, CARD_IMAGE_BEFORE, CARD_IMAGE_ROWS } from '@/lib/card-image-events';
import {
  WINDOW_FIRST_ROWS,
  WINDOW_OVER,
  drawnRuns,
  rowOffsets,
  rowsInSight,
  sameKeys,
  type RowRun,
} from '@/lib/windowed-rows';

type RowElement = ReactElement<Record<string, unknown>>;
const NO_HEIGHTS: ReadonlyMap<string, number> = new Map();

/**
 * A table body that draws only the rows in sight, and a few on each side: a
 * page of 1,000 rows costs what a screenful does. The table must scroll in
 * its own height (`stickyHeader`). Rows may differ in height: each is
 * measured as it is drawn, an average stands in for the others, and the row
 * being read stays in place when a guess was off. A short table is drawn
 * whole. The row holding the keyboard's focus stays drawn wherever the table
 * is scrolled to, and a picture of the card (CardImage) gets its first rows.
 *
 * The columns keep their widths as other rows come into sight, the first
 * one taking what is left; they are measured again when `layoutKey`, the
 * rows or the table's own width change. A wider row still widens its column:
 * a table that knows its widths sets them itself (`table-fixed` and a
 * `<colgroup>`) and passes `fixedColumns`.
 */
export function WindowedTableBody<T>({
  items,
  itemKey,
  layoutKey,
  colSpan,
  fixedColumns = false,
  lead,
  children,
}: {
  items: T[];
  itemKey: (item: T) => string;
  /** The columns shown, and how close the rows are: a change measures them all again. */
  layoutKey: string;
  /** How many columns the table has. */
  colSpan: number;
  /** The table sets its columns' widths: none is measured here. */
  fixedColumns?: boolean;
  /** Rows before the items, always drawn (a table's averages). */
  lead?: ReactNode;
  /** One item's `<TableRow>`. */
  children: (item: T, index: number) => RowElement;
}) {
  const windowed = items.length > WINDOW_OVER;
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  /** The rows in sight, and where each row starts, as last read. */
  const [sight, setSight] = useState<RowRun & { offsets: number[] | null }>({
    start: 0,
    end: WINDOW_FIRST_ROWS,
    offsets: null,
  });
  const [focused, setFocused] = useState<number | null>(null);
  /** The card is being copied for a picture: its rows are drawn as well. */
  const [picture, setPicture] = useState(false);

  const heights = useRef(new Map<string, number>());
  const average = useRef<number | null>(null);
  /** The first row in sight and where it was, to keep it there. */
  const anchor = useRef<{ key: string; top: number; scrollTop: number } | null>(null);
  const measuredFor = useRef('');

  const keys = items.map(itemKey);
  const keysRef = useRef<string[]>([]);

  // Rows gone from the end (a filter): the window steps back until measured.
  const end = Math.min(items.length, sight.end);
  const start = Math.max(0, Math.min(sight.start, end - WINDOW_FIRST_ROWS));
  const offsets =
    sight.offsets?.length === items.length + 1 ? sight.offsets : rowOffsets(keys, NO_HEIGHTS, null);

  /** Reads which rows are in sight, and which one to keep in place. */
  const look = useCallback(() => {
    const body = bodyRef.current;
    const scroller = scrollerOf(body);
    // Not laid out (a hidden tab): the rows drawn stay.
    if (!body || !scroller || scroller.clientHeight === 0) return;
    const rows = drawnRows(body);
    if (rows.length === 0) return;
    const edge = scroller.getBoundingClientRect().top + scroller.clientTop;
    const offsets = rowOffsets(keysRef.current, heights.current, average.current);
    // Where the first item starts, from a row that is drawn.
    const known = rows[0];
    const origin = known.element.getBoundingClientRect().top - offsets[known.index];
    const next = rowsInSight(offsets, edge - origin, scroller.clientHeight);
    setSight((last) => (sameDraw(last, next, offsets) ? last : { ...next, offsets }));

    const first = rows.find((row) => row.element.getBoundingClientRect().bottom > edge);
    anchor.current = first
      ? {
          key: keysRef.current[first.index],
          top: first.element.getBoundingClientRect().top - edge,
          scrollTop: scroller.scrollTop,
        }
      : null;
  }, []);

  /** After each draw: the drawn rows' heights, the row being read put back, the widths. */
  const settle = useCallback(
    (moved: boolean) => {
      const body = bodyRef.current;
      const scroller = scrollerOf(body);
      if (!body || !scroller || scroller.clientHeight === 0) return;

      const layout = `${scroller.clientWidth}|${layoutKey}`;
      const again = measuredFor.current !== layout;
      if (again) {
        // The text wraps on other lines, or the rows are closer together.
        heights.current.clear();
        average.current = null;
      }
      if (!fixedColumns) holdColumns(scroller, moved || again);
      measuredFor.current = layout;

      const rows = drawnRows(body);
      let total = 0;
      for (const { element, index } of rows) {
        const { height } = element.getBoundingClientRect();
        heights.current.set(keysRef.current[index], height);
        total += height;
      }
      // Kept once read: a new average would move the rows not drawn yet.
      if (average.current === null && rows.length > 0) average.current = total / rows.length;

      const kept = anchor.current;
      const row = kept && rows.find(({ index }) => keysRef.current[index] === kept.key);
      if (kept && row && !moved) {
        const edge = scroller.getBoundingClientRect().top + scroller.clientTop;
        const top = row.element.getBoundingClientRect().top - edge;
        const off = top - (kept.top - (scroller.scrollTop - kept.scrollTop));
        if (Math.abs(off) > 0.5) scroller.scrollTop += off;
      }
      look();
    },
    [fixedColumns, layoutKey, look],
  );

  useLayoutEffect(() => {
    const moved = !sameKeys(keysRef.current, keys);
    keysRef.current = keys;
    if (moved) anchor.current = null;
    if (windowed) {
      settle(moved);
    } else if (measuredFor.current) {
      measuredFor.current = '';
      releaseColumns(scrollerOf(bodyRef.current));
    }
  });

  useEffect(() => {
    const body = bodyRef.current;
    const scroller = scrollerOf(body);
    if (!windowed || !body || !scroller) return undefined;
    // The browser's own would put the row back a second time.
    scroller.style.overflowAnchor = 'none';
    const onFocus = () => setFocused(focusedRow(body));
    const card = body.closest<HTMLElement>('[data-card]');
    // The card is copied as soon as this returns.
    const before = () => flushSync(() => setPicture(true));
    const after = () => setPicture(false);
    // Drawn before the browser paints the scroll, so no room shows without its rows.
    const onScroll = () => flushSync(look);
    scroller.addEventListener('scroll', onScroll, { passive: true });
    body.addEventListener('focusin', onFocus);
    card?.addEventListener(CARD_IMAGE_BEFORE, before);
    card?.addEventListener(CARD_IMAGE_AFTER, after);
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => settle(false));
    observer?.observe(scroller);
    const table = body.closest('table');
    if (table) observer?.observe(table);
    return () => {
      scroller.style.overflowAnchor = '';
      scroller.removeEventListener('scroll', onScroll);
      body.removeEventListener('focusin', onFocus);
      card?.removeEventListener(CARD_IMAGE_BEFORE, before);
      card?.removeEventListener(CARD_IMAGE_AFTER, after);
      observer?.disconnect();
    };
  }, [windowed, look, settle]);

  const drawn = windowed
    ? drawnRuns(items.length, [
        { start, end },
        ...(picture ? [{ start: 0, end: CARD_IMAGE_ROWS + 1 }] : []),
        ...(focused !== null ? [{ start: focused, end: focused + 1 }] : []),
      ])
    : [{ start: 0, end: items.length }];

  const content: ReactNode[] = [];
  let at = 0;
  for (const run of drawn) {
    if (run.start > at) content.push(gap(at, run.start));
    for (let i = run.start; i < run.end; i++) {
      content.push(
        <WindowedRow
          key={keys[i]}
          item={items[i]}
          index={i}
          draw={children as (item: unknown, index: number) => RowElement}
          numbered={windowed}
        />,
      );
    }
    at = run.end;
  }
  if (windowed && at < items.length) content.push(gap(at, items.length));

  /** The room of the rows not drawn. */
  function gap(from: number, to: number) {
    return (
      <tr key={`gap-${from === 0 ? 'top' : to === items.length ? 'end' : from}`} aria-hidden>
        <td colSpan={colSpan} className="p-0" style={{ height: offsets[to] - offsets[from] }} />
      </tr>
    );
  }

  return (
    <TableBody ref={bodyRef}>
      {lead}
      {content}
    </TableBody>
  );
}

/** Whether the same rows would be drawn, with the same room above and below them. */
function sameDraw(
  last: RowRun & { offsets: number[] | null },
  next: RowRun,
  offsets: number[],
): boolean {
  if (last.start !== next.start || last.end !== next.end) return false;
  if (last.offsets?.length !== offsets.length) return false;
  const near = (i: number) => Math.abs(last.offsets![i] - offsets[i]) <= 0.5;
  return near(next.start) && near(next.end) && near(offsets.length - 1);
}

/** One row: drawn again when the table is, not when it scrolls. */
const WindowedRow = memo(function WindowedRow({
  item,
  index,
  draw,
  numbered,
}: {
  item: unknown;
  index: number;
  draw: (item: unknown, index: number) => RowElement;
  numbered: boolean;
}) {
  const row = draw(item, index);
  // Its place in the table, for a screen reader: the rows around it may not be drawn.
  return numbered ? cloneElement(row, { 'data-row': index, 'aria-rowindex': index + 2 }) : row;
});

function scrollerOf(body: HTMLElement | null) {
  return body?.closest<HTMLElement>('[data-slot="table-container"]') ?? null;
}

function drawnRows(body: HTMLTableSectionElement) {
  return Array.from(body.rows).flatMap((element) =>
    element.dataset.row === undefined ? [] : [{ element, index: Number(element.dataset.row) }],
  );
}

function focusedRow(body: HTMLElement): number | null {
  const row = document.activeElement?.closest<HTMLElement>('tr[data-row]');
  return row && body.contains(row) ? Number(row.dataset.row) : null;
}

function headCells(scroller: HTMLElement | null): HTMLElement[] {
  return Array.from(
    scroller?.querySelector<HTMLTableElement>('table')?.tHead?.rows[0]?.cells ?? [],
  );
}

function releaseColumns(scroller: HTMLElement | null) {
  for (const cell of headCells(scroller)) cell.style.width = '';
}

/** Holds every column but the first at its width; one that a new row makes wider keeps that. */
function holdColumns(scroller: HTMLElement, again: boolean) {
  if (again) releaseColumns(scroller);
  const cells = headCells(scroller).slice(1);
  const widths = cells.map((cell) => cell.getBoundingClientRect().width);
  cells.forEach((cell, i) => {
    if (!cell.style.width || widths[i] > parseFloat(cell.style.width) + 0.5) {
      cell.style.width = `${widths[i]}px`;
    }
  });
}
