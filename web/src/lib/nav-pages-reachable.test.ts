import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dashboardNav, type NavItem } from '@/config/dashboard';
import { PROMPTS_SECTIONS } from '@/lib/prompts-routes';
import { BRAND_VISIBILITY_TABS } from '@/lib/brand-visibility';
import { ACTION_CENTER_TABS } from '@/lib/action-center/tabs';

/**
 * An area's pages (its `children` in config/dashboard.ts) are the tabs on its
 * own page, and the entries under it in the left menu, which a person can
 * close (owner, 2026-12-16). This guard fails when a page on an area's list
 * has no tab that reaches it, or when a new area with pages has no page tabs
 * at all, so no page is left with no way in from its own page.
 */

const DASHBOARD = join(__dirname, '../app/[locale]/(dashboard)/dashboard');
const read = (path: string) => (existsSync(path) ? readFileSync(path, 'utf8') : '');

/** Where an area's page tabs come from, and the addresses they reach. */
interface TabSource {
  name: string;
  reachable: (item: NavItem) => string[];
}

/** Content's header: its title, then SectionTabs and the page's actions in one row. */
const CONTENT_HEADER = join(__dirname, '../components/content/content-header.tsx');

/** The page file at a dashboard address: /dashboard/content/plan → content/plan/page.tsx. */
const pageFile = (href: string) => join(DASHBOARD, href.replace(/^\/dashboard\/?/, ''), 'page.tsx');

/**
 * Whether the header draws SectionTabs for the area. SectionTabs reads the
 * area's list from the menu's config, so every page on it is a tab.
 */
function drawsSectionTabs(header: string, section: string) {
  const source = read(header);
  return (
    source.includes("from '@/components/layout/section-tabs'") &&
    source.includes(`<SectionTabs section="${section}"`)
  );
}

/** Whether a page draws Content's header, and so its tabs. */
function drawsContentHeader(page: string) {
  const source = read(page);
  return (
    source.includes("from '@/components/content/content-header'") &&
    source.includes('<ContentHeader')
  );
}

/**
 * Content's pages the tabs reach: with the header drawing SectionTabs for
 * Content, each page on its list whose own page draws the header, so the
 * tabs are on every one of them, as the left menu's single line needs.
 */
function contentTabsReach(item: NavItem, header = CONTENT_HEADER) {
  if (!drawsSectionTabs(header, item.href)) return [];
  return (item.children ?? [])
    .map(({ href }) => href)
    .filter((href) => drawsContentHeader(pageFile(href)));
}

/** Each area with pages, by its address, and its page tabs. */
const TAB_SOURCES: Record<string, TabSource> = {
  '/dashboard/insights': {
    name: 'BrandVisibilityTabs (BRAND_VISIBILITY_TABS)',
    reachable: () => BRAND_VISIBILITY_TABS.map(({ href }) => href),
  },
  // The Prompts page's one row of tabs (Tracked, Suggestions, Topics,
  // Fan-outs, Volumes): PromptsTabs links each of PROMPTS_SECTIONS to its
  // route, so its sections count once the page draws it.
  '/dashboard/prompts': {
    name: 'the Prompts page’s tabs (PROMPTS_SECTIONS)',
    reachable: () => {
      const page = read(join(DASHBOARD, 'prompts/page.tsx'));
      const header = read(join(DASHBOARD, 'prompts/_prompts-header.tsx'));
      const drawn =
        page.includes('<PromptsTabs') &&
        header.includes('export function PromptsTabs') &&
        header.includes('PROMPTS_SECTIONS.map(');
      return drawn ? PROMPTS_SECTIONS.map(({ href }) => href) : [];
    },
  },
  // Agents' tab and its menu entry are both /dashboard/agents, Agent
  // Center's own address: no alias to map.
  '/dashboard/action-center': {
    name: 'ActionCenterTabs (ACTION_CENTER_TABS)',
    reachable: () => ACTION_CENTER_TABS.map(({ href }) => href),
  },
  '/dashboard/content': {
    name: 'SectionTabs in ContentHeader, drawn by each of Content’s pages',
    reachable: (item) => contentTabsReach(item),
  },
  // Site Audit's one page, its tabs at their own addresses (withAuditTab):
  // Overview plain, the others ?tab=<value>.
  '/dashboard/audit': {
    name: 'the Site Audit page’s tabs (TabsTrigger values)',
    reachable: () => {
      const page = read(join(DASHBOARD, 'audit/page.tsx'));
      return [...page.matchAll(/<TabsTrigger\s+value="(\w+)"/g)].map(([, value]) =>
        value === 'overview' ? '/dashboard/audit' : `/dashboard/audit?tab=${value}`,
      );
    },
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
    ).toEqual(expect.arrayContaining(Object.keys(TAB_SOURCES)));
    expect(areas).toHaveLength(Object.keys(TAB_SOURCES).length);
  });

  it.each(areas.map((item) => [item.title, item] as const))('%s', (_, item) => {
    expect(strandedPages(item)).toEqual([]);
  });

  it('has Content’s header draw SectionTabs for it, and each of its pages draw the header', () => {
    expect(existsSync(CONTENT_HEADER)).toBe(true);
    expect(drawsSectionTabs(CONTENT_HEADER, '/dashboard/content')).toBe(true);
    const content = areas.find((item) => item.href === '/dashboard/content')!;
    for (const { href } of content.children!) {
      expect(existsSync(pageFile(href)), href).toBe(true);
      expect(drawsContentHeader(pageFile(href)), href).toBe(true);
    }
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
        name: 'SectionTabs in a missing header',
        reachable: (item: NavItem) =>
          contentTabsReach(item, join(__dirname, '../components/content/missing-header.tsx')),
      },
    };
    expect(strandedPages(content, unwired)).toHaveLength(content.children!.length);
  });

  it('names a Content page that doesn’t draw the header', () => {
    const content = areas.find((item) => item.href === '/dashboard/content')!;
    const withNewPage: NavItem = {
      ...content,
      children: [...content.children!, { title: 'Drafts', href: '/dashboard/content/drafts' }],
    };
    expect(strandedPages(withNewPage)).toEqual([
      'Content: /dashboard/content/drafts is on its menu list but no tab reaches it (SectionTabs in ContentHeader, drawn by each of Content’s pages)',
    ]);
  });
});
