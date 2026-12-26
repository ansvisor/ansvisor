/**
 * table.test.ts
 *
 * Tests the sticky header / first column classes and scrollEdges, exported
 * from table.tsx.
 */

import { describe, expect, test } from 'vitest';
import { scrollEdges, stickyTableClasses } from './table';

describe('scrollEdges', () => {
  const at = (scrollLeft: number) =>
    scrollEdges({ scrollLeft, scrollWidth: 900, clientWidth: 600 });

  test('a table that fits has nothing out of view', () => {
    expect(scrollEdges({ scrollLeft: 0, scrollWidth: 600, clientWidth: 600 })).toEqual({
      start: false,
      end: false,
    });
  });

  test('a wider one has columns at the end, then on both sides, then at the start', () => {
    expect(at(0)).toEqual({ start: false, end: true });
    expect(at(150)).toEqual({ start: true, end: true });
    expect(at(300)).toEqual({ start: true, end: false });
  });

  test('allows a pixel, as a zoomed page scrolls by fractions', () => {
    expect(at(0.5)).toEqual({ start: false, end: true });
    expect(at(299.5)).toEqual({ start: true, end: false });
  });

  test("reads a right-to-left page's scroll, which runs below 0", () => {
    expect(at(-150)).toEqual({ start: true, end: true });
    expect(at(-300)).toEqual({ start: true, end: false });
  });
});

describe('stickyTableClasses', () => {
  test('a plain table only scrolls sideways and adds no sticky classes', () => {
    const c = stickyTableClasses({});
    expect(c.sticky).toBe(false);
    expect(c.container).toBe('overflow-x-auto');
    expect(c.table).toBe('');
  });

  test('stickyHeader caps the height, scrolls inside, and pins header cells', () => {
    const c = stickyTableClasses({ stickyHeader: true });
    expect(c.sticky).toBe(true);
    expect(c.container).toContain('overflow-auto');
    expect(c.container).toContain('max-h-');
    expect(c.table).toContain('[&_thead_th]:sticky');
    expect(c.table).toContain('[&_thead_th]:top-0');
    expect(c.table).toContain('[&_thead_th]:bg-card');
    expect(c.table).not.toContain('[&_tr>*:first-child]:sticky');
  });

  test('a sticky table isolates its stacking, so pinned cells never cover a pinned page toolbar', () => {
    for (const opts of [{ stickyHeader: true }, { stickyFirstColumn: true }]) {
      expect(stickyTableClasses(opts).container.split(' ')).toContain('isolate');
    }
    expect(stickyTableClasses({}).container).not.toContain('isolate');
  });

  test('stickyFirstColumn pins the first cell of every row to the left', () => {
    const c = stickyTableClasses({ stickyFirstColumn: true });
    expect(c.sticky).toBe(true);
    expect(c.container).toContain('overflow-auto');
    expect(c.table).toContain('[&_tr>*:first-child]:sticky');
    expect(c.table).toContain('[&_tr>*:first-child]:start-0');
    expect(c.table).not.toContain('[&_thead_th]:sticky');
  });

  test('the first column is pinned from md up only: on a phone it scrolls with the table', () => {
    const c = stickyTableClasses({ stickyHeader: true, stickyFirstColumn: true });
    const firstColumn = c.table.split(' ').filter((cls) => cls.includes('first-child'));
    expect(firstColumn.length).toBeGreaterThan(0);
    for (const cls of firstColumn) expect(cls.startsWith('md:')).toBe(true);
    // The header still pins at every width.
    expect(c.table.split(' ')).toContain('[&_thead_th]:sticky');
  });

  test("the pinned cell has the card's background and repaints the row's hover and selected tints", () => {
    const c = stickyTableClasses({ stickyFirstColumn: true });
    expect(c.table).toContain('[&_tr>*:first-child]:bg-card');
    expect(c.table).toContain('[&_tbody_tr:hover>*:first-child]:bg-');
    expect(c.table).toContain(
      '[&_tbody_tr[data-state=selected]>*:first-child]:bg-[color-mix(in_oklab,var(--gold)_8%,var(--card))]',
    );
    expect(c.table).toContain('dark:[&_tbody_tr[data-state=selected]>*:first-child]:bg-muted');
  });

  test('with both, the top-left header cell sits above the other sticky cells', () => {
    const c = stickyTableClasses({ stickyHeader: true, stickyFirstColumn: true });
    expect(c.table).toContain('[&_thead_th:first-child]:z-20');
  });
});
