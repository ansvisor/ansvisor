import type { NavChild, NavGroup, NavItem } from '@/config/dashboard';
import { CHAT_AGENTIC_HREF, CHAT_HREF, isQueryTabEntry } from '@/lib/dashboard-navigation';

/**
 * The pages Chat's "Add workspace page" lists (the owner's request of
 * 2026-12-05, option A of the mockup): every page on the person's own menu,
 * in the menu's order, so a page added to the menu shows here too. An area
 * with pages (Prompts, Visibility, Action Center, Content) is a group of its
 * pages; the areas that are one page (Competitors, Site Audit…) sit in their
 * menu group's (Analytics, Execution). Chat itself is left out. Settings'
 * sections follow as their own group. Plain module: the picker gives it the
 * menu as this person sees it, and its labels.
 */

export interface WorkspacePage {
  href: string;
  label: string;
}

export interface WorkspacePageGroup {
  key: string;
  label: string;
  pages: WorkspacePage[];
}

/** The menu's pages as groups: `groups` and `childrenOf` already leave out what this person's menu does. */
export function workspacePageGroups(
  groups: readonly NavGroup[],
  {
    childrenOf,
    label,
    groupLabel,
  }: {
    childrenOf: (item: NavItem) => NavChild[];
    label: (title: string) => string;
    groupLabel: (title: string) => string;
  },
): WorkspacePageGroup[] {
  const out: WorkspacePageGroup[] = [];
  for (const group of groups) {
    const single: WorkspacePage[] = [];
    for (const item of group.items) {
      if (item.href === CHAT_HREF || item.href === CHAT_AGENTIC_HREF) continue;
      // Site Audit's tabs (?tab=pages) are its one page: it is a page alone.
      const pages = item.children?.length
        ? childrenOf(item).filter((page) => !isQueryTabEntry(page.href))
        : [];
      const onlyItself = pages.length === 1 && pages[0].href === item.href;
      if (pages.length > 0 && !onlyItself) {
        out.push({
          key: item.href,
          label: label(item.title),
          pages: pages.map((page) => ({ href: page.href, label: label(page.title) })),
        });
      } else if (!item.children?.length || onlyItself) {
        single.push({ href: item.href, label: label(item.title) });
      }
    }
    if (single.length > 0) {
      out.push({
        key: group.title ?? 'menu',
        label: group.title ? groupLabel(group.title) : '',
        pages: single,
      });
    }
  }
  return out;
}

/**
 * The groups with the pages a search finds: a page whose name holds the
 * text, or every page of a group whose name does. Case and accents aside.
 */
export function findWorkspacePages(
  groups: readonly WorkspacePageGroup[],
  query: string,
): WorkspacePageGroup[] {
  const fold = (text: string) =>
    text
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLocaleLowerCase();
  const wanted = fold(query.trim());
  if (!wanted) return [...groups];
  return groups
    .map((group) =>
      fold(group.label).includes(wanted)
        ? group
        : { ...group, pages: group.pages.filter((page) => fold(page.label).includes(wanted)) },
    )
    .filter((group) => group.pages.length > 0);
}
