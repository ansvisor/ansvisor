import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';

/**
 * Action Center › Agents' pages: seen when opened, under the Action
 * Center's header and tabs, at Agent Center's addresses; a page's own header
 * actions at the tabs' right.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

vi.mock('@/components/chat/agents/agents-seen', () => ({
  AgentsSeen: () => <i data-testid="seen" />,
}));
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: ReactNode }) => <header>{children}</header>,
}));
vi.mock('@/components/action-center/action-center-tabs', () => ({
  ActionCenterTabs: ({ actions }: { actions?: ReactNode }) => (
    <div data-testid="tabs-row">
      <nav data-testid="tabs" />
      {actions}
    </div>
  ),
}));

const { default: AgentCenterLayout } = await import('./layout');
const { AgentsTabActions } = await import('@/components/action-center/agents-tab-slot');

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

async function draw(children: ReactNode = <p data-testid="agents-page">Agent Center</p>) {
  const tree = AgentCenterLayout({ children });
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        {tree}
      </NextIntlClientProvider>,
    );
  });
}

describe('Agent Center’s layout', () => {
  it('puts the Action Center’s title, as every tab shows it, and the tabs above the page', async () => {
    await draw();
    expect(container.querySelector('[data-testid="seen"]')).not.toBeNull();
    // One title for the area; Agents follows it for screen readers only.
    const h1 = container.querySelector('h1')!;
    expect(h1.textContent).toBe('Action Center: Agents');
    expect(h1.querySelector('.sr-only')?.textContent).toBe(': Agents');
    expect(container.textContent).toContain('Agents do recurring work for you.');
    const frame = container.querySelector('[data-frame="action-center"]')!;
    const tabs = frame.querySelector('[data-testid="tabs"]')!;
    const page = frame.querySelector('[data-testid="agents-page"]')!;
    expect(tabs.compareDocumentPosition(page) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('puts a page’s own header actions at the tabs’ right, not in the page', async () => {
    await draw(
      <section data-testid="agents-page">
        <AgentsTabActions>
          <button type="button" data-action="agents.new">
            New agent
          </button>
        </AgentsTabActions>
      </section>,
    );
    const link = container.querySelector('[data-action="agents.new"]')!;
    expect(link.closest('[data-slot="agents-actions"]')).not.toBeNull();
    expect(link.closest('[data-testid="tabs-row"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="agents-page"]')!.contains(link)).toBe(false);
  });
});
