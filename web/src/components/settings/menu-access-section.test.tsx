import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { dashboardNav } from '@/config/dashboard';
import {
  dashboardNavLabelKeys,
  visibleNavChildren,
  visibleNavGroups,
} from '@/lib/dashboard-navigation';
import { hiddenMenuSections, menuSectionsFor } from '@/lib/menu-access';

/**
 * Settings › Menu access: the sections each role sees, grouped as the left
 * menu is (tabs under their area, Connect AI apps at the foot), saved as they
 * change, with a preview of the menu a role ends up with; Action Center and
 * the admins' column can't be changed, and the page is for admins and the
 * managers they let change menus. People and Who can change are its tabs.
 */

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

let canManageMenus = true;
vi.mock('@/components/providers/menu-access-provider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/providers/menu-access-provider')>()),
  useCanManageMenus: () => canManageMenus,
}));
let chatOn = true;
let adsOn = false;

const actions = vi.hoisted(() => ({
  getMenuAccessSettings: vi.fn(),
  setRoleMenu: vi.fn(),
  setMemberMenu: vi.fn(),
  setMenuManager: vi.fn(),
}));
vi.mock('@/lib/actions/menu-access', () => actions);

const { MenuAccessSection, hiddenForSet, roleHiddenForSet } = await import('./menu-access-section');
const { ChatAgenticProvider } = await import('@/components/providers/chat-agentic-provider');
const { AdsProvider } = await import('@/components/providers/ads-provider');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

const member = (userId: string, role: string, fullName: string) => ({
  userId,
  email: `${userId}@acme.example`,
  fullName,
  avatarUrl: null,
  role,
  workAreas: [],
  shown: [],
  hidden: [],
  canManageMenus: false,
  isCurrentUser: false,
});

beforeEach(() => {
  vi.clearAllMocks();
  canManageMenus = true;
  chatOn = true;
  adsOn = false;
  window.history.replaceState(null, '', '/dashboard/settings/menu-access');
  actions.getMenuAccessSettings.mockResolvedValue({
    roles: { manager: [], analyst: ['content', 'audit'], agency_partner: [] },
    members: [],
    viewerIsAdmin: true,
  });
  actions.setRoleMenu.mockResolvedValue(undefined);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render() {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ChatAgenticProvider enabled={chatOn}>
          <AdsProvider enabled={adsOn}>
            <MenuAccessSection />
          </AdsProvider>
        </ChatAgenticProvider>
      </NextIntlClientProvider>,
    );
  });
}

const box = (label: string) =>
  container.querySelector(`[aria-label="${label}"]`) as HTMLButtonElement | null;
const click = (el: Element | null | undefined) =>
  act(async () => {
    (el as HTMLElement).click();
  });
const tab = (name: string) =>
  [...container.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) =>
    t.textContent?.startsWith(name),
  );

describe('MenuAccessSection', () => {
  it('ticks what each role sees, by the menu’s labels', async () => {
    await render();
    expect(box('Analyst sees Content')?.getAttribute('aria-checked')).toBe('false');
    expect(box('Analyst sees Audit')?.getAttribute('aria-checked')).toBe('false');
    expect(box('Analyst sees Visibility')?.getAttribute('aria-checked')).toBe('true');
    expect(box('Analyst sees Competitors')?.getAttribute('aria-checked')).toBe('true');
    expect(box('Manager sees Content')?.getAttribute('aria-checked')).toBe('true');
    // A tab is named as on its page, with its area where it is read out.
    expect(box('Analyst sees Visibility › Products')?.getAttribute('aria-checked')).toBe('true');
    expect(container.textContent).toContain('Execution');
    expect(container.textContent).toContain('Analytics');
  });

  // Owner (30 Nov 2026): each column's ticks take its role's colour, as its dot.
  it('ticks each role column in the role’s colour', async () => {
    await render();
    expect(box('Admins see Visibility')?.className).toContain('data-[state=checked]:bg-violet-500');
    expect(box('Manager sees Content')?.className).toContain('data-[state=checked]:bg-sky-500');
    expect(box('Analyst sees Visibility')?.className).toContain(
      'data-[state=checked]:bg-emerald-500',
    );
    expect(box('Manager sees Content')?.className).not.toContain('data-[state=checked]:bg-primary');
  });

  it('lists Agents under the Action Center, every role seeing it until it is hidden', async () => {
    await render();
    for (const role of ['Manager', 'Analyst', 'Agency Partner']) {
      expect(box(`${role} sees Action Center › Agents`)?.getAttribute('aria-checked')).toBe('true');
    }
    await click(box('Analyst sees Action Center › Agents'));
    expect(actions.setRoleMenu).toHaveBeenCalledWith('analyst', ['agents', 'content', 'audit']);
  });

  it('lists Ads only while Ads is on, after AI Referral Traffic, for each role to hide', async () => {
    await render();
    expect(box('Analyst sees Ads')).toBeNull();
    expect(box('Analyst sees AI Traffic & Revenue')).not.toBeNull();

    adsOn = true;
    await render();
    for (const role of ['Manager', 'Analyst', 'Agency Partner']) {
      expect(box(`${role} sees Ads`)?.getAttribute('aria-checked')).toBe('true');
    }
    await click(box('Analyst sees Ads'));
    expect(actions.setRoleMenu).toHaveBeenCalledWith('analyst', ['content', 'audit', 'ads']);
  });

  it('leaves Agents out while the new Chat is off, Chat staying', async () => {
    chatOn = false;
    await render();
    expect(box('Analyst sees Action Center › Agents')).toBeNull();
    expect(box('Analyst sees Chat')).not.toBeNull();
  });

  it('keeps Action Center on every menu and the admins’ column on: Everything', async () => {
    await render();
    for (const box of container.querySelectorAll<HTMLButtonElement>(
      '[aria-label="Everyone sees Action Center"]',
    )) {
      expect(box.disabled).toBe(true);
      expect(box.getAttribute('aria-checked')).toBe('true');
    }
    expect(container.querySelectorAll('[aria-label="Everyone sees Action Center"]')).toHaveLength(
      3,
    );
    expect(container.querySelector('[data-section="action-center"]')?.textContent).toContain(
      "On everyone's menu",
    );
    expect(box('Admins see Content')?.disabled).toBe(true);
    expect(box('Admins see Content')?.getAttribute('aria-checked')).toBe('true');
    expect(container.querySelector('[data-role-head="admin"]')?.textContent).toContain(
      'Everything',
    );
    // Every admin box is on and locked, tabs and Connect AI apps too.
    const adminBoxes = [
      ...container.querySelectorAll<HTMLButtonElement>('[aria-label^="Admins see"]'),
    ];
    expect(adminBoxes).toHaveLength(menuSectionsFor(true, false).length);
    expect(adminBoxes.every((b) => b.disabled && b.getAttribute('aria-checked') === 'true')).toBe(
      true,
    );
  });

  it('counts the sections each role sees in its column head', async () => {
    await render();
    const total = menuSectionsFor(true, false).length;
    const count = (role: string) =>
      container.querySelector(`[data-role-head="${role}"] [data-slot="role-count"]`)?.textContent;
    expect(count('admin')).toBe(`${total} of ${total}`);
    expect(count('manager')).toBe(`${total} of ${total}`);
    expect(count('analyst')).toBe(`${total - 2} of ${total}`);
    await click(box('Manager sees Reports'));
    expect(count('manager')).toBe(`${total - 1} of ${total}`);
  });

  it('saves a role’s menu as a box changes', async () => {
    await render();
    await click(box('Analyst sees Content'));
    expect(actions.setRoleMenu).toHaveBeenCalledWith('analyst', ['audit']);
    expect(box('Analyst sees Content')?.getAttribute('aria-checked')).toBe('true');

    await click(box('Manager sees Reports'));
    expect(actions.setRoleMenu).toHaveBeenLastCalledWith('manager', ['reports']);
  });

  it('reads the menus again when a save fails, keeping a save that went through', async () => {
    await render();
    // The first click's save fails after the second's went through.
    actions.setRoleMenu.mockRejectedValueOnce(new Error('nope')).mockResolvedValueOnce(undefined);
    actions.getMenuAccessSettings.mockResolvedValueOnce({
      roles: { manager: ['reports'], analyst: ['content', 'audit'], agency_partner: [] },
      members: [],
      viewerIsAdmin: true,
    });
    await act(async () => {
      box('Manager sees Visibility › Mentions')!.click();
      box('Manager sees Reports')!.click();
    });
    expect(toast.error).toHaveBeenCalledWith("Couldn't save the menu. Try again.");
    expect(box('Manager sees Visibility › Mentions')?.getAttribute('aria-checked')).toBe('true');
    expect(box('Manager sees Reports')?.getAttribute('aria-checked')).toBe('false');
  });

  it('fills a role from a ready-made set', async () => {
    await render();
    const trigger = container.querySelector(
      '[aria-label="Fill Manager from a ready-made set"]',
    ) as HTMLElement;
    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      trigger.click();
    });
    const option = [...document.querySelectorAll('[role="option"]')].find(
      (o) => o.textContent === 'Brand & PR',
    ) as HTMLElement;
    // Base UI picks the highlighted option: the pointer moves onto it first.
    await act(async () => {
      option.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await act(async () => {
      option.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      option.click();
    });
    expect(actions.setRoleMenu).toHaveBeenCalledWith('manager', [
      'content',
      'audit',
      'ads',
      'prompts',
      'shopping',
      'traffic',
    ]);
    expect(box('Manager sees Content')?.getAttribute('aria-checked')).toBe('false');
  });

  it('tells people who can’t change menus, without reading them', async () => {
    canManageMenus = false;
    await render();
    expect(container.textContent).toContain(
      'Only admins, and managers an admin lets, choose what each role sees on the menu.',
    );
    expect(actions.getMenuAccessSettings).not.toHaveBeenCalled();
  });

  it('says so when the settings can’t be read', async () => {
    actions.getMenuAccessSettings.mockRejectedValueOnce(new Error('down'));
    await render();
    expect(container.textContent).toContain("Couldn't load menu access.");
  });

  it('says what hiding does in a short line, the four points behind an (i)', async () => {
    await render();
    expect(container.querySelector('h2')?.textContent).toBe('Menu access');
    expect(container.textContent).toContain('Choose what each role sees on the left menu');
    const tip = container.querySelector('[aria-label="What hiding does"]')!;
    const points = document.getElementById(tip.getAttribute('aria-describedby')!)?.textContent;
    for (const point of Object.values(messages.settings.menuAccess.points)) {
      expect(points).toContain(point);
    }
    // No info box any more.
    expect(container.querySelector('.bg-blue-50')).toBeNull();
  });
});

describe('hiddenForSet', () => {
  it('hides what a ready-made set leaves out, never Action Center', () => {
    expect(hiddenForSet('brand')).toEqual([
      'content',
      'audit',
      'ads',
      'prompts',
      'shopping',
      'traffic',
    ]);
    // Ads is for the sets that weigh paid and earned answers.
    expect(hiddenForSet('growth')).not.toContain('ads');
    // The sets that don't compare the brand with others leave Competitors off.
    expect(hiddenForSet('content')).toContain('competitors');
    expect(hiddenForSet('all')).toEqual([]);
    // Connect AI apps is no set's to hide.
    for (const set of ['all', 'brand', 'developers', 'content']) {
      expect(hiddenForSet(set)).not.toContain('connect-ai-apps');
    }
  });

  it('keeps a role’s Connect AI apps tick when a set fills the rest', () => {
    expect(roleHiddenForSet('brand', ['connect-ai-apps', 'reports'])).toEqual([
      ...hiddenForSet('brand'),
      'connect-ai-apps',
    ]);
    expect(roleHiddenForSet('all', ['connect-ai-apps', 'reports'])).toEqual(['connect-ai-apps']);
    expect(roleHiddenForSet('brand', [])).toEqual(hiddenForSet('brand'));
  });
});

// The menu's sections, saved by the same names, in its groups: the areas,
// their tabs that are sections of their own under them, then the foot.
describe('MenuAccessSection and the menu’s groups', () => {
  const rows = () =>
    [...container.querySelectorAll('tbody tr')].map((row) => {
      const group = row.querySelector('[data-menu-group]');
      return group ? `# ${group.textContent}` : row.getAttribute('data-section');
    });

  it('groups the sections as the menu does, tabs under their area, Connect AI apps at the foot', async () => {
    await render();
    expect(rows()).toEqual([
      '# Chat',
      'agent',
      '# Execution',
      'action-center',
      'agents',
      'content',
      'audit',
      'influencers',
      '# Analytics & Data',
      'prompts',
      'insights',
      'mentions',
      'citations',
      'shopping',
      'competitors',
      'traffic',
      'reports',
      'dashboards',
      '# Bottom of the menu',
      'connect-ai-apps',
    ]);
    expect(container.textContent).not.toContain('Agent Center');
  });

  it('marks the pages that are tabs now, indented under their area', async () => {
    await render();
    const row = (section: string) =>
      container.querySelector<HTMLElement>(`[data-section="${section}"] td`)!;
    for (const [section, name] of [
      ['mentions', 'Mentions'],
      ['citations', 'Citations'],
      ['shopping', 'Products'],
      ['agents', 'Agents'],
    ]) {
      expect(row(section).textContent).toBe(`${name}tab`);
      expect(row(section).className).toContain('ps-10');
    }
    for (const section of ['insights', 'action-center', 'content', 'connect-ai-apps']) {
      expect(row(section).textContent).not.toContain('tab');
    }
  });

  it('hides Agents for a role under its old name, agents, as before', async () => {
    actions.getMenuAccessSettings.mockResolvedValue({
      roles: { manager: [], analyst: ['agents', 'content'], agency_partner: [] },
      members: [],
      viewerIsAdmin: true,
    });
    await render();
    expect(box('Analyst sees Action Center › Agents')?.getAttribute('aria-checked')).toBe('false');
    expect(box('Manager sees Action Center › Agents')?.getAttribute('aria-checked')).toBe('true');
    await click(box('Manager sees Action Center › Agents'));
    expect(actions.setRoleMenu).toHaveBeenCalledWith('manager', ['agents']);
    // Action Center, Today and its other tabs with it, stays on every menu.
    expect(box('Everyone sees Action Center')?.disabled).toBe(true);
  });

  it('leaves Agents out while the new Chat is off, and lists Ads last of Execution with Ads on, Reports and Dashboards closing Analytics', async () => {
    chatOn = false;
    adsOn = true;
    await render();
    expect(rows()).not.toContain('agents');
    const all = rows();
    expect(all.indexOf('ads')).toBe(all.indexOf('influencers') + 1);
    expect(all.indexOf('reports')).toBe(all.indexOf('traffic') + 1);
    expect(all.indexOf('# Bottom of the menu')).toBe(all.indexOf('dashboards') + 1);
  });
});

// Connect AI apps (MCP): a role can have the sidebar's button off its menu.
// MCP keeps working, with each role's rights: the row says so.
describe('MenuAccessSection: Connect AI apps', () => {
  it('saves Connect AI apps off a role’s menu, saying MCP keeps working', async () => {
    await render();
    const row = container.querySelector('[data-section="connect-ai-apps"]')!;
    expect(row.textContent).toContain('Connect AI apps (MCP)');
    expect(row.textContent).toContain(messages.settings.menuAccess.connectAiAppsNote);
    expect(box('Analyst sees Connect AI apps (MCP)')?.getAttribute('aria-checked')).toBe('true');
    await click(box('Analyst sees Connect AI apps (MCP)'));
    expect(actions.setRoleMenu).toHaveBeenCalledWith('analyst', [
      'content',
      'audit',
      'connect-ai-apps',
    ]);
    expect(box('Analyst sees Connect AI apps (MCP)')?.getAttribute('aria-checked')).toBe('false');
  });
});

// The menu a role ends up with, beside the table, from the same rules the
// sidebar hides by.
describe('MenuAccessSection: the preview', () => {
  const preview = () => container.querySelector('[data-slot="menu-preview"]')!;
  const items = () =>
    [...preview().querySelectorAll('[data-preview-item]')].map((el) =>
      el.getAttribute('data-preview-item'),
    );
  const tabsOf = (href: string) =>
    preview().querySelector(`[data-preview-item="${href}"] [data-preview-tabs]`)?.textContent ??
    null;
  const as = (role: string) =>
    [...preview().querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === role,
    )!;

  it('shows the Analyst’s menu first, the way the sidebar would', async () => {
    await render();
    expect(as('Analyst').getAttribute('aria-pressed')).toBe('true');
    // The analyst's role hides Content and Site Audit.
    const hidden = hiddenMenuSections(
      { role: 'analyst', roleHidden: ['content', 'audit'], shown: [], hidden: [], workAreas: [] },
      menuSectionsFor(true, false),
    );
    const canUse = () => true;
    // Without Customer Simulation, off here (SIMULATION_ENABLED).
    const off = new Set([...hidden, 'simulation']);
    const expected = visibleNavGroups(dashboardNav, { ecommerce: false }, off, true, canUse);
    expect(items()).toEqual([
      ...expected.flatMap((group) => group.items.map((item) => item.href)),
      'connect-ai-apps',
    ]);
    expect(items()).not.toContain('/dashboard/content');
    expect(items()).not.toContain('/dashboard/audit');
    // Each area with the tabs it keeps.
    const visibility = dashboardNav[2].items.find((item) => item.href === '/dashboard/insights')!;
    expect(tabsOf('/dashboard/insights')).toBe(
      visibleNavChildren(visibility, hidden, {
        brandPrefs: { ecommerce: false },
        canUse,
        chatAgentic: true,
      })
        // Each tab by its name in the menu.
        .map(
          (child) =>
            (messages.nav as unknown as Record<string, string>)[
              dashboardNavLabelKeys[child.title]
            ] ?? child.title,
        )
        .join(' · '),
    );
    expect(tabsOf('/dashboard/insights')).toBe('Overview · Mentions · Citations');
    expect(preview().textContent).toContain('Analytics');
    expect(preview().textContent).toContain('MCP');
  });

  it('changes as a box is ticked, and as another role is picked', async () => {
    await render();
    await click(box('Analyst sees Visibility › Mentions'));
    expect(tabsOf('/dashboard/insights')).toBe('Overview · Citations');
    await click(box('Analyst sees Visibility'));
    // Visibility stays while one of its tabs does.
    expect(tabsOf('/dashboard/insights')).toBe('Citations');
    await click(box('Analyst sees Connect AI apps (MCP)'));
    expect(items()).not.toContain('connect-ai-apps');
    await click(box('Analyst sees Content'));
    expect(items()).toContain('/dashboard/content');

    await click(as('Manager'));
    expect(as('Manager').getAttribute('aria-pressed')).toBe('true');
    expect(items()).toContain('connect-ai-apps');
    expect(tabsOf('/dashboard/insights')).toBe('Overview · Mentions · Citations');
    await click(box('Manager sees Chat'));
    expect(items()).not.toContain('/dashboard/agent');
  });

  it('drops a group every section of which is off, as the sidebar does', async () => {
    actions.getMenuAccessSettings.mockResolvedValue({
      roles: {
        manager: [],
        analyst: [
          'prompts',
          'insights',
          'mentions',
          'citations',
          'shopping',
          'competitors',
          'traffic',
          'dashboards',
          'reports',
        ],
        agency_partner: [],
      },
      members: [],
      viewerIsAdmin: true,
    });
    await render();
    expect(preview().textContent).not.toContain('Analytics');
    expect(preview().textContent).toContain('Execution');
  });
});

describe('MenuAccessSection: its tabs', () => {
  beforeEach(() => {
    actions.getMenuAccessSettings.mockResolvedValue({
      roles: { manager: [], analyst: [], agency_partner: [] },
      members: [
        { ...member('admin', 'admin', 'Cihan Geyik'), isCurrentUser: true },
        member('deniz', 'manager', 'Deniz Kaya'),
        member('mert', 'analyst', 'Mert Aydın'),
      ],
      viewerIsAdmin: true,
    });
  });

  it('opens on Roles, counts the people, and keeps the tab shown in the address', async () => {
    await render();
    expect(tab('Roles')?.getAttribute('aria-selected')).toBe('true');
    expect(tab('People')?.textContent).toBe('People2');
    await click(tab('People'));
    expect(container.querySelector('[data-member="mert"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="menu-roles"]')).toBeNull();
    expect(new URLSearchParams(window.location.search).get('view')).toBe('people');

    await click(tab('Who can change'));
    expect(container.querySelector('[aria-label="Deniz Kaya can change menus"]')).not.toBeNull();
    expect(new URLSearchParams(window.location.search).get('view')).toBe('who');
  });

  it('opens the tab the address names', async () => {
    window.history.replaceState(null, '', '/dashboard/settings/menu-access?view=who');
    await render();
    expect(tab('Who can change')?.getAttribute('aria-selected')).toBe('true');
    expect(container.textContent).toContain('Admins · always');
  });
});
