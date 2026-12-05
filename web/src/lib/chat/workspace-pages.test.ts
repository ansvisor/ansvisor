import { describe, expect, it } from 'vitest';
import { dashboardNav, type NavItem } from '@/config/dashboard';
import { visibleNavChildren, visibleNavGroups } from '@/lib/dashboard-navigation';
import { findWorkspacePages, workspacePageGroups } from './workspace-pages';

/**
 * "Add workspace page" lists the menu's own pages (2026-12-05): every area's
 * pages, the one-page areas in their menu group, never Chat, and only what
 * this person's menu shows.
 */

const prefs = { ecommerce: true };
const canUse = () => true;

function groupsFor(hidden: ReadonlySet<string> = new Set()) {
  const gates = { brandPrefs: prefs, canUse, chatAgentic: true };
  return workspacePageGroups(visibleNavGroups(dashboardNav, prefs, hidden, true, canUse, true), {
    childrenOf: (item: NavItem) => visibleNavChildren(item, hidden, gates),
    label: (title) => title,
    groupLabel: (title) => title,
  });
}
const pagesOf = (groups: ReturnType<typeof groupsFor>, label: string) =>
  groups.find((group) => group.label === label)?.pages.map((page) => page.label) ?? [];

describe('workspacePageGroups', () => {
  it("lists every area's pages from the menu, in its order", () => {
    const groups = groupsFor();
    expect(pagesOf(groups, 'Prompts')).toEqual(
      expect.arrayContaining(['Tracked Prompts', 'Topics', 'Query Fan-outs', 'Prompts Insights']),
    );
    expect(pagesOf(groups, 'Action Center')).toEqual(
      expect.arrayContaining(['Playbook', 'Today', 'Actions', 'Signals']),
    );
    expect(pagesOf(groups, 'Content')).toEqual(
      expect.arrayContaining(['Opportunities', 'Plan', 'Editor', 'Library']),
    );
    expect(pagesOf(groups, 'Visibility')).toEqual(
      expect.arrayContaining(['Mentions', 'Citations', 'Products']),
    );
  });

  it('puts one-page areas in their menu group, and leaves Chat out', () => {
    const groups = groupsFor();
    expect(pagesOf(groups, 'Analytics')).toEqual(
      expect.arrayContaining(['Competitors', 'AI Referral Traffic']),
    );
    expect(pagesOf(groups, 'Execution')).toEqual(expect.arrayContaining(['Site Audit', 'Reports']));
    const all = groups.flatMap((group) => group.pages.map((page) => page.href));
    expect(all).not.toContain('/dashboard/agent');
    expect(all).not.toContain('/dashboard/chat');
  });

  it("leaves out what this person's menu leaves out", () => {
    const groups = groupsFor(new Set(['competitors']));
    expect(pagesOf(groups, 'Analytics')).not.toContain('Competitors');
  });
});

describe('findWorkspacePages', () => {
  const groups = [
    {
      key: 'p',
      label: 'Prompts',
      pages: [
        { href: '/a', label: 'Topics' },
        { href: '/b', label: 'Query Fan-outs' },
      ],
    },
    { key: 's', label: 'Settings', pages: [{ href: '/c', label: 'Intégrations' }] },
  ];
  it('finds pages by name, case and accents aside, and a whole group by its name', () => {
    expect(findWorkspacePages(groups, 'fan')).toEqual([
      { ...groups[0], pages: [groups[0].pages[1]] },
    ]);
    expect(findWorkspacePages(groups, 'INTEGR')[0].pages).toHaveLength(1);
    expect(findWorkspacePages(groups, 'prompts')).toEqual([groups[0]]);
    expect(findWorkspacePages(groups, '  ')).toEqual(groups);
    expect(findWorkspacePages(groups, 'zzz')).toEqual([]);
  });
});
