import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';

/**
 * Ads' early access (owner, 2027-01-02): every tab as it is once Ads is open,
 * filled with an example, on any plan. Nothing is read from the API or saved:
 * the buttons ask for access. No other ad platform is named.
 */

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => {
    throw new Error('the example asks the server for nothing');
  },
}));
vi.mock('@/lib/actions/purchase-requests', () => ({ requestEarlyAccess: vi.fn() }));
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const seen = vi.hoisted(() => vi.fn());
vi.mock('@/components/chat/panel/chat-panel-context', () => ({
  useChatPageContext: seen,
  useChatPanel: () => null,
}));
vi.mock('@/hooks/use-user-role', () => ({
  useUserRole: () => ({ canManage: true, canAdmin: true }),
}));
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });

const { EarlyAccess } = await import('@/components/early-access/early-access');
const { PlanProvider } = await import('@/components/providers/plan-provider');
const { AdsView } = await import('./_ads-view');
const { forgetKept } = await import('@/lib/kept-reads');
const { useBrandStore } = await import('@/stores/use-brand-store');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const fetched = vi.fn();

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', fetched);
  forgetKept();
  window.history.replaceState(null, '', '/dashboard/ads');
  useBrandStore.setState({ brands: [], activeBrandId: 'b1' });
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <PlanProvider planId="starter" subscriptionStatus="trialing">
          <EarlyAccess area="ads_access" asked={false}>
            <AdsView />
          </EarlyAccess>
        </PlanProvider>
      </NextIntlClientProvider>,
    );
  });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const action = (name: string, nth = 0) =>
  document.querySelectorAll<HTMLElement>(`[data-action="${name}"]`)[nth];
const press = (name: string, nth?: number) =>
  act(async () => {
    action(name, nth).click();
  });
const openTab = (tab: string) =>
  act(async () => {
    document.querySelector<HTMLElement>(`[data-action="ads.tab"][data-tab="${tab}"]`)!.click();
  });
const dialog = () => document.querySelector('[data-slot="early-access-dialog"]');

it('fills every tab on a trial, with no lock, no plan to buy and no other platform', async () => {
  const shown: Record<string, string> = {};
  for (const tab of ['ov', 'op', 'cmp', 'con']) {
    await openTab(tab);
    shown[tab] = container.textContent!;
    expect(
      container.querySelector('[data-slot="upgrade-card"], [data-slot="ads-plan"]'),
    ).toBeNull();
  }
  expect(shown.ov).toContain('Ask for access');
  expect(shown.ov).toContain('11 prompts');
  expect(shown.op).toContain('Best running shoes for flat feet');
  expect(shown.cmp).toContain('Trail running');
  expect(shown.con).toContain('Nike');
  expect(Object.values(shown).join(' ')).not.toMatch(
    /Google Ads|Microsoft|Meta|LinkedIn|later|Coming/i,
  );
  expect(fetched).not.toHaveBeenCalled();
  // Chat would take the example for the brand's.
  expect(seen.mock.calls.every(([page]) => page === null)).toBe(true);
});

it('shows conversions ChatGPT Ads does not give as not measured, never as 0', async () => {
  await openTab('cmp');
  const cells = [...container.querySelector('[data-slot="ads-campaign"]')!.querySelectorAll('td')];
  expect(cells.slice(-2).map((td) => td.textContent)).toEqual(['—', '—']);
});

it.each([
  ['conn.chatgpt.connect', 'con'],
  ['conn.chatgpt.disconnect', 'con'],
  ['conn.manage', 'con'],
])('asks for access on %s, before any key is typed', async (name, tab) => {
  await openTab(tab);
  await press(name);
  expect(dialog()?.textContent).toContain(messages.earlyAccess.dialog.ads_access);
  expect(document.querySelector('#chatgpt-ads-key')).toBeNull();
});

it.each(['ads.earnTask', 'ads.copyAd', 'ads.copyBrief', 'ads.doBoth'])(
  'opens a prompt with its answers and its ad, and asks for access on %s',
  async (name) => {
    await openTab('op');
    await press('ads.openOpportunity');
    expect(document.querySelectorAll('[data-slot="ads-answer"]')).toHaveLength(3);
    expect(document.querySelectorAll('[data-slot="ads-draft"]')).toHaveLength(1);
    expect(dialog()).toBeNull();
    await press(name);
    expect(dialog()).not.toBeNull();
  },
);
