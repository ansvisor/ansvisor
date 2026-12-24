'use client';

import { dashboardNav } from '@/config/dashboard';
import { useExtensionNav } from '@/components/extensions/extension-slot';
import { useMenuDots } from '@/components/layout/menu-dots';
import { MenuDot } from '@/components/layout/menu-dot';
import type { Dot } from '@/lib/menu-dots';

/**
 * The menu's dots on an area's page tabs. The left menu has one line per
 * area, its dot the strongest of the area's pages: the tabs show which page
 * it is (Mentions' green, Actions' yellow), as the submenu's entries did. It
 * shares the menu's one read (useMenuDots): no request of its own.
 */
export function useTabDots() {
  const dots = useMenuDots(useExtensionNav(dashboardNav));
  return {
    /** A tab's dot, by its page's address. */
    dotOf: (href: string): Dot | null => dots.dotOf(href),
    /** The strongest of several pages' dots, for a tab that holds them (Prompts' list). */
    strongestOf: (hrefs: string[]): Dot | null =>
      hrefs.length
        ? dots.itemDot({ href: hrefs[0], children: hrefs.map((href) => ({ title: href, href })) })
        : null,
  };
}

/** A tab's dot after its name; nothing without one. Named by its words on hover and to screen readers. */
export function TabDot({ dot }: { dot: Dot | null }) {
  return dot ? <MenuDot dot={dot} className="ms-1.5 align-middle" /> : null;
}
