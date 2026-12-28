import { act, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../messages/en.json';
import { RoleProvider, type TeamRole } from '@/components/providers/role-provider';
import { AgentsTabSlotContext } from '@/components/action-center/agents-tab-slot';

/**
 * Agent Center's header actions (the redesign's header): Ask Chat to make
 * one as an icon named on hover, with what it does under its name, and New
 * agent the one word button, both at the Action Center tabs' right. Readers
 * get neither.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const { track } = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock('@/lib/analytics', () => ({ track }));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (
    select: (state: { brands: never[]; activeBrandId: null; loaded: true }) => unknown,
  ) => select({ brands: [], activeBrandId: null, loaded: true }),
}));
// The lists have their own tests: here, the page's header actions.
vi.mock('./agents-list', () => ({ AgentsList: () => <div data-testid="yours" /> }));
vi.mock('./chat-made-agents', () => ({ ChatMadeAgents: () => null }));
vi.mock('./ready-agents', () => ({ ReadyAgents: () => <div data-testid="ready" /> }));
vi.mock('@/components/chat-access/ask-admin-button', () => ({ AskAdminButton: () => null }));

const { AgentCenter } = await import('./agent-center');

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
  track.mockReset();
});

/** The Action Center's tabs row as AgentsTabFrame draws it: its right holds the slot. */
function Frame({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <AgentsTabSlotContext.Provider value={slot}>
      <div data-testid="tabs-row">
        <div ref={setSlot} data-slot="agents-actions" />
      </div>
      <main>{children}</main>
    </AgentsTabSlotContext.Provider>
  );
}

async function draw(role: TeamRole) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <RoleProvider role={role}>
          <Frame>
            <AgentCenter now={new Date('2026-11-30T09:00:00Z')} timeZone="UTC" />
          </Frame>
        </RoleProvider>
      </NextIntlClientProvider>,
    );
  });
}

const action = (name: string) =>
  container.querySelector<HTMLAnchorElement>(`[data-action="${name}"]`);

describe('Agent Center’s header actions', () => {
  it('puts Ask Chat as an icon and New agent as the word button at the tabs’ right', async () => {
    await draw('admin');
    const slot = container.querySelector('[data-slot="agents-actions"]')!;
    const ask = action('agents.askChat')!;
    const add = action('agents.new')!;
    expect(slot.contains(ask) && slot.contains(add)).toBe(true);
    expect(container.querySelector('main')!.contains(ask)).toBe(false);

    // Ask Chat: an icon, named for screen readers and on hover, with what it does.
    expect(ask.textContent).toBe('');
    expect(ask.getAttribute('aria-label')).toBe('Ask Chat to make one');
    expect(ask.closest('[data-slot="header-icon-action"]')).not.toBeNull();
    const described = document.getElementById(ask.getAttribute('aria-describedby')!);
    expect(described?.textContent).toBe(messages.chatAgents.center.askChatTip);
    expect(ask.getAttribute('href')).toBe(
      `/dashboard/chat?${new URLSearchParams({ compose: messages.chatAgents.center.askChatText })}`,
    );
    // jsdom can't follow the link: the click is kept from navigating.
    ask.addEventListener('click', (event) => event.preventDefault());
    act(() => ask.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
    expect(track).toHaveBeenCalledWith('agents_ask_chat_clicked');

    // New agent: the one word button, after it.
    expect(add.textContent).toBe('New agent');
    expect(add.getAttribute('href')).toBe('/dashboard/agents/new');
    expect(ask.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('gives Analysts and Agency partners neither, and the read-only line', async () => {
    for (const role of ['analyst', 'agency_partner'] as const) {
      await draw(role);
      expect(action('agents.askChat')).toBeNull();
      expect(action('agents.new')).toBeNull();
      expect(container.querySelector('[data-slot="agents-read-only"]')).not.toBeNull();
    }
  });
});
