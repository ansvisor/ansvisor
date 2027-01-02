import type { ComponentType } from 'react';
import { Briefcase, ListChecks, Plug, Settings, Users } from 'lucide-react';
import type { NavChild, NavGroup, NavItem } from '@/config/dashboard';
import type { Feature } from '@/config/plans';
import type { PaletteGates } from '@/lib/command-palette';
import {
  CHAT_HREF,
  navItemHref,
  visibleNavChildren,
  visibleNavGroups,
} from '@/lib/dashboard-navigation';
import { PORTFOLIO_PATH } from '@/lib/portfolio';

/**
 * The Guide (the owner, 27 Dec 2026): one page that says what every part of
 * the product is for, in the order of the menu, tab by tab. It lists only
 * what the person's own menu has, from the sidebar's rules, so it never sends
 * someone to a page they can't find. The texts are `guide.*` in the messages;
 * the tabs' names are the ones their own pages use.
 */

export type GuideAreaId =
  | 'setup'
  | 'team'
  | 'chat'
  | 'portfolio'
  | 'insights'
  | 'simulation'
  | 'prompts'
  | 'competitors'
  | 'traffic'
  | 'ads'
  | 'dashboards'
  | 'action-center'
  | 'content'
  | 'influencers'
  | 'audit'
  | 'reports'
  | 'mcp'
  | 'settings';

/** One line of an area's table. */
export interface GuideRow {
  /** Its texts: `guide.rows.{id}.see` and `.do`. */
  id: string;
  /** Its name: a full key of the messages. */
  label: string;
  /** Where Open goes; none for what has no address of its own. */
  href?: string;
  /** The other pages it is on, by path: its views and what is under it. */
  pages?: readonly string[];
  /** What the plan must have for it; without it, the row says so and has no link. */
  feature?: Feature;
}

export interface GuideArea {
  id: GuideAreaId;
  /** Its name: a full key of the messages. */
  label: string;
  /** The menu heading it is under: a key of `nav`, null for none. */
  group: 'analytics' | 'execution' | 'more' | null;
  icon: ComponentType<{ className?: string }>;
  /** Null for MCP, which opens a window rather than a page, and for the setup lists, read here. */
  href: string | null;
  rows: GuideRow[];
  /** Its guide on the documentation site. */
  docs?: string;
}

export interface GuideGates extends Omit<PaletteGates, 'isCloud'> {
  /** Two brands or more: Portfolio is on the menu. */
  portfolio: boolean;
  /** The MCP button is on the menu (menu access). */
  mcp: boolean;
  /** The Settings sections the person has, by id. */
  settings: ReadonlySet<string>;
}

const chatRows = (agentic: boolean): GuideRow[] =>
  agentic
    ? [
        { id: 'home', label: 'chatShell.menu.home', href: '/dashboard/chat' },
        { id: 'panel', label: 'guide.panel' },
        { id: 'inbox', label: 'chatShell.menu.inbox', href: '/dashboard/chat/inbox' },
        { id: 'skills', label: 'chatShell.menu.skills', href: '/dashboard/chat/skills' },
        { id: 'agents', label: 'nav.agents', href: '/dashboard/agents', feature: 'ai_agent' },
        { id: 'files', label: 'chatShell.menu.files', href: '/dashboard/chat/files' },
        { id: 'jobs', label: 'chatShell.menu.scheduled', href: '/dashboard/chat/scheduled' },
        {
          id: 'chatSettings',
          label: 'chatShell.menu.settings',
          href: '/dashboard/chat/settings',
          pages: ['activity', 'capabilities', 'policy'].map((page) => `/dashboard/chat/${page}`),
        },
      ]
    : [{ id: 'home', label: 'nav.chat', href: CHAT_HREF }];

/** The areas whose rows aren't their menu entries: they have none, or have tabs instead. */
const OWN_ROWS: Partial<Record<GuideAreaId, GuideRow[]>> = {
  competitors: [
    { id: 'nextGoal', label: 'guide.nextGoal', pages: ['/dashboard/competitors'] },
    { id: 'headToHead', label: 'guide.headToHead', pages: ['/dashboard/competitors'] },
  ],
  traffic: [
    { id: 'tOverview', label: 'traffic.tabs.overview', href: '/dashboard/traffic' },
    { id: 'tPages', label: 'traffic.tabs.pages', href: '/dashboard/traffic?tab=pages' },
    {
      id: 'tLedger',
      label: 'traffic.tabs.conversions',
      href: '/dashboard/traffic?tab=conversions',
    },
    { id: 'tGoogle', label: 'traffic.tabs.google', href: '/dashboard/traffic?tab=google' },
    { id: 'tBots', label: 'traffic.tabs.bots', href: '/dashboard/traffic?tab=bots' },
    { id: 'tVisits', label: 'traffic.tabs.visits', href: '/dashboard/traffic?tab=visits' },
  ],
  simulation: [
    { id: 'simSetup', label: 'simulation.tabs.setup', href: '/dashboard/simulation' },
    { id: 'simResults', label: 'simulation.tabs.results', href: '/dashboard/simulation' },
    { id: 'simMap', label: 'simulation.tabs.map', href: '/dashboard/simulation' },
  ],
  influencers: [
    { id: 'infDiscover', label: 'creators.views.discover', href: '/dashboard/influencers' },
    {
      id: 'infFollowing',
      label: 'creators.views.following',
      href: '/dashboard/influencers?tab=following',
    },
    {
      id: 'infContact',
      label: 'creators.views.contact',
      href: '/dashboard/influencers?tab=contact',
    },
    {
      id: 'infResults',
      label: 'creators.views.results',
      href: '/dashboard/influencers?tab=results',
    },
  ],
  ads: [
    { id: 'adsOverview', label: 'ads.tabs.ov', href: '/dashboard/ads' },
    { id: 'adsIdeas', label: 'ads.tabs.op', href: '/dashboard/ads#op' },
    { id: 'adsCampaigns', label: 'ads.tabs.cmp', href: '/dashboard/ads#cmp' },
    { id: 'adsAccounts', label: 'ads.tabs.con', href: '/dashboard/ads#con' },
  ],
  dashboards: [{ id: 'dashboards', label: 'nav.dashboards', href: '/dashboard/dashboards' }],
  reports: [
    { id: 'generated', label: 'reports.tabs.generated', href: '/dashboard/reports' },
    { id: 'scheduled', label: 'reports.tabs.scheduled', href: '/dashboard/reports?tab=scheduled' },
  ],
};

/** An area's page in the menu, by address: its texts, and its name in `nav`. */
const PAGE_ROWS: Record<string, Pick<GuideRow, 'id' | 'label' | 'pages'>> = {
  '/dashboard/insights': { id: 'overview', label: 'nav.overview' },
  '/dashboard/mentions': { id: 'mentions', label: 'nav.mentions' },
  '/dashboard/citations': { id: 'citations', label: 'nav.citations' },
  '/dashboard/shopping': { id: 'products', label: 'nav.products' },
  '/dashboard/prompts/tracked': { id: 'tracked', label: 'prompts.header.view.tracked' },
  '/dashboard/prompts/suggestions': { id: 'suggestions', label: 'prompts.header.view.suggestions' },
  '/dashboard/prompts/topics': { id: 'topics', label: 'nav.topics' },
  '/dashboard/prompts/fan-outs': { id: 'fanouts', label: 'nav.queryFanouts' },
  '/dashboard/action-center/today': {
    id: 'actions',
    label: 'nav.actions',
    pages: ['/dashboard/action-center/actions', '/dashboard/action-center/playbook'],
  },
  '/dashboard/action-center/signals': { id: 'signals', label: 'nav.signals' },
  '/dashboard/agents': { id: 'agents', label: 'nav.agents' },
  '/dashboard/content': { id: 'opportunities', label: 'nav.contentOpportunities' },
  '/dashboard/content/plan': { id: 'plan', label: 'nav.contentPlan' },
  '/dashboard/content/calendar': { id: 'calendar', label: 'nav.contentCalendar' },
  '/dashboard/content/editor': { id: 'editor', label: 'nav.contentEditor' },
  '/dashboard/content/faqs': { id: 'faqs', label: 'nav.contentFaqs' },
  '/dashboard/content/library': { id: 'library', label: 'nav.contentLibrary' },
  '/dashboard/audit': { id: 'aOverview', label: 'nav.overview' },
  '/dashboard/audit?tab=pages': { id: 'aPages', label: 'nav.auditPages' },
  '/dashboard/audit?tab=issues': { id: 'aIssues', label: 'nav.auditIssues' },
};

/** "Recommended setup", first in the list for those who can connect things (lib/guide-setup.ts). */
export const GUIDE_SETUP_AREA: GuideArea = {
  id: 'setup',
  label: 'guide.setup.title',
  group: null,
  icon: ListChecks,
  href: null,
  rows: [],
};

/** "For your team", under it, for Admins (lib/guide-setup.ts). */
export const GUIDE_TEAM_AREA: GuideArea = {
  id: 'team',
  label: 'guide.team.title',
  group: null,
  icon: Users,
  href: null,
  rows: [],
};

/** The menu's areas the Guide explains, by address. */
const AREAS: Record<string, { id: GuideAreaId; label: string; docs?: string }> = {
  [CHAT_HREF]: { id: 'chat', label: 'nav.chat', docs: 'chat' },
  '/dashboard/insights': {
    id: 'insights',
    label: 'nav.insights',
    docs: 'answer-engine-insights',
  },
  '/dashboard/prompts': { id: 'prompts', label: 'nav.prompts', docs: 'prompts' },
  '/dashboard/simulation': { id: 'simulation', label: 'nav.simulation' },
  '/dashboard/competitors': { id: 'competitors', label: 'nav.competitors', docs: 'competitors' },
  '/dashboard/traffic': { id: 'traffic', label: 'nav.traffic', docs: 'ai-traffic-analytics' },
  '/dashboard/ads': { id: 'ads', label: 'nav.ads' },
  '/dashboard/dashboards': { id: 'dashboards', label: 'nav.dashboards' },
  '/dashboard/action-center': {
    id: 'action-center',
    label: 'nav.actionCenter',
    docs: 'action-center',
  },
  '/dashboard/content': { id: 'content', label: 'nav.content', docs: 'content-editor' },
  '/dashboard/influencers': { id: 'influencers', label: 'nav.influencers' },
  '/dashboard/audit': { id: 'audit', label: 'nav.audit', docs: 'site-audit' },
  '/dashboard/reports': { id: 'reports', label: 'nav.reports', docs: 'reports' },
};

/** Settings, short and last: the sections most teams need, in this order. */
const SETTINGS_ROWS: (GuideRow & { section: string })[] = [
  { id: 'sBrands', section: 'brands', label: 'settings.brandsSection.title' },
  { id: 'sIntegrations', section: 'integrations', label: 'settings.integrations' },
  { id: 'sTeam', section: 'team', label: 'settings.team' },
  { id: 'sTeam', section: 'roles-access', label: 'settings.nav.rolesAccess' },
  {
    id: 'sRoles',
    section: 'roles-access',
    label: 'settings.teamViews.roles',
    href: '/dashboard/settings/roles-access?view=roles',
  },
  { id: 'sMenu', section: 'menu-access', label: 'settings.menuAccess.title' },
  { id: 'sNotifications', section: 'notifications', label: 'settings.notifications' },
  { id: 'sBilling', section: 'billing', label: 'settings.nav.billing' },
  { id: 'sApi', section: 'api-keys', label: 'settings.apiKeys', feature: 'api_access' },
];

/** The Settings sections with a line of their own: the rest go under "And more". */
export const GUIDE_SETTINGS_SECTIONS: ReadonlySet<string> = new Set(
  SETTINGS_ROWS.map((row) => row.section),
);

const settingsHref = (section: string) => `/dashboard/settings/${section}`;

function rowsOf(item: NavItem, id: GuideAreaId, children: NavChild[], agentic: boolean) {
  if (id === 'chat') return chatRows(agentic);
  return (
    OWN_ROWS[id] ??
    children.flatMap((child) => {
      const row = PAGE_ROWS[child.href];
      return row ? [{ ...row, href: child.href }] : [];
    })
  );
}

/**
 * The areas the Guide lists for a person: Portfolio, then their menu's items
 * in its order, then what is at the menu's foot (Chat above MCP), and Settings
 * last. An extension's own item isn't among them: the Guide has no words for it.
 */
export function guideAreas(nav: readonly NavGroup[], gates: GuideGates): GuideArea[] {
  const { brandPrefs, hiddenSections, chatAgentic, canUse, ads } = gates;
  const areas: GuideArea[] = [];
  let chat: GuideArea | null = null;
  for (const group of visibleNavGroups(nav, brandPrefs, hiddenSections, chatAgentic, canUse, ads)) {
    for (const item of group.items) {
      const area = AREAS[item.href];
      if (!area || item.disabled) continue;
      const children = visibleNavChildren(item, hiddenSections, {
        brandPrefs,
        canUse,
        chatAgentic,
      });
      const entry: GuideArea = {
        ...area,
        group:
          group.title === 'Analytics'
            ? 'analytics'
            : group.title === 'Execution'
              ? 'execution'
              : null,
        icon: item.icon,
        href: navItemHref(item, chatAgentic),
        rows: rowsOf(item, area.id, children, chatAgentic),
      };
      if (area.id === 'chat') chat = { ...entry, group: 'more' };
      else areas.push(entry);
    }
  }
  if (gates.portfolio) {
    areas.unshift({
      id: 'portfolio',
      label: 'brands.portfolio.title',
      group: null,
      icon: Briefcase,
      href: PORTFOLIO_PATH,
      rows: [{ id: 'portfolio', label: 'brands.portfolio.title', href: PORTFOLIO_PATH }],
    });
  }
  if (chat) areas.push(chat);
  if (gates.mcp) {
    areas.push({
      id: 'mcp',
      label: 'connectAiApps.menuLabel',
      group: 'more',
      icon: Plug,
      href: null,
      rows: [{ id: 'mcp', label: 'connectAiApps.title', feature: 'api_access' }],
      docs: 'mcp-server',
    });
  }
  const settingsRows: GuideRow[] = SETTINGS_ROWS.filter((row) =>
    gates.settings.has(row.section),
  ).map(({ section, ...row }) => ({ ...row, href: row.href ?? settingsHref(section) }));
  // White label has no line here, but a report's logo is set on it.
  if (settingsRows[0] && gates.settings.has('white-label')) {
    settingsRows[0].pages = [settingsHref('white-label')];
  }
  if (settingsRows.length > 0) {
    areas.push({
      id: 'settings',
      label: 'nav.settings',
      group: 'more',
      icon: Settings,
      href: settingsRows[0].href ?? null,
      rows: settingsRows,
      docs: gates.settings.has('menu-access') ? 'menu-access' : undefined,
    });
  }
  return areas;
}

/** Where a tab's page is: its area, with both names, for the picture of it in the tab's clips. */
export interface GuidePlace {
  area: GuideAreaId;
  areaLabel: string;
  label: string;
}

const areaOf = (href: string): string =>
  Object.keys(AREAS).find((each) => href.startsWith(each)) ?? '/dashboard/insights';

/** Every tab's place, by the id of its row, whatever the person's menu has. */
export const GUIDE_PLACES: Readonly<Record<string, GuidePlace>> = Object.fromEntries([
  ...Object.entries(PAGE_ROWS).map(([href, { id, label }]) => {
    const area = AREAS[areaOf(href)];
    return [id, { area: area.id, areaLabel: area.label, label }];
  }),
  ...Object.values(AREAS).flatMap(({ id: area, label: areaLabel }) =>
    (area === 'chat' ? chatRows(true) : (OWN_ROWS[area] ?? [])).map(({ id, label }) => [
      id,
      { area, areaLabel, label },
    ]),
  ),
  ...SETTINGS_ROWS.map(({ id, label }) => [
    id,
    { area: 'settings', areaLabel: 'nav.settings', label },
  ]),
  [
    'portfolio',
    { area: 'portfolio', areaLabel: 'brands.portfolio.title', label: 'brands.portfolio.title' },
  ],
  ['mcp', { area: 'mcp', areaLabel: 'connectAiApps.menuLabel', label: 'connectAiApps.menuLabel' }],
]) as Record<string, GuidePlace>;
