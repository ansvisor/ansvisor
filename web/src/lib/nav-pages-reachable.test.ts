import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dashboardNav, type NavItem } from '@/config/dashboard';
import { PROMPTS_SECTIONS, sectionFor } from '@/lib/prompts-routes';
import { BRAND_VISIBILITY_TABS } from '@/lib/brand-visibility';
import { ACTION_CENTER_TABS } from '@/lib/action-center/tabs';

/**
 * The left menu has one line per area: an area's pages (its `children` in
 * config/dashboard.ts) are reached only from the tabs on its own page. This
 * guard fails when a page on an area's list has no tab that reaches it, or
 * when a new area with pages has no page tabs at all, so no page is left
 * with no way in.
 */

const DASHBOARD = join(__dirname, '../app/[locale]/(dashboard)/dashboard');
const read = (path: string) => (existsSync(path) ? readFileSync(path, 'utf8') : '');

/** Where an area's page tabs come from, and the addresses they reach. */
interface TabSource {
  name: string;
  reachable: (item: NavItem) => string[];
}

/** The Content layout: SectionTabs over each of Content's pages. */
const CONTENT_LAYOUT = join(DASHBOARD, 'content/layout.tsx');

/**
 * Whether the area's own layout draws SectionTabs for it. SectionTabs reads
 * the area's list from the menu's config, so every page on it is a tab.
 */
function drawsSectionTabs(layout: string, section: string) {
  const source = read(layout);
  return (
    source.includes("from '@/components/layout/section-tabs'") &&
    source.includes(`<SectionTabs section="${section}"`)
  );
}

/** Each area with pages, by its address, and its page tabs. */
const TAB_SOURCES: Record<string, TabSource> = {
  // The Prompts page's tabs (All, Topics, Fan-outs, Insights) and its
  // Tracked / Suggestions switch: each pair keeps the address on
  // sectionFor(tab, view). A section counts once the page draws its tab and
  // the pair leads to it.
  '/dashboard/prompts': {
    name: 'the Prompts page’s tabs (PROMPTS_SECTIONS)',
    reachable: () => {
      const page = read(join(DASHBOARD, 'prompts/page.tsx'));
      return PROMPTS_SECTIONS.filter(
        ({ href, tab, view }) =>
          page.includes(`<TabsTrigger value="${tab}"`) && sectionFor(tab, view).href === href,
      ).map(({ href }) => href);
    },
  },
  '/dashboard/insights': {
    name: 'BrandVisibilityTabs (BRAND_VISIBILITY_TABS)',
    reachable: () => BRAND_VISIBILITY_TABS.map(({ href }) => href),
  },
  // Agents' tab and its menu entry are both /dashboard/agents, Agent
  // Center's own address: no alias to map.
  '/dashboard/action-center': {
    name: 'ActionCenterTabs (ACTION_CENTER_TABS)',
    reachable: () => ACTION_CENTER_TABS.map(({ href }) => href),
  },
  '/dashboard/content': {
    name: 'SectionTabs in dashboard/content/layout.tsx',
    reachable: (item) =>
      drawsSectionTabs(CONTENT_LAYOUT, item.href)
        ? (item.children ?? []).map(({ href }) => href)
        : [],
  },
};

/**
 * What is wrong with an area's pages: the area has no page tabs, or these
 * pages of it no tab reaches. Empty when every page has a way in.
 */
function strandedPages(item: NavItem, sources: Record<string, TabSource> = TAB_SOURCES) {
  const pages = (item.children ?? []).map(({ href }) => href);
  if (pages.length === 0) return [];
  const source = sources[item.href];
  if (!source) {
    return [
      `${item.title} (${item.href}) has pages but no page tabs: add page tabs for ${item.title} ` +
        `(and list them in TAB_SOURCES) before removing its pages from the menu`,
    ];
  }
  const reachable = new Set(source.reachable(item));
  return pages
    .filter((href) => !reachable.has(href))
    .map(
      (href) => `${item.title}: ${href} is on its menu list but no tab reaches it (${source.name})`,
    );
}

const areas = dashboardNav.flatMap((group) => group.items).filter((item) => item.children?.length);

describe('every page of an area is reachable from its page tabs', () => {
  it('knows the areas with pages today', () => {
    expect(
      areas.map((item) => item.href),
      'the areas with pages in config/dashboard.ts and TAB_SOURCES differ: add page tabs for a new area, or drop one no longer on the menu',
    ).toEqual(Object.keys(TAB_SOURCES));
  });

  it.each(areas.map((item) => [item.title, item] as const))('%s', (_, item) => {
    expect(strandedPages(item)).toEqual([]);
  });

  it('has Content’s layout draw SectionTabs for it', () => {
    expect(existsSync(CONTENT_LAYOUT)).toBe(true);
    expect(drawsSectionTabs(CONTENT_LAYOUT, '/dashboard/content')).toBe(true);
  });
});

describe('the guard itself', () => {
  const Icon = () => null;

  it('names a page no tab reaches', () => {
    const prompts = areas.find((item) => item.href === '/dashboard/prompts')!;
    const withNewPage: NavItem = {
      ...prompts,
      children: [...prompts.children!, { title: 'Brand new', href: '/dashboard/prompts/new' }],
    };
    expect(strandedPages(withNewPage)).toEqual([
      'Prompts: /dashboard/prompts/new is on its menu list but no tab reaches it (the Prompts page’s tabs (PROMPTS_SECTIONS))',
    ]);
  });

  it('names a new area with pages and no page tabs', () => {
    const area: NavItem = {
      title: 'Labs',
      href: '/dashboard/labs',
      icon: Icon,
      children: [{ title: 'One', href: '/dashboard/labs/one' }],
    };
    expect(strandedPages(area)).toEqual([
      'Labs (/dashboard/labs) has pages but no page tabs: add page tabs for Labs (and list them in TAB_SOURCES) before removing its pages from the menu',
    ]);
  });

  it('finds Content’s pages unreachable without its SectionTabs', () => {
    const content = areas.find((item) => item.href === '/dashboard/content')!;
    const unwired = {
      ...TAB_SOURCES,
      '/dashboard/content': {
        name: 'SectionTabs in a missing layout',
        reachable: (item: NavItem) =>
          drawsSectionTabs(join(DASHBOARD, 'content/missing-layout.tsx'), item.href)
            ? (item.children ?? []).map(({ href }) => href)
            : [],
      },
    };
    expect(strandedPages(content, unwired)).toHaveLength(content.children!.length);
  });
});
