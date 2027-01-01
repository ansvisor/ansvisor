import { Blocks, Sparkles } from 'lucide-react';
import type { BrandPrefKey, NavChild, NavGroup, NavItem } from '@/config/dashboard';
import type { Feature } from '@/config/plans';
import { CONNECT_AI_APPS_ENTRY, menuSectionOf } from '@/lib/menu-access';

type Translator = (key: string) => string;

/** Every dashboard title rendered from dashboardNav is resolved through this
 * map. Keeping it outside either layout component prevents the desktop and
 * mobile menus from silently falling out of sync. */
export const dashboardNavLabelKeys: Record<string, string> = {
  Chat: 'chat',
  'Action Center': 'actionCenter',
  Visibility: 'insights',
  Overview: 'overview',
  Competitors: 'competitors',
  'Customer Simulation': 'simulation',
  'AI Referral Traffic': 'traffic',
  Ads: 'ads',
  Dashboards: 'dashboards',
  Prompts: 'prompts',
  'Tracked Prompts': 'trackedPrompts',
  'Prompt Suggestions': 'promptSuggestions',
  Topics: 'topics',
  'Query Fan-outs': 'queryFanouts',
  Content: 'content',
  Plan: 'contentPlan',
  Calendar: 'contentCalendar',
  Editor: 'contentEditor',
  Opportunities: 'contentOpportunities',
  FAQs: 'contentFaqs',
  Library: 'contentLibrary',
  Influencers: 'influencers',
  'Site Audit': 'audit',
  // Site Audit's tabs (Overview is the one above).
  Pages: 'auditPages',
  Issues: 'auditIssues',
  Citations: 'citations',
  Mentions: 'mentions',
  Products: 'products',
  // Products' section where menu access lists the sections.
  'Product Visibility': 'shopping',
  Reports: 'reports',
  Guide: 'guide',
  // The Action Center's entries.
  Actions: 'actions',
  Signals: 'signals',
  Agents: 'agents',
  // Agents' section where menu access lists the sections.
  'Agents · in Action Center': 'agentsInActionCenter',
};

/** Map from the static group title string in dashboard.ts to its nav key. */
export const dashboardNavGroupKeys: Record<string, string> = {
  Analytics: 'analytics',
  Execution: 'execution',
};

/** Resolve a NavGroup.title to its translated label, or return the raw string
 *  as a fallback so new groups surface immediately rather than silently. */
export function getDashboardNavGroupLabel(title: string, t: Translator): string {
  const key = dashboardNavGroupKeys[title];
  return key ? t(key) : title;
}

/** The words behind the (i) on a group's title that say what the group helps a team do. */
const dashboardNavGroupHintKeys: Record<string, string> = {
  Analytics: 'analyticsHint',
  Execution: 'executionHint',
};

/** What a NavGroup.title's (i) says, or null for a group without one. */
export function getDashboardNavGroupHint(title: string, t: Translator): string | null {
  const key = dashboardNavGroupHintKeys[title];
  return key ? t(key) : null;
}

/**
 * Lines that list the menu's sections name beyond dashboardNav's titles:
 * Connect AI apps (MCP), the button at the menu's foot (menu access).
 */
const menuSectionLabelKeys: Record<string, string> = {
  [CONNECT_AI_APPS_ENTRY.title]: 'connectAiAppsSection',
};

export function getDashboardNavLabel(title: string, t: Translator): string {
  const key = dashboardNavLabelKeys[title] ?? menuSectionLabelKeys[title];
  return key ? t(key) : title;
}

/**
 * Whether an entry is a tab of its area's page at its own query (Site
 * Audit's /dashboard/audit?tab=pages): the same page as the area's, so not
 * a page of its own anywhere pages are listed (Chat's routes and pages).
 */
export function isQueryTabEntry(href: string): boolean {
  return href.includes('?');
}

/**
 * Whether the page shown is at this route: its address, or a page under it.
 * A route with a query (a tab's) is shown when the address is the same and
 * has each of its query's values (`search`: the address's query).
 */
function showsRoute(route: string, pathname: string, search: string): boolean {
  const [path, query] = route.split('?');
  if (query === undefined) return pathname === route || pathname.startsWith(`${route}/`);
  if (pathname !== path) return false;
  const shown = new URLSearchParams(search);
  return [...new URLSearchParams(query)].every(([key, value]) => shown.get(key) === value);
}

/**
 * The submenu entry the current page belongs to: its own route, or a page
 * under it (a topic's page sits under Topics, a draft under the Editor), or
 * one it names as its own (`currentOn`: History on KPIs).
 * When one entry's route holds another's
 * (Opportunities is /dashboard/content, the Library is
 * /dashboard/content/library), the longer match wins, so only one is current:
 * Site Audit's Pages (/dashboard/audit?tab=pages) over its Overview.
 */
export function activeChildHref(
  children: NavChild[],
  pathname: string,
  search = '',
): string | null {
  let best: string | null = null;
  let bestLength = -1;
  for (const { href, currentOn = [] } of children) {
    for (const route of [href, ...currentOn]) {
      const matches = showsRoute(route, pathname, search);
      if (matches && route.length > bestLength) {
        best = href;
        bestLength = route.length;
      }
    }
  }
  return best;
}

/**
 * Whether a menu item is the current page's: its route (`href`, where it
 * links), or one of its submenu's (Brand Visibility on its Mentions and
 * Citations tabs, whose routes aren't under its own).
 */
export function isNavItemActive(
  item: Pick<NavItem, 'href' | 'children'>,
  pathname: string,
  href: string = item.href,
): boolean {
  if (item.href === '/dashboard') return pathname === '/dashboard';
  if (pathname.startsWith(href)) return true;
  return !!item.children?.length && activeChildHref(item.children, pathname) !== null;
}

/**
 * What decides a gated submenu entry (Visibility's Products): the active
 * brand's preferences and the plan's features. Without them, a gated entry
 * is left out.
 */
export interface NavChildGates {
  brandPrefs: Record<BrandPrefKey, boolean>;
  canUse: (feature: Feature) => boolean;
  /** The new Chat on for the workspace (CHAT_AGENTIC): an entry only it has (Action Center › Agents). */
  chatAgentic?: boolean;
}

/**
 * The submenu entries a person's menu shows: each entry's section is its
 * route's, so Brand Visibility's Mentions, Citations and Products go with
 * theirs (menu access), and Prompts' and Content's with the item's own. An
 * entry for some brands or plans only shows for them: off, it is off the
 * menu rather than locked.
 */
export function visibleNavChildren(
  item: Pick<NavItem, 'children'>,
  hiddenSections: ReadonlySet<string> = new Set(),
  gates?: NavChildGates,
): NavChild[] {
  return (item.children ?? []).filter((child) => {
    if (child.requiresBrandPref && !gates?.brandPrefs[child.requiresBrandPref]) return false;
    if (child.requiresChatAgentic && !gates?.chatAgentic) return false;
    if (child.requiredFeature && !gates?.canUse(child.requiredFeature)) return false;
    const section = menuSectionOf(child.href);
    return !section || !hiddenSections.has(section);
  });
}

/**
 * Where a submenu entry links: its route, or the page open under it when it
 * keeps it (the Editor, on a draft: clicking it doesn't open the draft again).
 */
export function childLinkHref(child: NavChild, pathname: string): string {
  return child.keepsPage && pathname.startsWith(`${child.href}/`) ? pathname : child.href;
}

/** Brand preferences hide a navigation item entirely; they are intentionally
 * separate from plan gates, which render a visible but disabled item. So do
 * the sections the viewer's menu leaves out (menu access): off the menu, the
 * page still opens from a link. And so does the new Chat off for the
 * workspace (CHAT_AGENTIC) an item only it has (Agent Center), whose pages
 * aren't there then, and Ads off (ADS_ENABLED, `ads`) for Ads. */
export function shouldShowDashboardNavItem(
  item: NavItem,
  brandPrefs: Record<BrandPrefKey, boolean>,
  hiddenSections: ReadonlySet<string> = new Set(),
  chatAgentic = false,
  canUse?: (feature: Feature) => boolean,
  ads = false,
): boolean {
  if (item.requiresChatAgentic && !chatAgentic) return false;
  if (item.requiresAds && !ads) return false;
  if (item.children?.length) {
    // A submenu shows while one of its entries does: Brand Visibility with
    // only Citations on someone's menu still shows, with Citations alone.
    const gates = canUse ? { brandPrefs, canUse, chatAgentic } : undefined;
    if (visibleNavChildren(item, hiddenSections, gates).length === 0) return false;
  } else {
    const section = menuSectionOf(item.href);
    if (section && hiddenSections.has(section)) return false;
  }
  return !item.requiresBrandPref || brandPrefs[item.requiresBrandPref];
}

/**
 * Whether the menu shows the two modes (Workspace and Chat) as icons at its
 * top, and leaves Chat out of the areas' list (the redesign): with the new
 * Chat on, and Chat on this person's menu and plan. Otherwise Chat stays an
 * item, as before. The sidebar and the mobile menu both follow it.
 */
export function showsModeSwitch(
  nav: readonly NavGroup[],
  {
    brandPrefs,
    hiddenSections,
    chatAgentic,
    canUse,
    ads,
    isCloud,
  }: {
    brandPrefs: Record<BrandPrefKey, boolean>;
    hiddenSections: ReadonlySet<string>;
    chatAgentic: boolean;
    canUse: (feature: Feature) => boolean;
    ads: boolean;
    isCloud: boolean;
  },
): boolean {
  const chatItem = nav.flatMap((group) => group.items).find((item) => item.href === CHAT_HREF);
  return (
    chatAgentic &&
    !!chatItem &&
    shouldShowDashboardNavItem(chatItem, brandPrefs, hiddenSections, chatAgentic, canUse, ads) &&
    !(isCloud && chatItem.requiredFeature != null && !canUse(chatItem.requiredFeature))
  );
}

/**
 * The menu's groups with the items a menu shows (shouldShowDashboardNavItem),
 * a group with none left out, title and all: the sidebar's list, and the
 * preview of a role's menu in Settings › Menu access, from the same rules.
 */
export function visibleNavGroups(
  nav: readonly NavGroup[],
  brandPrefs: Record<BrandPrefKey, boolean>,
  hiddenSections: ReadonlySet<string> = new Set(),
  chatAgentic = false,
  canUse?: (feature: Feature) => boolean,
  ads = false,
): NavGroup[] {
  return nav
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        shouldShowDashboardNavItem(item, brandPrefs, hiddenSections, chatAgentic, canUse, ads),
      ),
    }))
    .filter((group) => group.items.length > 0);
}

/** Chat's menu item: its route stays /dashboard/agent. */
export const CHAT_HREF = '/dashboard/agent';

/** Chat's address with the new Chat on for the workspace (CHAT_AGENTIC, CHAT-01 item 1). */
export const CHAT_AGENTIC_HREF = '/dashboard/chat';

/**
 * Chat at the menu's foot, right above Integrations (owner, 27 Dec 2026:
 * few people found it by the icon at the top alone). Shown while that icon
 * is (showsModeSwitch); otherwise Chat is a row of the menu already.
 */
export const CHAT_FOOT_ITEM: NavItem = {
  title: 'Chat',
  href: CHAT_AGENTIC_HREF,
  icon: Sparkles,
};

/**
 * Settings › Integrations at the menu's foot, between Chat and Connect AI
 * apps. IntegrationsNavLink draws it, named by its Settings section; its icon
 * is not the section's plug, which is Connect AI apps' here.
 */
export const INTEGRATIONS_FOOT_ITEM: NavItem = {
  title: 'Integrations',
  href: '/dashboard/settings/integrations',
  icon: Blocks,
};

/**
 * Where a menu item links. With the new Chat on, Chat opens /dashboard/chat
 * (its old address would only redirect there) and is the current page on
 * every Chat route; the item keeps CHAT_HREF for its badge and menu section.
 */
export function navItemHref(item: Pick<NavItem, 'href'>, chatAgentic: boolean): string {
  return chatAgentic && item.href === CHAT_HREF ? CHAT_AGENTIC_HREF : item.href;
}

/**
 * The badge beside a menu item. Chat has its own: that it needs setting up
 * while the organization has no provider key for it (`chatSetUp`, the words
 * to show; cloud only), never with the new Chat on (`chatAgentic`), which
 * runs on the plan's AI limit without a key. The demo brand is no exception:
 * its Chat is the real one, locked as the rest of the demo. Every other item
 * keeps its own.
 */
export function dashboardNavBadge(
  item: NavItem,
  { chatAgentic = false, chatSetUp = null }: { chatAgentic?: boolean; chatSetUp?: string | null },
): string | undefined {
  if (item.href === CHAT_HREF && chatSetUp && !chatAgentic) return chatSetUp;
  return item.badge;
}
