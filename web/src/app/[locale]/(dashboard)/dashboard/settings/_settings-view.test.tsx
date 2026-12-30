import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { RoleProvider } from '@/components/providers/role-provider';
import type { SettingsState } from '@/lib/settings-dots';
import { useBrandStore } from '@/stores/use-brand-store';
import { useSettingsStateStore } from '@/stores/use-settings-state-store';
import { useSettingsNavStore } from '@/stores/use-settings-nav-store';

// Background reads run at once here; in the browser they wait for idle (lib/when-idle).
vi.mock('@/lib/when-idle', () => ({
  whenIdle: (run: () => void) => {
    run();
    return () => {};
  },
}));

/**
 * Settings' list of sections: Menu access is listed for admins and the
 * managers they let change menus, and nobody else. Account is Profile on the
 * menu; the person's time zone (00468) and language are in Language & time,
 * the theme, sidebar and landing in Appearance (2026-11-30).
 */

const push = vi.hoisted(() => vi.fn());
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/dashboard/settings',
}));
// Settings' dots: read for admins and managers (lib/actions/settings-state).
let settingsState: SettingsState | null = null;
vi.mock('@/lib/actions/settings-state', () => ({ getSettingsState: async () => settingsState }));
const markSeen = vi.fn(async () => ({ ok: true }));
vi.mock('@/lib/actions/user-brand-state', () => ({
  markSeen: (...args: unknown[]) => markSeen(...(args as [])),
}));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }),
}));
let isCloud = false;
let ownPlanId = 'growth';
vi.mock('@/components/providers/plan-provider', () => ({
  usePlanContext: () => ({ isCloud, ownPlanId }),
}));
// A build that lists an extension: it shows only while the layout hands down its id.
vi.mock('@/extensions', async () => ({
  default: (await import('@/lib/extensions/testing/fake-extension')).fakeRegistry,
}));
let canManageMenus = false;
vi.mock('@/components/providers/menu-access-provider', () => ({
  useCanManageMenus: () => canManageMenus,
}));
let chatAgentic = false;
vi.mock('@/components/providers/chat-agentic-provider', () => ({
  useChatAgentic: () => chatAgentic,
}));
vi.mock('@/lib/actions/organization', () => ({ updateAccountName: vi.fn() }));
vi.mock('@/components/settings/two-factor-card', () => ({ TwoFactorCard: () => null }));
vi.mock('@/lib/actions/account', () => ({
  getAccountDeletionKind: async () => 'alone',
  deleteMyAccount: vi.fn(),
}));
let pendingRequests = 0;
vi.mock('@/lib/actions/chat-access-requests', () => ({
  countPendingAccessRequests: async () => ({ ok: true, count: pendingRequests }),
}));
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
// Team & access's props, as the view hands them over: the tabs and the requests' count.
const teamProps = vi.hoisted(() => ({ last: null as Record<string, unknown> | null }));
vi.doMock('@/components/settings/team-section', () => ({
  TeamSection: (props: Record<string, unknown>) => {
    teamProps.last = props;
    return <div data-mock="TeamSection" />;
  },
}));
for (const [path, name] of [
  ['@/components/settings/billing-section', 'BillingSection'],
  ['@/components/settings/authors-section', 'AuthorsSection'],
  ['@/components/settings/content-section', 'ContentSection'],
  ['@/components/settings/api-keys-section', 'ApiKeysSection'],
  ['@/components/settings/ai-providers-section', 'AiProvidersSection'],
  ['@/components/settings/notifications-section', 'NotificationsSection'],
  ['@/components/settings/integrations-section', 'IntegrationsSection'],
  ['@/components/settings/organization-section', 'OrganizationSection'],
  ['@/components/settings/white-label-section', 'WhiteLabelSection'],
  ['@/components/settings/menu-access-section', 'MenuAccessSection'],
  ['@/components/settings/activity-log-section', 'ActivityLogSection'],
  ['@/components/settings/trash-section', 'TrashSection'],
  ['@/components/settings/work-areas-card', 'WorkAreasCard'],
  ['@/components/settings/time-zone-field', 'TimeZoneField'],
  ['@/components/settings/appearance-section', 'AppearanceSection'],
  ['@/components/chat-access/your-access-card', 'YourAccessSlot'],
  ['@/components/chat-access/chat-settings-section', 'ChatSettingsSection'],
]) {
  vi.doMock(path, () => ({ [name]: () => <div data-mock={name} /> }));
}

const { SettingsView } = await import('./_settings-view');
const { ExtensionsProvider } = await import('@/components/extensions/extension-slot');
const { FAKE_EXTENSION_ID, FAKE_PROVIDED_MESSAGES } =
  await import('@/lib/extensions/testing/fake-extension');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function sections() {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <SettingsView section="account" />
      </NextIntlClientProvider>,
    );
  });
  return [...container.querySelectorAll('nav button')].map((b) => b.textContent);
}

describe('SettingsView', () => {
  it("shows an admin Settings' dots on the tabs, and who joined at the top of Members", async () => {
    const brandId = '11111111-1111-4111-8111-111111111111';
    useBrandStore.setState({ activeBrandId: brandId });
    useSettingsStateStore.setState({ read: null, pending: null, opened: {} });
    settingsState = {
      joined: { count: 3, names: ['Ayşe', 'Mehmet', 'Can'], at: new Date(0).toISOString() },
      expiredInvites: 0,
      seatsFull: false,
      brokenIntegration: { provider: 'google-search-console', label: null },
      newIntegration: null,
      newClient: null,
    };
    const view = (section: 'account' | 'team') => (
      <NextIntlClientProvider locale="en" messages={messages}>
        <RoleProvider role="admin">
          <SettingsView key={section} section={section} />
        </RoleProvider>
      </NextIntlClientProvider>
    );
    try {
      await act(async () => root.render(view('account')));
      const dotOf = (label: string) =>
        [...container.querySelectorAll('nav button')]
          .find((b) => b.textContent?.startsWith(label))
          ?.querySelector('[data-menu-dot]');
      expect(dotOf('Team')?.getAttribute('aria-label')).toBe(
        'New results: 3 people joined: Ayşe, Mehmet, Can',
      );
      expect(dotOf('Integrations')?.getAttribute('data-menu-dot')).toBe('red');
      expect(container.querySelector('[data-slot="members-joined"]')).toBeNull();
      expect(markSeen).not.toHaveBeenCalled();

      // Opening Members clears its green and names who joined.
      await act(async () => root.render(view('team')));
      expect(markSeen).toHaveBeenCalledWith(brandId, 'settings/members');
      expect(dotOf('Team')).toBeNull();
      expect(container.querySelector('[data-slot="members-joined"]')?.textContent).toBe(
        'Ayşe, Mehmet, Can joined since your last visit.Set roles',
      );
    } finally {
      settingsState = null;
      useBrandStore.setState({ activeBrandId: null });
    }
  });

  it('lists Trash for the people who may delete, and opens it', async () => {
    const view = (role: 'manager' | 'analyst') => (
      <NextIntlClientProvider locale="en" messages={messages}>
        <RoleProvider role={role}>
          <SettingsView section="trash" />
        </RoleProvider>
      </NextIntlClientProvider>
    );
    const names = () => [...container.querySelectorAll('nav button')].map((b) => b.textContent);
    await act(async () => root.render(view('manager')));
    expect(names()).toContain('Trash');
    expect(container.querySelector('[data-mock="TrashSection"]')).not.toBeNull();
    await act(async () => root.render(view('analyst')));
    expect(names()).not.toContain('Trash');
  });

  it('lists Menu access, marked new, for someone who can change menus', async () => {
    canManageMenus = true;
    expect(await sections()).toContain('Menu accessNew');
  });

  it('leaves it off for everyone else', async () => {
    canManageMenus = false;
    const list = await sections();
    expect(list).toContain('Team');
    expect(list.some((s) => s?.startsWith('Menu access'))).toBe(false);
  });

  it('lists Team & access in place of Team only while the new Chat is on', async () => {
    chatAgentic = true;
    const list = await sections();
    expect(list).toContain('Team & access');
    expect(list).not.toContain('Team');
    chatAgentic = false;
    const off = await sections();
    expect(off).toContain('Team');
    expect(off).not.toContain('Team & access');
    expect(off).not.toContain('Chat');
  });

  it('orders the sections in their groups: account, workspace, brand and data, Chat and API (2026-11-30)', async () => {
    chatAgentic = true;
    isCloud = true;
    canManageMenus = true;
    const order = [
      'Profile',
      'Notifications',
      'Language & time',
      'Appearance',
      'Organization',
      'Team & access',
      'Menu accessNew',
      'Plans & billing',
      'Integrations',
      'AI Providers',
      'Content',
      'White label',
      'Chat',
      'MCP & API Keys',
    ];
    expect((await sections()).filter((s) => order.includes(s ?? ''))).toEqual(order);
    const titles = [
      ...container.querySelectorAll('[data-slot="settings-page-nav"] > div > div:first-child'),
    ].map((el) => el.textContent);
    expect(titles).toEqual(['Account', 'Workspace', 'Brand & data', 'Chat & API']);
    chatAgentic = false;
    isCloud = false;
    canManageMenus = false;
  });

  it('lists White label with brand and data, before Chat and the keys, on the cloud and on a self-host', async () => {
    for (const cloud of [true, false]) {
      isCloud = cloud;
      const list = await sections();
      expect(list.indexOf('White label'), String(cloud)).toBeGreaterThan(list.indexOf('Content'));
      expect(list.indexOf('White label'), String(cloud)).toBeLessThan(
        list.indexOf('MCP & API Keys'),
      );
    }
    isCloud = false;
  });

  it('keeps its own list for narrow screens only, where the sidebar is hidden, and every section opens from it', async () => {
    chatAgentic = true;
    isCloud = true;
    canManageMenus = true;
    window.history.replaceState(null, '', '/dashboard/settings/account');
    await sections();
    const nav = container.querySelector('[data-slot="settings-page-nav"]')!;
    expect(nav.className).toContain('md:hidden');
    const shown = new Set<string>();
    for (const button of [...nav.querySelectorAll<HTMLButtonElement>('button')]) {
      // Brands' list is read on its own page (settings/brands): it opens there.
      if (button.textContent?.startsWith('Brands')) {
        push.mockClear();
        await act(async () => button.click());
        expect(push).toHaveBeenCalledWith('/dashboard/settings/brands');
        expect(button.querySelector('svg')).not.toBeNull();
        continue;
      }
      await act(async () => button.click());
      expect(button.getAttribute('aria-current')).toBe('page');
      // The sidebar's Settings menu marks the same section.
      expect(useSettingsNavStore.getState().active).toBe(window.location.pathname.split('/').pop());
      // Each icon is there.
      expect(button.querySelector('svg')).not.toBeNull();
      shown.add(
        container.querySelector('#name')
          ? 'Account'
          : (container.querySelector('[data-mock]')?.getAttribute('data-mock') ?? ''),
      );
    }
    expect([...shown]).toEqual([
      'Account',
      'NotificationsSection',
      'TimeZoneField',
      'AppearanceSection',
      'OrganizationSection',
      'TeamSection',
      'MenuAccessSection',
      'BillingSection',
      'IntegrationsSection',
      'AiProvidersSection',
      'ContentSection',
      'WhiteLabelSection',
      'ChatSettingsSection',
      'ApiKeysSection',
    ]);
    chatAgentic = false;
    isCloud = false;
    canManageMenus = false;
  });

  it('lists the activity log for an Admin only, and opens it (00602)', async () => {
    expect(await sections()).not.toContain('Activity log');
    act(() => root.unmount());
    root = createRoot(container);
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <RoleProvider role="admin">
            <SettingsView section="activity-log" />
          </RoleProvider>
        </NextIntlClientProvider>,
      );
    });
    const labels = [...container.querySelectorAll('nav button')].map((b) => b.textContent);
    expect(labels.indexOf('Activity log')).toBe(labels.indexOf('Organization') + 2);
    expect(container.querySelector('[data-mock="ActivityLogSection"]')).not.toBeNull();
  });

  it("opens Team's address on Team & access, its tabs in one section, with the new Chat on", async () => {
    chatAgentic = true;
    window.history.replaceState(null, '', '/dashboard/settings/team');
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <SettingsView section="team" />
        </NextIntlClientProvider>,
      );
    });
    const mocks = [...container.querySelectorAll('[data-mock]')].map((m) =>
      m.getAttribute('data-mock'),
    );
    // Members, Roles & permissions and Requests are its tabs.
    expect(mocks).toEqual(['TeamSection']);
    expect(teamProps.last?.withChatAccess).toBe(true);
    expect(teamProps.last?.pendingRequests).toBe(0);
    expect(typeof teamProps.last?.onRequestsChanged).toBe('function');
    expect(window.location.pathname).toBe('/dashboard/settings/roles-access');
    chatAgentic = false;
  });

  it('shows Profile on Account’s address: the name and sign-in details, without the time zone or language', async () => {
    await sections();
    expect(container.querySelector('#name')).not.toBeNull();
    expect(container.querySelector('#email')).not.toBeNull();
    expect(container.textContent).toContain('Sign out');
    expect(container.querySelector('[data-mock="WorkAreasCard"]')).not.toBeNull();
    expect(container.querySelector('[data-mock="TimeZoneField"]')).toBeNull();
    expect(container.querySelector('[data-slot="account-language"]')).toBeNull();
    expect(container.querySelector('[data-slot="card-title"]')?.textContent).toBe('Profile');
  });

  it('keeps Your access on Profile while the new Chat is on', async () => {
    chatAgentic = true;
    await sections();
    expect(container.querySelector('[data-mock="YourAccessSlot"]')).not.toBeNull();
    chatAgentic = false;
  });

  it('opens Language & time and Appearance at their own addresses', async () => {
    const open = async (section: 'language' | 'appearance') => {
      await act(async () => {
        root.render(
          <NextIntlClientProvider locale="en" messages={messages}>
            <SettingsView key={section} section={section} />
          </NextIntlClientProvider>,
        );
      });
    };
    await open('language');
    const languageTime = container.querySelector('[data-slot="settings-language-time"]');
    expect(languageTime?.querySelector('[data-mock="TimeZoneField"]')).not.toBeNull();
    expect(languageTime?.querySelector('[data-slot="account-language"]')).not.toBeNull();
    expect(container.querySelector('#name')).toBeNull();
    expect(useSettingsNavStore.getState().active).toBe('language');
    await open('appearance');
    expect(container.querySelector('[data-mock="AppearanceSection"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="settings-language-time"]')).toBeNull();
    expect(useSettingsNavStore.getState().active).toBe('appearance');
  });

  it("counts an Admin's waiting access requests on Team, roles & access", async () => {
    chatAgentic = true;
    pendingRequests = 2;
    expect(await sections()).toContain('Team & access2');
    // The sidebar's Settings menu shows the same count.
    expect(useSettingsNavStore.getState().pendingRequests).toBe(2);
    // So does Team & access's Requests tab.
    act(() => root.unmount());
    root = createRoot(container);
    teamProps.last = null;
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <SettingsView section="roles-access" />
        </NextIntlClientProvider>,
      );
    });
    // Set by the render, which TypeScript can't see: read it afresh.
    const props = teamProps.last as Record<string, unknown> | null;
    expect(props?.pendingRequests).toBe(2);
    chatAgentic = false;
    pendingRequests = 0;
  });

  describe("an extension's sections", () => {
    async function open(
      props: { section?: 'account'; extensionSection?: `x-${string}` } = {},
      { ids = [FAKE_EXTENSION_ID], role = 'admin' as 'admin' | 'analyst' } = {},
    ) {
      await act(async () => {
        root.render(
          <NextIntlClientProvider locale="en" messages={messages}>
            <RoleProvider role={role}>
              <ExtensionsProvider ids={ids} messages={ids.length ? FAKE_PROVIDED_MESSAGES : {}}>
                <SettingsView section={props.section ?? 'account'} {...props} />
              </ExtensionsProvider>
            </RoleProvider>
          </NextIntlClientProvider>,
        );
      });
      return [...container.querySelectorAll('nav button')].map((b) => b.textContent);
    }
    const shown = () => container.querySelector('[data-testid="demo-settings"]')?.textContent;

    afterEach(() => {
      ownPlanId = 'growth';
      useBrandStore.setState({ activeBrandId: null });
    });

    it('are listed after the app’s own, and open at their own address', async () => {
      useBrandStore.setState({ activeBrandId: 'b1' });
      const list = await open();
      expect(list.slice(-2)).toEqual(['Zqx settings label', 'Zqx admin settings label']);
      expect(shown()).toBeUndefined();
      const entry = [...container.querySelectorAll<HTMLButtonElement>('nav button')].find(
        (b) => b.textContent === 'Zqx settings label',
      )!;
      await act(async () => entry.click());
      expect(shown()).toBe('Demo settings b1');
      expect(entry.getAttribute('aria-current')).toBe('page');
      expect(window.location.pathname).toBe('/dashboard/settings/x-demo-ext-general');
    });

    it('open from their address while the extension is on', async () => {
      await open({ extensionSection: 'x-demo-ext-general' });
      expect(shown()).toBe('Demo settings -');
      expect(container.querySelector('#name')).toBeNull();
    });

    it('keep to the roles they name', async () => {
      const list = await open({ extensionSection: 'x-demo-ext-admins' }, { role: 'analyst' });
      expect(list).toContain('Zqx settings label');
      expect(list).not.toContain('Zqx admin settings label');
      // Not theirs to see: Account opens, and the address says so.
      expect(shown()).toBeUndefined();
      expect(container.querySelector('#name')).not.toBeNull();
      expect(window.location.pathname).toBe('/dashboard/settings/account');
    });

    it('are neither listed nor opened while the extension is off for the workspace', async () => {
      const list = await open({ extensionSection: 'x-demo-ext-general' }, { ids: [] });
      expect(list.some((label) => label?.startsWith('Zqx'))).toBe(false);
      expect(shown()).toBeUndefined();
      expect(container.querySelector('#name')).not.toBeNull();
    });
  });
});
