'use client';

import type { ComponentType } from 'react';
import { useTranslations } from 'next-intl';
import { Folder, Plug } from 'lucide-react';
import type { NavChild, NavGroup, NavItem } from '@/config/dashboard';
import { useMenuLayout } from '@/components/providers/menu-layout-provider';
import {
  CHAT_FOOT_ITEM,
  getDashboardNavGroupLabel,
  getDashboardNavLabel,
  INTEGRATIONS_FOOT_ITEM,
  navItemHref,
} from '@/lib/dashboard-navigation';
import { GUIDE_NAV_ITEM } from '@/lib/guide-nav';
import { CONNECT_AI_APPS_SECTION } from '@/lib/menu-access';
import { arrange, arrangeGroups, childRowId, FOOT_GROUP, groupKey } from '@/lib/menu-layout';

/** A row of the menu, as the Hidden list and the foot draw it. */
export interface ArrangedRow {
  id: string;
  /** Null for MCP, which opens a window, and for a group. */
  href: string | null;
  label: string;
  /** For an area's page: the area's name. */
  area?: string;
  Icon: ComponentType<{ className?: string }>;
  /** For a titled group: the pages it holds, which open from the list too. */
  pages?: ArrangedRow[];
}

/**
 * The menu as the person arranged it, from the groups menu access leaves
 * them: the sidebar's and the phone's, so the two never differ.
 */
export function useArrangedMenu({
  groups,
  childrenOf,
  chat,
  mcp,
  chatAgentic,
}: {
  groups: NavGroup[];
  /** The pages of an area this person may see. */
  childrenOf: (item: NavItem) => NavChild[];
  /** Whether the foot has Chat, and MCP. */
  chat: boolean;
  mcp: boolean;
  chatAgentic: boolean;
}) {
  const t = useTranslations('nav');
  const tSettings = useTranslations('settings');
  const tMcp = useTranslations('connectAiApps');
  const { layout } = useMenuLayout();
  const footItem = (item: NavItem, label = getDashboardNavLabel(item.title, t)): ArrangedRow => ({
    id: item.href,
    href: item.href,
    label,
    Icon: item.icon,
  });
  const foot: ArrangedRow[] = [
    ...(chat ? [footItem(CHAT_FOOT_ITEM)] : []),
    footItem(INTEGRATIONS_FOOT_ITEM, tSettings('integrations')),
    ...(mcp
      ? [{ id: CONNECT_AI_APPS_SECTION, href: null, label: tMcp('menuLabel'), Icon: Plug }]
      : []),
    // Help last, under what the person works with (owner, 29 Dec 2026).
    footItem(GUIDE_NAV_ITEM),
  ];
  const areaRow = (item: NavItem): ArrangedRow => ({
    id: item.href,
    href: navItemHref(item, chatAgentic),
    label: getDashboardNavLabel(item.title, t),
    Icon: item.icon,
  });
  const isHidden = (row: ArrangedRow) => layout.hidden.includes(row.id);
  const hidden: ArrangedRow[] = [
    ...groups
      .filter((group) => group.title)
      .map((group) => ({
        id: groupKey(group),
        href: null,
        label: getDashboardNavGroupLabel(group.title!, t),
        Icon: Folder,
        pages: group.items.map(areaRow).filter((row) => !isHidden(row)),
      })),
    ...groups.flatMap((group) =>
      group.items.flatMap((item) => {
        const label = getDashboardNavLabel(item.title, t);
        return [
          areaRow(item),
          ...childrenOf(item).map((child) => ({
            id: childRowId(item, child),
            href: child.href,
            label: getDashboardNavLabel(child.title, t),
            area: label,
            Icon: child.icon ?? item.icon,
          })),
        ];
      }),
    ),
    ...foot,
  ].filter(isHidden);
  return {
    groups: arrangeGroups(groups, layout),
    pagesOf: (item: NavItem) =>
      arrange(childrenOf(item), (child) => childRowId(item, child), layout, item.href),
    foot: arrange(foot, (row) => row.id, layout, FOOT_GROUP),
    /** The foot's rows in the menu's own order, hidden ones too. */
    footIds: foot.map((row) => row.id),
    hidden,
  };
}

/**
 * Where an area's row links: its own page, or its first page still on the
 * menu when that one was hidden.
 */
export function areaHref(href: string, all: readonly NavChild[], shown: readonly NavChild[]) {
  const own = all.some((child) => child.href === href);
  return own && shown.length > 0 && !shown.some((child) => child.href === href)
    ? shown[0].href
    : href;
}
