import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';

/** Customer Simulation's early access: an example to look through, and a button to ask for it. */

const ask = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/purchase-requests', () => ({ requestEarlyAccess: ask }));
vi.mock('@/components/providers/upgrade-gate', () => ({
  useUpgradeGate: () => ({ openUpgrade: vi.fn(), guard: (fn: unknown) => fn }),
}));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: {} }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => ({ canManage: true }) }));
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });

const { SimulationEarlyAccess } = await import('./_early-access');
const { useBrandStore } = await import('@/stores/use-brand-store');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  ask.mockReset().mockResolvedValue({ ok: true, email: 'ana@shop.test' });
  useBrandStore.setState({ brands: [], activeBrandId: 'b1' });
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const press = (name: string) =>
  act(async () =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === name)!.click(),
  );

it('has three tabs of a made-up brand to look through, and asks for the real one', async () => {
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <SimulationEarlyAccess asked={false} />
      </NextIntlClientProvider>,
    ),
  );
  const text = () => container.textContent;
  expect(text()).toContain('A made-up brand');
  for (const part of ['91', '900', 'Peakarra']) expect(text()).toContain(part);
  await press(messages.simulation.tabs.setup);
  expect(text()).toContain('Camping with family');
  expect(text()).toContain('40 agents');
  await press(messages.simulation.tabs.map);
  expect(text()).toContain('3-season or 4-season tent?');
  await press('Ask for access');
  expect(ask).toHaveBeenCalledWith('b1', 'simulation_access');
  expect(text()).toContain('Your request reached us');
});
