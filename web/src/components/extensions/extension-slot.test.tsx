import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { dashboardNav, type NavGroup } from '@/config/dashboard';
import type { PlanId } from '@/config/plans';
import { PlanProvider } from '@/components/providers/plan-provider';
import { RoleProvider, type TeamRole } from '@/components/providers/role-provider';
import { Tabs, TabsList } from '@/components/ui/tabs';
import {
  FAKE_EXTENSION_ID,
  fakeRegistry,
  FAKE_PROVIDED_MESSAGES,
} from '@/lib/extensions/testing/fake-extension';
import type { Extension } from '@/lib/extensions/types';
import {
  ExtensionSlot,
  ExtensionTabContents,
  ExtensionTabTriggers,
  ExtensionsProvider,
  useExtensionLinkTabs,
  useExtensionNav,
} from './extension-slot';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllEnvs();
});

/** Renders with the ids the layout would hand down, as a viewer with this plan and role. */
async function render(
  node: ReactNode,
  {
    ids = [FAKE_EXTENSION_ID],
    plan = 'growth',
    role = 'admin',
  }: {
    ids?: string[];
    plan?: PlanId;
    role?: TeamRole;
  } = {},
) {
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <PlanProvider planId={plan}>
          <RoleProvider role={role}>
            <ExtensionsProvider ids={ids} messages={ids.length ? FAKE_PROVIDED_MESSAGES : {}}>
              {node}
            </ExtensionsProvider>
          </RoleProvider>
        </PlanProvider>
      </NextIntlClientProvider>,
    ),
  );
}

/** Every slot, the tabs and the menu, drawn from one registry. */
function AllSlots({ list }: { list: readonly Extension[] }) {
  const nav = useExtensionNav(dashboardNav, list);
  const links = useExtensionLinkTabs(list);
  return (
    <>
      <ExtensionSlot
        name="prompts.tracked.rowMenu"
        props={{
          brandId: 'b1',
          promptId: 'p1',
          promptText: 'best office coffee',
          topicId: 't1',
          regions: ['us', 'gb'],
        }}
        list={list}
      />
      <ExtensionSlot
        name="content.opportunities.itemActions"
        props={{
          brandId: 'b1',
          opportunityId: 'o1',
          title: 'Coffee guide',
          type: 'owned',
          status: 'new',
          promptId: null,
          topicName: 'Coffee',
        }}
        list={list}
      />
      <Tabs defaultValue="x-demo-ext-panel">
        <TabsList>
          <ExtensionTabTriggers name="prompts.positions.tabs" list={list} />
        </TabsList>
        <ExtensionTabContents
          name="prompts.positions.tabs"
          props={{
            brandId: 'b1',
            promptId: 'p1',
            from: '2026-11-01',
            to: '2026-11-29',
            region: null,
          }}
          list={list}
        />
      </Tabs>
      <ul data-testid="links">
        {links.map((l) => (
          <li key={l.key} data-href={l.href}>
            {l.label}
          </li>
        ))}
      </ul>
      <p data-testid="nav-same">{String(nav === dashboardNav)}</p>
      <ul data-testid="nav">
        {nav.flatMap((g: NavGroup) =>
          g.items.map((i) => (
            <li key={i.href} data-group={g.title ?? ''} data-href={i.href}>
              {i.title}
            </li>
          )),
        )}
      </ul>
    </>
  );
}

const q = (id: string) => container.querySelector(`[data-testid="${id}"]`);
const navItem = () =>
  container.querySelector('[data-href="/dashboard/x/demo-ext/home"][data-group]');

describe('extension slots with the public, empty registry', () => {
  it('render nothing, and leave the menu as it is', async () => {
    await render(<AllSlots list={[]} />);
    expect(q('demo-row')).toBeNull();
    expect(q('demo-item')).toBeNull();
    expect(q('demo-panel')).toBeNull();
    expect(container.querySelectorAll('[role="tab"]')).toHaveLength(0);
    expect(q('links')!.children).toHaveLength(0);
    expect(q('nav-same')!.textContent).toBe('true');
  });

  it('render nothing without the provider, as outside the dashboard', async () => {
    await act(async () =>
      root.render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <AllSlots list={fakeRegistry} />
        </NextIntlClientProvider>,
      ),
    );
    expect(q('demo-row')).toBeNull();
    expect(q('nav-same')!.textContent).toBe('true');
  });
});

describe('extension slots with an extension listed', () => {
  it('render it in each slot while it is on for the workspace', async () => {
    await render(<AllSlots list={fakeRegistry} />);
    expect(q('demo-row')!.textContent).toBe('Demo row p1 b1 best office coffee t1 us+gb');
    expect(q('demo-item')!.textContent).toBe('Demo item o1 b1 Coffee guide - Coffee');
    expect(container.querySelector('[role="tab"]')!.textContent).toBe('Zqx tab label');
    expect(q('demo-panel')!.textContent).toBe('Demo panel p1 b1 -');
    expect(q('links')!.textContent).toBe('Zqx link label');
    expect(q('links')!.querySelector('li')!.dataset.href).toBe('/dashboard/x/demo-ext/home');
    expect(q('nav-same')!.textContent).toBe('false');
    expect(navItem()!.textContent).toBe('Zqx menu label');
    expect((navItem() as HTMLElement).dataset.group).toBe('Analytics');
  });

  it('render nothing while the flag is off for the workspace (no ids handed down)', async () => {
    await render(<AllSlots list={fakeRegistry} />, { ids: [] });
    expect(q('demo-row')).toBeNull();
    expect(q('demo-panel')).toBeNull();
    expect(q('nav-same')!.textContent).toBe('true');
  });

  it('show its menu item only on its plan and to its roles', async () => {
    await render(<AllSlots list={fakeRegistry} />, { plan: 'starter' });
    expect(navItem()).toBeNull();
    await render(<AllSlots list={fakeRegistry} />, { role: 'analyst' });
    expect(navItem()).toBeNull();
    await render(<AllSlots list={fakeRegistry} />, { plan: 'enterprise', role: 'manager' });
    expect(navItem()).not.toBeNull();
  });

  it('pass every plan requirement self-hosted', async () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', '');
    await render(<AllSlots list={fakeRegistry} />, { plan: 'starter' });
    expect(navItem()).not.toBeNull();
  });
});

describe("Visibility's extension link tabs", () => {
  function Links({ path }: { path: string | null }) {
    const links = useExtensionLinkTabs(fakeRegistry, path);
    return (
      <ul data-testid="links">
        {links.map((l) => (
          <li key={l.key} data-active={String(l.active)}>
            {l.label}
          </li>
        ))}
      </ul>
    );
  }
  const active = () => (q('links')!.querySelector('li') as HTMLElement).dataset.active;

  it("show the open extension page's tab as selected, and only that one", async () => {
    await render(<Links path="/dashboard/x/demo-ext/home" />);
    expect(active()).toBe('true');
    await render(<Links path="/dashboard/x/demo-ext/home/items/1?tab=a" />);
    expect(active()).toBe('true');
    await render(<Links path="/dashboard/x/demo-ext/homes" />);
    expect(active()).toBe('false');
    await render(<Links path="/dashboard/insights" />);
    expect(active()).toBe('false');
    await render(<Links path={null} />);
    expect(active()).toBe('false');
  });
});
