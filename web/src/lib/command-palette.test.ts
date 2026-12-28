import { describe, expect, it } from 'vitest';
import type { NavGroup } from '@/config/dashboard';
import { INTEGRATIONS_FOOT_ITEM } from '@/lib/dashboard-navigation';
import { GUIDE_NAV_ITEM } from '@/lib/guide-nav';
import { dashboardNav } from '@/config/dashboard';
import {
  brandPickHref,
  filterSection,
  foldText,
  isPaletteShortcut,
  matchesQuery,
  movedIndex,
  paletteOwnsShortcut,
  palettePages,
  type PaletteGates,
} from './command-palette';

const Icon = () => null;

const nav: NavGroup[] = [
  { items: [{ title: 'Chat', href: '/dashboard/agent', icon: Icon, requiredFeature: 'ai_agent' }] },
  {
    title: 'Analytics',
    items: [
      {
        title: 'Visibility',
        href: '/dashboard/insights',
        icon: Icon,
        children: [
          { title: 'Overview', href: '/dashboard/insights' },
          { title: 'Mentions', href: '/dashboard/mentions' },
          {
            title: 'Products',
            href: '/dashboard/shopping',
            requiredFeature: 'shopping_analytics',
            requiresBrandPref: 'ecommerce',
          },
        ],
      },
      { title: 'Ads', href: '/dashboard/ads', icon: Icon, requiresAds: true },
      {
        title: 'Agent Center',
        href: '/dashboard/agents',
        icon: Icon,
        requiresChatAgentic: true,
      },
      {
        title: 'Site Audit',
        href: '/dashboard/audit',
        icon: Icon,
        requiredFeature: 'content_optimization',
      },
    ],
  },
];

const allFeatures: PaletteGates = {
  brandPrefs: { ecommerce: true },
  hiddenSections: new Set(),
  chatAgentic: false,
  canUse: () => true,
  ads: false,
  isCloud: true,
};

const hrefs = (gates: Partial<PaletteGates>) =>
  palettePages(nav, { ...allFeatures, ...gates }).map((page) => page.href);

describe('palettePages', () => {
  it('lists the menu’s areas, each followed by its pages, once each', () => {
    expect(palettePages(nav, allFeatures)).toEqual([
      { href: '/dashboard/agent', title: 'Chat', icon: Icon },
      { href: '/dashboard/insights', title: 'Visibility', icon: Icon },
      { href: '/dashboard/mentions', title: 'Mentions', parent: 'Visibility', icon: Icon },
      { href: '/dashboard/shopping', title: 'Products', parent: 'Visibility', icon: Icon },
      { href: '/dashboard/audit', title: 'Site Audit', icon: Icon },
      { href: '/dashboard/guide', title: 'Guide', icon: GUIDE_NAV_ITEM.icon },
      {
        href: '/dashboard/settings/integrations',
        title: 'Integrations',
        icon: INTEGRATIONS_FOOT_ITEM.icon,
      },
    ]);
  });

  it('leaves out an area the plan locks on the cloud, with its pages', () => {
    const canUse = (feature: string) =>
      feature !== 'content_optimization' && feature !== 'ai_agent';
    expect(hrefs({ canUse })).not.toContain('/dashboard/audit');
    expect(hrefs({ canUse })).not.toContain('/dashboard/agent');
    // Self-hosted, every area is open.
    expect(hrefs({ canUse, isCloud: false })).toContain('/dashboard/audit');
  });

  it('leaves out a page off the plan or not for this brand', () => {
    expect(hrefs({ brandPrefs: { ecommerce: false } })).not.toContain('/dashboard/shopping');
    expect(hrefs({ canUse: (f) => f !== 'shopping_analytics' })).not.toContain(
      '/dashboard/shopping',
    );
  });

  it('leaves out the sections the person’s menu access hides', () => {
    const shown = hrefs({ hiddenSections: new Set(['mentions']) });
    expect(shown).not.toContain('/dashboard/mentions');
    expect(shown).toContain('/dashboard/insights');
  });

  it('lists Ads only with Ads on, and the new Chat’s items and address only with it on', () => {
    expect(hrefs({})).not.toContain('/dashboard/ads');
    expect(hrefs({ ads: true })).toContain('/dashboard/ads');
    expect(hrefs({})).not.toContain('/dashboard/agents');
    const agentic = hrefs({ chatAgentic: true });
    expect(agentic).toContain('/dashboard/agents');
    expect(agentic).toContain('/dashboard/chat');
    expect(agentic).not.toContain('/dashboard/agent');
  });

  it('has an entry for every page of the real menu, none twice', () => {
    const pages = palettePages(dashboardNav, { ...allFeatures, chatAgentic: true, ads: true });
    const all = pages.map((page) => page.href);
    expect(new Set(all).size).toBe(all.length);
    expect(all).toContain('/dashboard/prompts/tracked');
  });
});

describe('matching', () => {
  it('folds case and accents, Turkish dotless i too', () => {
    expect(foldText('İstanbul ŞEKER Café')).toBe('istanbul seker cafe');
    expect(foldText('KIRMIZI')).toBe('kirmizi');
  });

  it('matches every word typed, in any order', () => {
    expect(matchesQuery('Best running shoes for women', 'shoes run')).toBe(true);
    expect(matchesQuery('Best running shoes for women', 'shoes men kids')).toBe(false);
    expect(matchesQuery('anything', '   ')).toBe(true);
  });

  it('keeps a section short, and lists one that needs words only once something is typed', () => {
    const items = Array.from({ length: 20 }, (_, i) => `prompt ${i}`);
    expect(filterSection(items, '', (s) => s)).toHaveLength(8);
    expect(filterSection(items, '', (s) => s, { needsQuery: true })).toEqual([]);
    expect(filterSection(items, '1', (s) => s, { needsQuery: true, limit: 3 })).toEqual([
      'prompt 1',
      'prompt 10',
      'prompt 11',
    ]);
  });
});

describe('movedIndex', () => {
  it('wraps around both ends', () => {
    expect(movedIndex(0, 1, 3)).toBe(1);
    expect(movedIndex(2, 1, 3)).toBe(0);
    expect(movedIndex(0, -1, 3)).toBe(2);
    expect(movedIndex(-1, 1, 3)).toBe(0);
    expect(movedIndex(-1, -1, 3)).toBe(2);
    expect(movedIndex(0, 1, 0)).toBe(-1);
  });
});

describe('the shortcut', () => {
  const key = (over: Partial<Parameters<typeof isPaletteShortcut>[0]>) => ({
    key: 'k',
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...over,
  });

  it('is Cmd+K or Ctrl+K, not with Shift (the Editor’s Ask Chat) or Alt', () => {
    expect(isPaletteShortcut(key({ metaKey: true }))).toBe(true);
    expect(isPaletteShortcut(key({ ctrlKey: true, key: 'K' }))).toBe(true);
    expect(isPaletteShortcut(key({ ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(isPaletteShortcut(key({ metaKey: true, altKey: true }))).toBe(false);
    expect(isPaletteShortcut(key({}))).toBe(false);
    expect(isPaletteShortcut(key({ ctrlKey: true, key: 'j' }))).toBe(false);
  });

  it('is left to Chat on Chat’s routes', () => {
    expect(paletteOwnsShortcut('/dashboard/insights')).toBe(true);
    expect(paletteOwnsShortcut('/dashboard/agents')).toBe(true);
    expect(paletteOwnsShortcut('/dashboard/chat')).toBe(false);
    expect(paletteOwnsShortcut('/dashboard/chat/abc')).toBe(false);
    expect(paletteOwnsShortcut('/dashboard/agent')).toBe(false);
  });
});

describe('brandPickHref', () => {
  it('goes as the brand switcher does', () => {
    expect(brandPickHref('/dashboard/portfolio', 'b2', true)).toBe('/dashboard/insights');
    expect(brandPickHref('/dashboard/settings/brands/b1', 'b2', false)).toBe(
      '/dashboard/settings/brands/b2',
    );
    expect(brandPickHref('/dashboard/insights', 'b2', false)).toBeNull();
  });
});
