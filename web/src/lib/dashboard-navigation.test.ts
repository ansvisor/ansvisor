import { describe, expect, it } from 'vitest';
import { Bot, LayoutDashboard, Megaphone, Target } from 'lucide-react';
import messages from '../../messages/en.json';
import { dashboardNav } from '@/config/dashboard';
import { GUIDE_NAV_ITEM } from '@/lib/guide-nav';
import {
  activeChildHref,
  CHAT_AGENTIC_HREF,
  CHAT_HREF,
  childLinkHref,
  dashboardNavBadge,
  dashboardNavLabelKeys,
  getDashboardNavGroupHint,
  getDashboardNavGroupLabel,
  getDashboardNavLabel,
  isNavItemActive,
  navItemHref,
  shouldShowDashboardNavItem,
  visibleNavChildren,
  visibleNavGroups,
} from '@/lib/dashboard-navigation';
import { CONNECT_AI_APPS_ENTRY } from '@/lib/menu-access';

const translateNav = (key: string) => `nav.${key}`;

describe('getDashboardNavLabel', () => {
  it('maps every dashboard item through an i18n key', () => {
    const titles = dashboardNav.flatMap((group) =>
      group.items.flatMap((item) => [
        item.title,
        ...(item.children ?? []).flatMap((c) => [
          c.title,
          ...(c.sectionTitle ? [c.sectionTitle] : []),
        ]),
      ]),
    );
    titles.push(GUIDE_NAV_ITEM.title);

    expect(Object.keys(dashboardNavLabelKeys).sort()).toEqual([...new Set(titles)].sort());

    for (const title of titles) {
      expect(getDashboardNavLabel(title, translateNav)).not.toBe(title);
    }
  });

  // Topics moved into Prompts as one of its views, under the suggestions;
  // /dashboard/topics redirects there.
  it('lists Topics under Prompts, after Prompt Suggestions, and not as its own item', () => {
    const items = dashboardNav.flatMap((group) => group.items);
    const prompts = items.find((item) => item.title === 'Prompts')!;
    expect(prompts.children?.map((c) => c.title)).toEqual([
      'Tracked Prompts',
      'Prompt Suggestions',
      'Topics',
      'Query Fan-outs',
    ]);
    expect(prompts.children?.[2].href).toBe('/dashboard/prompts/topics');
    expect(items.some((item) => item.href === '/dashboard/topics')).toBe(false);
  });

  // Content Editor (CE-001): Content is a group, new as a whole, its pages in
  // the order the work goes; Opportunities keeps today's route.
  it('lists Opportunities, the Plan, the Calendar, the Editor and the Library under Content', () => {
    const items = dashboardNav.flatMap((group) => group.items);
    const content = items.find((item) => item.title === 'Content')!;
    expect(content.href).toBe('/dashboard/content');
    expect(content.children).toEqual([
      { title: 'Opportunities', href: '/dashboard/content' },
      { title: 'Plan', href: '/dashboard/content/plan' },
      { title: 'Calendar', href: '/dashboard/content/calendar' },
      { title: 'Editor', href: '/dashboard/content/editor', keepsPage: true },
      { title: 'FAQs', href: '/dashboard/content/faqs' },
      { title: 'Library', href: '/dashboard/content/library' },
    ]);
  });

  it('reads each title from the nav namespace', () => {
    expect(getDashboardNavLabel('Products', translateNav)).toBe('nav.products');
    expect(getDashboardNavLabel('Product Visibility', translateNav)).toBe('nav.shopping');
  });

  it('leaves an unknown title unchanged', () => {
    expect(getDashboardNavLabel('Unknown', translateNav)).toBe('Unknown');
  });
});

describe('shouldShowDashboardNavItem', () => {
  it('has no Shopping item of its own any more: Product Visibility is under Visibility', () => {
    const items = dashboardNav.flatMap((group) => group.items);
    expect(items.some((item) => item.title === 'Shopping')).toBe(false);
    expect(items.some((item) => item.href === '/dashboard/shopping')).toBe(false);
  });

  it('hides a section off the viewer’s menu, by its route', () => {
    const content = dashboardNav
      .flatMap((group) => group.items)
      .find((item) => item.href === '/dashboard/content')!;
    const prefs = { ecommerce: true };

    expect(shouldShowDashboardNavItem(content, prefs, new Set(['content']))).toBe(false);
    expect(shouldShowDashboardNavItem(content, prefs, new Set(['audit']))).toBe(true);
  });

  it('shows Ads only with Ads on, and not when the viewer’s menu hides it', () => {
    const items = dashboardNav.flatMap((group) => group.items);
    const ads = items.find((item) => item.href === '/dashboard/ads')!;
    const traffic = items.find((item) => item.href === '/dashboard/traffic')!;
    const prefs = { ecommerce: false };
    const all = () => true;

    // Off by default, whatever else is on.
    expect(shouldShowDashboardNavItem(ads, prefs)).toBe(false);
    expect(shouldShowDashboardNavItem(ads, prefs, new Set(), true, all)).toBe(false);
    expect(shouldShowDashboardNavItem(ads, prefs, new Set(), true, all, false)).toBe(false);
    // On, with or without the new Chat; off again when the menu leaves it out.
    expect(shouldShowDashboardNavItem(ads, prefs, new Set(), false, all, true)).toBe(true);
    expect(shouldShowDashboardNavItem(ads, prefs, new Set(), true, all, true)).toBe(true);
    expect(shouldShowDashboardNavItem(ads, prefs, new Set(['ads']), true, all, true)).toBe(false);
    // Every other item stays as it is either way.
    for (const item of items.filter((i) => !i.requiresAds)) {
      for (const chatOn of [false, true]) {
        expect(shouldShowDashboardNavItem(item, prefs, new Set(), chatOn, all, true)).toBe(
          shouldShowDashboardNavItem(item, prefs, new Set(), chatOn, all, false),
        );
      }
    }
    expect(shouldShowDashboardNavItem(traffic, prefs, new Set(), false, all, true)).toBe(true);
  });
});

// Ads (ADS-01 §9 item 1, owner A1): under Analytics, after AI Referral
// Traffic, with an outlined "New" pill; only with
// ADS_ENABLED on. Nothing else on the menu moves.
describe('the Ads item', () => {
  const analytics = dashboardNav.find((group) => group.title === 'Analytics')!.items;

  it('follows AI Referral Traffic in Analytics, after Execution', () => {
    expect(analytics.map((item) => item.title)).toEqual([
      'Prompts',
      'Visibility',
      'Competitors',
      'AI Referral Traffic',
      'Ads',
      'Reports',
      'Dashboards',
    ]);
    const hrefs = dashboardNav.flatMap((group) => group.items.map((item) => item.href));
    expect(hrefs.indexOf('/dashboard/ads')).toBe(hrefs.indexOf('/dashboard/traffic') + 1);
    expect(hrefs.indexOf('/dashboard/ads')).toBeGreaterThan(
      hrefs.indexOf('/dashboard/action-center'),
    );
  });

  it('is new, behind Ads’ flag, and locked by no plan on the menu (its page shows the lock)', () => {
    const ads = analytics.find((item) => item.title === 'Ads')!;
    expect(ads).toEqual({
      title: 'Ads',
      href: '/dashboard/ads',
      icon: Megaphone,
      requiresAds: true,
      newPill: true,
    });
    expect(getDashboardNavLabel('Ads', translateNav)).toBe('nav.ads');
    expect(messages.nav.ads).toBe('Ads');
    // No other item is behind it, and only Simulation and Influencers are new too.
    const others = dashboardNav.flatMap((group) => group.items).filter((item) => item !== ads);
    expect(others.some((item) => item.requiresAds)).toBe(false);
    expect(others.filter((item) => item.newPill).map((item) => item.title)).toEqual([
      'Simulation',
      'Influencers',
    ]);
  });
});

// Brand Visibility (the owner's mockup): one page with three tabs. Mentions
// and Citations are no longer items of their own but its submenu's, each on
// the route its page always had.
describe('the Visibility group', () => {
  const analytics = dashboardNav.find((group) => group.title === 'Analytics')!.items;
  const brandVisibility = analytics.find((item) => item.title === 'Visibility')!;

  it('gathers Overview, Mentions and Citations, on their own routes', () => {
    expect(brandVisibility).toMatchObject({
      href: '/dashboard/insights',
      requiredFeature: 'basic_insights',
    });
    expect(brandVisibility.children?.map(({ title, href }) => ({ title, href }))).toEqual([
      { title: 'Overview', href: '/dashboard/insights' },
      { title: 'Mentions', href: '/dashboard/mentions' },
      { title: 'Citations', href: '/dashboard/citations' },
      { title: 'Products', href: '/dashboard/shopping' },
    ]);
    // No separate Mentions, Citations or Shopping items any more.
    expect(analytics.map((item) => item.title)).not.toContain('Mentions');
    expect(analytics.map((item) => item.title)).not.toContain('Citations');
    expect(analytics.map((item) => item.title)).not.toContain('Shopping');
  });

  it('shows Products only for a brand that sells online, on a plan with Product Visibility', () => {
    const titles = (ecommerce: boolean, plan: boolean, hidden: string[] = []) =>
      visibleNavChildren(brandVisibility, new Set(hidden), {
        brandPrefs: { ecommerce },
        canUse: (feature) => plan && feature === 'shopping_analytics',
      }).map((child) => child.title);

    const free = ['Overview', 'Mentions', 'Citations'];
    expect(titles(true, true)).toEqual([...free, 'Products']);
    // Off the menu, not locked, for any other brand or plan.
    expect(titles(false, true)).toEqual(free);
    expect(titles(true, false)).toEqual(free);
    // Its own section (menu access), as when it was an item.
    expect(titles(true, true, ['shopping'])).toEqual(free);
    // Without the gates, a gated entry is left out.
    expect(visibleNavChildren(brandVisibility).map((child) => child.title)).toEqual(free);
    expect(getDashboardNavLabel('Products', translateNav)).toBe('nav.products');
    expect(messages.nav.products).toBe('Products');
  });

  it('keeps Visibility on a menu with only Products left on it', () => {
    const hidden = new Set(['insights', 'mentions', 'citations']);
    const canUse = () => true;
    expect(
      shouldShowDashboardNavItem(brandVisibility, { ecommerce: true }, hidden, false, canUse),
    ).toBe(true);
    expect(
      shouldShowDashboardNavItem(brandVisibility, { ecommerce: false }, hidden, false, canUse),
    ).toBe(false);
  });

  it('reads its label from nav.insights, "Visibility", and its tabs’ from nav', () => {
    expect(getDashboardNavLabel('Visibility', translateNav)).toBe('nav.insights');
    expect(messages.nav.insights).toBe('Visibility');
    expect(getDashboardNavLabel('Overview', translateNav)).toBe('nav.overview');
    expect(messages.nav.overview).toBe('Overview');
    expect(messages.nav.mentions).toBe('Mentions');
    expect(messages.nav.citations).toBe('Citations');
  });

  it('is the current page on each of its tabs, and its tab the current entry', () => {
    for (const path of [
      '/dashboard/insights',
      '/dashboard/mentions',
      '/dashboard/citations',
      '/dashboard/shopping',
    ]) {
      expect(isNavItemActive(brandVisibility, path)).toBe(true);
    }
    expect(isNavItemActive(brandVisibility, '/dashboard/prompts/tracked')).toBe(false);
    expect(activeChildHref(brandVisibility.children!, '/dashboard/mentions')).toBe(
      '/dashboard/mentions',
    );
    // Lost prompts, off the menu (owner, 2026-12-21), sits under Overview's tab.
    expect(activeChildHref(brandVisibility.children!, '/dashboard/insights/lost')).toBe(
      '/dashboard/insights',
    );
    expect(activeChildHref(brandVisibility.children!, '/dashboard/citations')).toBe(
      '/dashboard/citations',
    );
    // A result's page and a cited URL's sit under their tab.
    expect(activeChildHref(brandVisibility.children!, '/dashboard/insights/r1')).toBe(
      '/dashboard/insights',
    );
    expect(activeChildHref(brandVisibility.children!, '/dashboard/citations/url')).toBe(
      '/dashboard/citations',
    );
  });

  it('shows the tabs the viewer’s menu keeps, and goes only when all three are off it', () => {
    const prefs = { ecommerce: false };
    const titles = (hidden: string[]) =>
      visibleNavChildren(brandVisibility, new Set(hidden)).map((child) => child.title);

    expect(titles([])).toEqual(['Overview', 'Mentions', 'Citations']);
    expect(titles(['mentions'])).toEqual(['Overview', 'Citations']);
    expect(titles(['insights', 'mentions'])).toEqual(['Citations']);
    expect(shouldShowDashboardNavItem(brandVisibility, prefs, new Set(['insights']))).toBe(true);
    expect(
      shouldShowDashboardNavItem(brandVisibility, prefs, new Set(['insights', 'mentions'])),
    ).toBe(true);
    expect(
      shouldShowDashboardNavItem(
        brandVisibility,
        prefs,
        new Set(['insights', 'mentions', 'citations']),
      ),
    ).toBe(false);
  });
});

// Off the menu since #506 (only Brand Visibility's Leaderboard and Getting
// started opened it), back on it under Brand Visibility, then under Reports;
// back in Analytics, right after Visibility (the owner's mockup, 2026-11-17),
// as it is again with Prompts first (owner, 2026-12-29).
describe('the Competitors item', () => {
  const analytics = dashboardNav.find((group) => group.title === 'Analytics')!.items;
  const execution = dashboardNav.find((group) => group.title === 'Execution')!.items;
  const index = (title: string) => analytics.findIndex((item) => item.title === title);

  it('sits right after Visibility in Analytics, gated by competitor tracking, with no badge', () => {
    expect(index('Competitors')).toBe(index('Visibility') + 1);
    expect(execution.map((item) => item.title)).not.toContain('Competitors');
    const item = analytics[index('Competitors')];
    expect(item).toMatchObject({
      href: '/dashboard/competitors',
      requiredFeature: 'competitor_tracking',
    });
    expect(item.badge).toBeUndefined();
    expect(item.children).toBeUndefined();
  });

  it('puts Prompts first, right above Visibility (owner, 2026-12-29)', () => {
    expect(index('Prompts')).toBe(0);
    expect(index('Visibility')).toBe(1);
  });

  it('reads Competitors from the nav namespace', () => {
    expect(getDashboardNavLabel('Competitors', translateNav)).toBe('nav.competitors');
    expect(messages.nav.competitors).toBe('Competitors');
  });
});

describe('the sidebar groups', () => {
  it('leaves the brands page to the brand switcher', () => {
    const hrefs = dashboardNav.flatMap((group) => group.items.map((item) => item.href));
    expect(hrefs).not.toContain('/dashboard/brands');
  });

  it('translates every group title', () => {
    for (const group of dashboardNav) {
      if (group.title) {
        expect(getDashboardNavGroupLabel(group.title, translateNav)).not.toBe(group.title);
      }
    }
  });
});

describe('activeChildHref', () => {
  const content = [
    { title: 'Opportunities', href: '/dashboard/content' },
    { title: 'Library', href: '/dashboard/content/library' },
  ];

  it('marks only the Library on the Library, though its route starts with Opportunities’', () => {
    expect(activeChildHref(content, '/dashboard/content/library')).toBe(
      '/dashboard/content/library',
    );
  });

  it('marks the Editor while a draft is open in it', () => {
    const items = dashboardNav.flatMap((group) => group.items);
    const children = items.find((item) => item.title === 'Content')!.children!;
    expect(activeChildHref(children, '/dashboard/content/editor/d1')).toBe(
      '/dashboard/content/editor',
    );
    expect(activeChildHref(children, '/dashboard/content/library')).toBe(
      '/dashboard/content/library',
    );
    expect(activeChildHref(children, '/dashboard/content/3f2a')).toBe('/dashboard/content');
    expect(activeChildHref(children, '/dashboard/content/plan')).toBe('/dashboard/content/plan');
  });

  it('keeps an opportunity’s own page under Opportunities', () => {
    expect(activeChildHref(content, '/dashboard/content')).toBe('/dashboard/content');
    expect(activeChildHref(content, '/dashboard/content/3f2a')).toBe('/dashboard/content');
  });

  it('counts a view’s own pages, and nothing else', () => {
    const prompts = [{ title: 'Topics', href: '/dashboard/prompts/topics' }];
    expect(activeChildHref(prompts, '/dashboard/prompts/topics/t1')).toBe(
      '/dashboard/prompts/topics',
    );
    expect(activeChildHref(prompts, '/dashboard/prompts/topicsx')).toBeNull();
    expect(activeChildHref(content, '/dashboard/audit')).toBeNull();
  });

  it('marks Site Audit’s tab by the address’s query: Overview plain', () => {
    const items = dashboardNav.flatMap((group) => group.items);
    const children = items.find((item) => item.title === 'Site Audit')!.children!;
    expect(activeChildHref(children, '/dashboard/audit')).toBe('/dashboard/audit');
    expect(activeChildHref(children, '/dashboard/audit', 'tab=pages&view=board')).toBe(
      '/dashboard/audit?tab=pages',
    );
    expect(activeChildHref(children, '/dashboard/audit', 'tab=issues')).toBe(
      '/dashboard/audit?tab=issues',
    );
    // Issues' old address.
    expect(activeChildHref(children, '/dashboard/audit', 'tab=opportunities')).toBe(
      '/dashboard/audit?tab=issues',
    );
    expect(activeChildHref(children, '/dashboard/content', 'tab=pages')).toBeNull();
  });
});

describe('childLinkHref', () => {
  const children = dashboardNav
    .flatMap((group) => group.items)
    .find((item) => item.title === 'Content')!.children!;
  const editor = children.find((c) => c.title === 'Editor')!;
  const library = children.find((c) => c.title === 'Library')!;

  it('keeps the Editor on the draft open, so clicking it doesn’t open it again', () => {
    expect(childLinkHref(editor, '/dashboard/content/editor/d1')).toBe(
      '/dashboard/content/editor/d1',
    );
    expect(childLinkHref(editor, '/dashboard/content/library')).toBe('/dashboard/content/editor');
  });

  it('links any other entry to its own route', () => {
    expect(childLinkHref(library, '/dashboard/content/library')).toBe('/dashboard/content/library');
    const topics = { title: 'Topics', href: '/dashboard/prompts/topics' };
    expect(childLinkHref(topics, '/dashboard/prompts/topics/t1')).toBe('/dashboard/prompts/topics');
  });
});

describe('dashboardNavBadge', () => {
  const items = dashboardNav.flatMap((group) => group.items);
  const chat = items.find((item) => item.title === 'Chat')!;
  const actionCenter = items.find((item) => item.title === 'Action Center')!;

  it('asks to set Chat up without a provider key, in words from en.json, else shows its own', () => {
    expect(messages.nav.chatSetUp).toBe('Set up');
    expect(dashboardNavBadge(chat, { chatSetUp: messages.nav.chatSetUp })).toBe('Set up');
    expect(dashboardNavBadge(chat, {})).toBe(chat.badge);
  });

  // The new Chat (CHAT_AGENTIC) runs on the plan's AI limit without a key:
  // there is nothing to set up.
  it('never asks to set Chat up with the new Chat on', () => {
    expect(dashboardNavBadge(chat, { chatAgentic: true, chatSetUp: 'Set up' })).toBe(chat.badge);
  });

  it("keeps every other item's own badge", () => {
    expect(dashboardNavBadge({ ...actionCenter, badge: 'Beta' }, { chatSetUp: 'Set up' })).toBe(
      'Beta',
    );
    expect(dashboardNavBadge(actionCenter, { chatSetUp: 'Set up' })).toBeUndefined();
  });

  // The demo brand's Chat is the real one, locked as the rest of the demo:
  // it no longer says it comes next week.
  it('has no words left for a Chat that comes next week', () => {
    expect('chat' in messages.demo).toBe(false);
  });

  it('marks nothing in the menu as New', () => {
    const badges = dashboardNav.flatMap((group) =>
      group.items.flatMap((item) => [item.badge, ...(item.children ?? []).map((c) => c.badge)]),
    );
    expect(badges.filter(Boolean)).toEqual([]);
  });
});

describe('navItemHref', () => {
  const chat = { href: CHAT_HREF };
  it('keeps Chat on its old address while the new Chat is off', () => {
    expect(navItemHref(chat, false)).toBe('/dashboard/agent');
  });
  it('opens /dashboard/chat with the new Chat on, and leaves every other item alone', () => {
    expect(navItemHref(chat, true)).toBe(CHAT_AGENTIC_HREF);
    expect(navItemHref({ href: '/dashboard/action-center' }, true)).toBe(
      '/dashboard/action-center',
    );
    expect(navItemHref({ href: '/dashboard/agents' }, true)).toBe('/dashboard/agents');
  });
});

/**
 * The simplified menu (SIMPLE_NAV), while it is built: the owner's menu of
 * 2026-11-11, every item but the Action Center reused from dashboardNav,
 * execution before analytics since 2026-12-29.
 */
describe('the simplified menu', () => {
  // The Action Center: first in Execution (the owner's mockup, 2026-11-17).
  const actionCenter = dashboardNav[1].items[0];
  const tabs = actionCenter.children ?? [];

  it('runs Chat, EXECUTION with the Action Center first, then ANALYTICS', () => {
    expect(dashboardNav.map((group) => group.title ?? null)).toEqual([
      null,
      'Execution',
      'Analytics',
    ]);
    expect(dashboardNav.map((group) => group.items.map((item) => item.href))).toEqual([
      ['/dashboard/agent'],
      [
        '/dashboard/action-center',
        '/dashboard/simulation',
        '/dashboard/content',
        '/dashboard/influencers',
        '/dashboard/audit',
      ],
      [
        '/dashboard/prompts',
        '/dashboard/insights',
        '/dashboard/competitors',
        '/dashboard/traffic',
        '/dashboard/ads',
        '/dashboard/reports',
        '/dashboard/dashboards',
      ],
    ]);
  });

  it('opens the Action Center on Actions, Signals and Agents', () => {
    expect(actionCenter).toMatchObject({ title: 'Action Center', icon: Target });
    expect(actionCenter.requiredFeature).toBeUndefined();
    expect(tabs.map((tab) => [tab.title, tab.href])).toEqual([
      ['Actions', '/dashboard/action-center/today'],
      ['Signals', '/dashboard/action-center/signals'],
      ['Agents', '/dashboard/agents'],
    ]);
    // Agent Center, moved in at its own address, gated as it was.
    expect(tabs[2]).toEqual({
      title: 'Agents',
      href: '/dashboard/agents',
      icon: Bot,
      sectionTitle: 'Agents · in Action Center',
      requiredFeature: 'ai_agent',
      requiresChatAgentic: true,
    });
    const hrefs = dashboardNav.flatMap((group) => group.items.map((item) => item.href));
    expect(hrefs).not.toContain('/dashboard/agents');
  });

  it('reuses every other item as it is, Ads with its flag and New pill', () => {
    const classic = dashboardNav.flatMap((group) => group.items);
    for (const item of dashboardNav.flatMap((group) => group.items)) {
      if (item.href === '/dashboard/action-center') continue;
      expect(classic).toContain(item);
    }
    const ads = dashboardNav[2].items.find((item) => item.href === '/dashboard/ads')!;
    expect(ads).toMatchObject({ href: '/dashboard/ads', requiresAds: true, newPill: true });
  });

  it('shows Agents only with the new Chat on, a plan with agents and its section on the menu', () => {
    const shown = (gates: { chatAgentic?: boolean; agents?: boolean }, hidden: string[] = []) =>
      visibleNavChildren(actionCenter, new Set(hidden), {
        brandPrefs: { ecommerce: false },
        canUse: (feature) => feature !== 'ai_agent' || gates.agents !== false,
        chatAgentic: gates.chatAgentic,
      }).map((child) => child.title);
    expect(shown({ chatAgentic: true })).toEqual(['Actions', 'Signals', 'Agents']);
    expect(shown({ chatAgentic: false })).toEqual(['Actions', 'Signals']);
    expect(shown({ chatAgentic: true, agents: false })).toEqual(['Actions', 'Signals']);
    expect(shown({ chatAgentic: true }, ['agents'])).toEqual(['Actions', 'Signals']);
    // Without gates (no plan to go by), an entry for some plans only is left out.
    expect(visibleNavChildren(actionCenter).map((child) => child.title)).not.toContain('Agents');
  });

  it('keeps the Action Center on every menu: its tabs are its own section', () => {
    expect(
      shouldShowDashboardNavItem(
        actionCenter,
        { ecommerce: false },
        new Set(['agents']),
        false,
        () => true,
      ),
    ).toBe(true);
  });

  it('is current on the Action Center’s pages and on Agents’', () => {
    expect(isNavItemActive(actionCenter, '/dashboard/action-center/today')).toBe(true);
    expect(isNavItemActive(actionCenter, '/dashboard/agents/abc')).toBe(true);
    expect(activeChildHref(tabs, '/dashboard/agents/abc/edit')).toBe('/dashboard/agents');
    // Playbook and All are Actions' other views, and KPIs opens from its Summary.
    for (const page of ['today', 'playbook', 'actions', 'actions/abc', 'kpis'])
      expect(activeChildHref(tabs, `/dashboard/action-center/${page}`)).toBe(
        '/dashboard/action-center/today',
      );
    expect(isNavItemActive(actionCenter, '/dashboard/action-center/kpis')).toBe(true);
    expect(activeChildHref(tabs, '/dashboard/action-center/review')).toBeNull();
    expect(isNavItemActive(actionCenter, '/dashboard/agent')).toBe(false);
  });

  it('names its tabs, ANALYTICS and EXECUTION from the nav namespace', () => {
    for (const title of ['Actions', 'Signals', 'Agents']) {
      const key = dashboardNavLabelKeys[title];
      expect(messages.nav[key as keyof typeof messages.nav]).toBe(title);
    }
    expect(getDashboardNavGroupLabel('Analytics', translateNav)).toBe('nav.analytics');
    expect(messages.nav.analytics).toBe('Analytics & Data');
    expect(getDashboardNavGroupLabel('Execution', translateNav)).toBe('nav.execution');
    expect(messages.nav.execution).toBe('Execution');
    // The line under each title, and none for a group without one.
    expect(getDashboardNavGroupHint('Analytics', translateNav)).toBe('nav.analyticsHint');
    expect(messages.nav.analyticsHint).toBe('Track · measure · discover');
    expect(getDashboardNavGroupHint('Execution', translateNav)).toBe('nav.executionHint');
    expect(messages.nav.executionHint).toBe('Act · improve · win');
    expect(getDashboardNavGroupHint('More', translateNav)).toBeNull();
    // "More" is no group any more.
    expect(getDashboardNavGroupLabel('More', translateNav)).toBe('More');
    expect('more' in messages.nav).toBe(false);
  });
});

// What a menu shows, group by group: the sidebar's list and the preview of a
// role's menu in Settings › Menu access come from this one function.
describe('visibleNavGroups', () => {
  const prefs = { ecommerce: false };
  const all = () => true;
  const items = (hidden: string[]) =>
    visibleNavGroups(dashboardNav, prefs, new Set(hidden), true, all, false).map((group) => [
      group.title ?? '',
      group.items.map((item) => item.title),
    ]);

  it('keeps each item shouldShowDashboardNavItem keeps, in the menu’s order', () => {
    const shown = visibleNavGroups(dashboardNav, prefs, new Set(['content']), true, all, false);
    const expected = dashboardNav
      .flatMap((group) => group.items)
      .filter((item) => shouldShowDashboardNavItem(item, prefs, new Set(['content']), true, all));
    expect(shown.flatMap((group) => group.items)).toEqual(expected);
    expect(items(['content'])[1]).toEqual([
      'Execution',
      ['Action Center', 'Simulation', 'Influencers', 'Site Audit'],
    ]);
  });

  it('drops a group whose items are all off, title and all', () => {
    expect(items(['agent']).map(([title]) => title)).toEqual(['Execution', 'Analytics']);
  });
});

// The owner's request of 2027-01-01: one word on the menu, right after the Action Center.
describe('the Simulation item', () => {
  it('stands between the Action Center and Content, under its short name everywhere', () => {
    const execution = dashboardNav.find((group) => group.title === 'Execution')!.items;
    expect(execution.slice(0, 3).map((item) => item.title)).toEqual([
      'Action Center',
      'Simulation',
      'Content',
    ]);
    expect(getDashboardNavLabel('Simulation', translateNav)).toBe('nav.simulation');
    expect(messages.nav.simulation).toBe('Simulation');
    expect(messages.chatAccess.capabilities.areaNames.simulation).toBe(messages.nav.simulation);
    // Its page has room for the full name.
    expect(messages.simulation.title).toBe('Customer Simulation');
  });
});

describe('the Connect AI apps line', () => {
  it('is named from the nav namespace where the menu’s sections are listed', () => {
    expect(getDashboardNavLabel(CONNECT_AI_APPS_ENTRY.title, translateNav)).toBe(
      'nav.connectAiAppsSection',
    );
    expect(messages.nav.connectAiAppsSection).toBe('Connect AI apps (MCP)');
  });
});

// Dashboards (#3643): a brand's own views, closing Analytics after Reports; on every plan.
describe('the Dashboards item', () => {
  const analytics = dashboardNav.find((group) => group.title === 'Analytics')!.items;

  it('sits under Reports, last of Analytics, on every plan, with its own label', () => {
    expect(analytics.at(-2)?.title).toBe('Reports');
    expect(analytics.at(-1)).toEqual({
      title: 'Dashboards',
      href: '/dashboard/dashboards',
      icon: LayoutDashboard,
    });
    expect(getDashboardNavLabel('Dashboards', translateNav)).toBe('nav.dashboards');
    expect(messages.nav.dashboards).toBe('Dashboards');
  });
});
