import type { ComponentType } from 'react';
import type { BrandPrefKey, NavGroup } from '@/config/dashboard';
import type { Feature } from '@/config/plans';
import { brandPagePath } from '@/lib/brand-path';
import {
  CHAT_AGENTIC_HREF,
  CHAT_HREF,
  INTEGRATIONS_FOOT_ITEM,
  navItemHref,
  visibleNavChildren,
  visibleNavGroups,
} from '@/lib/dashboard-navigation';
import { GUIDE_NAV_ITEM } from '@/lib/guide-nav';

/**
 * The command palette (Cmd/Ctrl+K, #3464): the pages of the person's own
 * menu, the brands they can see and the open brand's tracked prompts, found
 * by what is typed.
 */

/** A page of the menu in the palette: its title in dashboard.ts, and its area's when it is one of its pages. */
export interface PalettePage {
  href: string;
  title: string;
  /** The area's title, for an area's page (Prompts › Topics). */
  parent?: string;
  /** The area's icon, as in the menu. */
  icon?: ComponentType<{ className?: string }>;
}

export interface PaletteGates {
  brandPrefs: Record<BrandPrefKey, boolean>;
  hiddenSections: ReadonlySet<string>;
  chatAgentic: boolean;
  canUse: (feature: Feature) => boolean;
  ads: boolean;
  isCloud: boolean;
}

/**
 * The pages the palette lists: the menu's own, from the same rules as the
 * sidebar (plan, brand, menu access, Chat and Ads), each area followed by
 * its pages. An area the plan locks (shown locked in the menu, cloud only)
 * is left out with its pages, as its page doesn't open. A page at the area's
 * own address (Visibility › Overview) is the area's. The Guide and
 * Integrations, at the menu's foot, are last.
 */
export function palettePages(nav: readonly NavGroup[], gates: PaletteGates): PalettePage[] {
  const { brandPrefs, hiddenSections, chatAgentic, canUse, ads, isCloud } = gates;
  const pages: PalettePage[] = [];
  const seen = new Set<string>();
  const add = (page: PalettePage) => {
    if (seen.has(page.href)) return;
    seen.add(page.href);
    pages.push(page);
  };
  for (const group of visibleNavGroups(nav, brandPrefs, hiddenSections, chatAgentic, canUse, ads)) {
    for (const item of group.items) {
      if (item.disabled) continue;
      if (isCloud && item.requiredFeature != null && !canUse(item.requiredFeature)) continue;
      add({ href: navItemHref(item, chatAgentic), title: item.title, icon: item.icon });
      for (const child of visibleNavChildren(item, hiddenSections, {
        brandPrefs,
        canUse,
        chatAgentic,
      })) {
        add({ href: child.href, title: child.title, parent: item.title, icon: item.icon });
      }
    }
  }
  add({ href: GUIDE_NAV_ITEM.href, title: GUIDE_NAV_ITEM.title, icon: GUIDE_NAV_ITEM.icon });
  add({
    href: INTEGRATIONS_FOOT_ITEM.href,
    title: INTEGRATIONS_FOOT_ITEM.title,
    icon: INTEGRATIONS_FOOT_ITEM.icon,
  });
  return pages;
}

/**
 * Where picking a brand goes, as the brand switcher does: from Portfolio, the
 * brand's Visibility; on a brand's own page, the same page of the brand
 * picked; elsewhere null, and the page stays.
 */
export function brandPickHref(
  pathname: string,
  brandId: string,
  onPortfolio: boolean,
): string | null {
  return onPortfolio ? '/dashboard/insights' : brandPagePath(pathname, brandId);
}

/**
 * Whether Cmd/Ctrl+K belongs to the palette on this page: not on Chat's
 * routes, where it opens Chat's own search (chat-shortcuts.tsx).
 */
export function paletteOwnsShortcut(pathname: string): boolean {
  return ![CHAT_HREF, CHAT_AGENTIC_HREF].some(
    (chat) => pathname === chat || pathname.startsWith(`${chat}/`),
  );
}

/** Whether a key press is the palette's: Cmd+K or Ctrl+K, with no Shift or Alt (Ctrl Shift K is the Editor's Ask Chat). */
export function isPaletteShortcut(event: {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): boolean {
  return (
    (event.ctrlKey || event.metaKey) &&
    !event.shiftKey &&
    !event.altKey &&
    (event.key.toLowerCase() === 'k' || event.code === 'KeyK')
  );
}

/** Text folded for matching: lower case, accents off (İ, ş and é match i, s and e). */
export function foldText(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').replace(/ı/g, 'i').toLowerCase();
}

/** Whether every word typed is somewhere in the text, in any order. An empty query matches all. */
export function matchesQuery(text: string, query: string): boolean {
  const words = foldText(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const folded = foldText(text);
  return words.every((word) => folded.includes(word));
}

/** At most this many of a section are shown, so a long list stays quick to scan. */
export const PALETTE_SECTION_LIMIT = 8;

/** Prompts are listed only once something is typed: a brand may track hundreds. */
export function filterSection<T>(
  items: readonly T[],
  query: string,
  textOf: (item: T) => string,
  { needsQuery = false, limit = PALETTE_SECTION_LIMIT } = {},
): T[] {
  if (needsQuery && query.trim() === '') return [];
  const found: T[] = [];
  for (const item of items) {
    if (!matchesQuery(textOf(item), query)) continue;
    found.push(item);
    if (found.length >= limit) break;
  }
  return found;
}

/** The option the arrow keys move to: down after the last goes to the first, up before the first to the last. */
export function movedIndex(current: number, delta: number, count: number): number {
  if (count === 0) return -1;
  if (current < 0) return delta > 0 ? 0 : count - 1;
  return (((current + delta) % count) + count) % count;
}
