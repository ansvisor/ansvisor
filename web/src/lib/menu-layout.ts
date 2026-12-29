import type { NavChild, NavGroup, NavItem } from '@/config/dashboard';

/**
 * How a person arranged their own left menu (profiles.menu_layout, 00779):
 * the rows they moved, within their group, and the rows they hid. A titled
 * group moves among the groups and hides as a row does, with all it holds. It comes
 * after menu access: it never shows a row the person may not see, and a
 * hidden row's page still opens from a link, the command palette or the
 * menu's own Hidden list.
 *
 * A row is named by its route; a submenu's by its area's and its own, since
 * Visibility and its Overview share one.
 */
export interface MenuLayout {
  /** The rows of a group, in the person's order. Only groups they changed. */
  order: Record<string, string[]>;
  hidden: string[];
}

export const EMPTY_LAYOUT: MenuLayout = { order: {}, hidden: [] };

/** The rows at the menu's foot: Guide, Chat, Integrations and MCP. */
export const FOOT_GROUP = 'foot';

/** The menu's titled groups (Analytics, Execution), as rows of the menu itself. */
export const SECTIONS = 'sections';

/** The database takes 8 KB; the real menu needs far less. */
const MAX_ROWS = 60;
const MAX_GROUPS = 30;
const MAX_BYTES = 8000;
const NAME = /^[\w/?=&>. -]{1,160}$/;

export const childRowId = (item: Pick<NavItem, 'href'>, child: Pick<NavChild, 'href'>) =>
  `${item.href}>${child.href}`;

/** A group's name in the layout: its title, or its first item's route without one. */
export const groupKey = (group: NavGroup) => group.title ?? group.items[0]?.href ?? '';

function rowNames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const names = value.filter((v): v is string => typeof v === 'string' && NAME.test(v));
  return [...new Set(names)].slice(0, MAX_ROWS);
}

/** What was saved or sent, with anything else in it left out; null when it is too long to keep. */
export function normalizeMenuLayout(value: unknown): MenuLayout | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return EMPTY_LAYOUT;
  const { order, hidden } = value as { order?: unknown; hidden?: unknown };
  const groups =
    order && typeof order === 'object' && !Array.isArray(order) ? Object.entries(order) : [];
  const layout: MenuLayout = {
    order: Object.fromEntries(
      groups
        .filter(([key]) => NAME.test(key) && key !== '__proto__')
        .slice(0, MAX_GROUPS)
        .map(([key, rows]) => [key, rowNames(rows)] as const)
        .filter(([, rows]) => rows.length > 0),
    ),
    hidden: rowNames(hidden),
  };
  return JSON.stringify(layout).length > MAX_BYTES ? null : layout;
}

/**
 * A group's rows in the person's order. A row they never saw there (added to
 * the menu since) stands after the one it follows in the menu's own order.
 */
export function orderRows(rows: readonly string[], order: readonly string[] = []): string[] {
  const sorted = order.filter((row) => rows.includes(row));
  rows.forEach((row, i) => {
    if (sorted.includes(row)) return;
    const before = i === 0 ? -1 : sorted.indexOf(rows[i - 1]);
    sorted.splice(before + 1, 0, row);
  });
  return sorted;
}

/** The layout with a row put where another of its group's rows is. */
export function moveRow(
  layout: MenuLayout,
  group: string,
  rows: readonly string[],
  row: string,
  to: string,
): MenuLayout {
  const sorted = orderRows(rows, layout.order[group]);
  const from = sorted.indexOf(row);
  const target = sorted.indexOf(to);
  if (from < 0 || target < 0 || from === target) return layout;
  sorted.splice(from, 1);
  sorted.splice(target, 0, row);
  return { ...layout, order: { ...layout.order, [group]: sorted } };
}

export const hideRow = (layout: MenuLayout, row: string): MenuLayout =>
  layout.hidden.includes(row) ? layout : { ...layout, hidden: [...layout.hidden, row] };

export const showRow = (layout: MenuLayout, row: string): MenuLayout => ({
  ...layout,
  hidden: layout.hidden.filter((each) => each !== row),
});

/** The things a group holds, in the person's order, those they hid left out unless asked for. */
export function arrange<T>(
  things: readonly T[],
  idOf: (thing: T) => string,
  layout: MenuLayout,
  group: string,
): T[] {
  const byId = new Map(things.map((thing) => [idOf(thing), thing]));
  return orderRows([...byId.keys()], layout.order[group])
    .filter((id) => !layout.hidden.includes(id))
    .map((id) => byId.get(id)!);
}

/** The menu's groups as the person arranged them; one with every row hidden is left out. */
export function arrangeGroups(groups: readonly NavGroup[], layout: MenuLayout): NavGroup[] {
  return arrange(groups, groupKey, layout, SECTIONS)
    .map((group) => ({
      ...group,
      items: arrange(group.items, (item) => item.href, layout, groupKey(group)),
    }))
    .filter((group) => group.items.length > 0);
}
