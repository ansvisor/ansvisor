import { describe, expect, it } from 'vitest';
import { dashboardNav } from '@/config/dashboard';
import {
  arrangeGroups,
  childRowId,
  EMPTY_LAYOUT,
  groupKey,
  hideRow,
  moveRow,
  normalizeMenuLayout,
  orderRows,
  showRow,
} from './menu-layout';

const ROWS = ['a', 'b', 'c', 'd'];

describe('menu layout', () => {
  it('leaves the menu as it comes until something is changed', () => {
    expect(arrangeGroups(dashboardNav, EMPTY_LAYOUT)).toEqual(dashboardNav);
    expect(normalizeMenuLayout(null)).toEqual(EMPTY_LAYOUT);
  });

  it('moves a row up and down within its group', () => {
    const up = moveRow(EMPTY_LAYOUT, 'g', ROWS, 'c', 'a');
    expect(up.order.g).toEqual(['c', 'a', 'b', 'd']);
    expect(moveRow(up, 'g', ROWS, 'c', 'b').order.g).toEqual(['a', 'b', 'c', 'd']);
    expect(moveRow(up, 'g', ROWS, 'c', 'x')).toBe(up);
  });

  it('puts a row new to the menu after the one it follows, and drops one gone from it', () => {
    expect(orderRows(['new', ...ROWS], ['c', 'a', 'gone', 'b'])).toEqual([
      'new',
      'c',
      'd',
      'a',
      'b',
    ]);
  });

  it('puts Simulation after the Action Center in a menu arranged before it was there', () => {
    const execution = dashboardNav.find((each) => each.title === 'Execution')!;
    const [center, content, audit] = ['action-center', 'content', 'audit'].map(
      (id) => `/dashboard/${id}`,
    );
    const rows = (order: string[]) =>
      arrangeGroups([execution], { order: { Execution: order }, hidden: [] })[0]
        .items.map((item) => item.href)
        .filter((href) => !['/dashboard/influencers', '/dashboard/ads'].includes(href));
    const simulation = '/dashboard/simulation';
    expect(rows([audit, center, content])).toEqual([audit, center, simulation, content]);
    expect(rows([content, audit, center])).toEqual([content, audit, center, simulation]);
    // Where they put it themselves, it stays.
    expect(rows([center, content, audit, simulation])).toEqual([
      center,
      content,
      audit,
      simulation,
    ]);
  });

  it('hides a row and puts it back where it was; a group with none left goes', () => {
    const [group] = dashboardNav.filter((each) => each.title === 'Execution');
    const [first, second] = group.items;
    const layout = hideRow(EMPTY_LAYOUT, first.href);
    expect(arrangeGroups([group], layout)[0].items[0]).toBe(second);
    expect(arrangeGroups([group], showRow(layout, first.href))[0].items[0]).toBe(first);
    const all = group.items.reduce((now, item) => hideRow(now, item.href), EMPTY_LAYOUT);
    expect(arrangeGroups([group], all)).toEqual([]);
  });

  it('keeps only names and lists from what is sent', () => {
    expect(
      normalizeMenuLayout({
        order: { Analytics: ['/dashboard/insights', 4, '<b>'], bad: 'x', 'a"b': ['y'] },
        hidden: ['/dashboard/ads', '/dashboard/ads', null],
        more: true,
      }),
    ).toEqual({ order: { Analytics: ['/dashboard/insights'] }, hidden: ['/dashboard/ads'] });
    const long = Object.fromEntries(
      Array.from({ length: 30 }, (_, g) => [
        `g${g}`,
        Array.from({ length: 60 }, (_, i) => `row-${g}-${i}`),
      ]),
    );
    expect(normalizeMenuLayout({ order: long, hidden: [] })).toBeNull();
  });

  it('takes the name of every row of the real menu, moved and hidden at once', () => {
    const groups = dashboardNav.map((group) => [
      groupKey(group),
      group.items.map((item) => item.href),
    ]);
    const pages = dashboardNav
      .flatMap((group) => group.items)
      .filter((item) => item.children)
      .map((item) => [item.href, item.children!.map((child) => childRowId(item, child))]);
    const order = Object.fromEntries([...groups, ...pages]);
    const layout = { order, hidden: Object.values(order).flat() as string[] };
    expect(normalizeMenuLayout(layout)).toEqual(layout);
  });
});
