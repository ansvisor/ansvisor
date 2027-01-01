import { act, type ComponentProps, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { ContentUsage } from '@/lib/content-usage';

/**
 * The content usage card and its Add pack window (#3872): the content packs,
 * reached from the card also once a limit is used up, paid in two steps from
 * the card on file. The server actions are mocked.
 */

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
  useRouter: () => ({ refresh: vi.fn() }),
}));
const addOns = vi.hoisted(() => ({ readPlanAddOns: vi.fn(), applyAddOnChange: vi.fn() }));
vi.mock('@/lib/actions/plan-add-ons', () => addOns);
vi.mock('@/lib/actions/add-ons', () => ({}));
vi.mock('@/lib/actions/chat-access-requests', () => ({ requestAccess: vi.fn() }));
const chat = vi.hoisted(() => ({ on: true }));
vi.mock('@/components/providers/chat-agentic-provider', () => ({ useChatAgentic: () => chat.on }));

const { ContentUsageCard } = await import('./content-usage-card');
const { PlanProvider } = await import('@/components/providers/plan-provider');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const view = (state = 'open') => ({
  ok: true,
  addOns: {
    state,
    buyState: state,
    currency: 'usd',
    current: { trackingUnits: 100, extraBrands: 1 },
    topUps: [
      { multiplier: 5, priceCents: 3900, briefs: 50, opportunities: 50, siteAudits: 100 },
      { multiplier: 10, priceCents: 6900, briefs: 100, opportunities: 100, siteAudits: 200 },
      { multiplier: 20, priceCents: 12900, briefs: 200, opportunities: 200, siteAudits: 400 },
    ],
    renewsOn: '2027-01-14T10:00:00.000Z',
    packsUntil: '2027-01-14T10:00:00.000Z',
    simulations: null,
  },
});

/** Growth with its opportunities used up and briefs left. */
const usage = (over: Partial<ContentUsage> = {}): ContentUsage => ({
  plan: 'growth',
  planName: 'Growth',
  periodStart: '2026-12-14T00:00:00.000Z',
  periodEnd: '2027-01-14T00:00:00.000Z',
  opportunities: { used: 50, limit: 50, remaining: 0, perRequest: 5, faqPagesPerContent: 3 },
  briefs: { used: 31, limit: 50, remaining: 19 },
  ...over,
});

let container: HTMLDivElement;
let root: Root;
const onBought = vi.fn();

async function render(
  of: ContentUsage = usage(),
  plan: Partial<ComponentProps<typeof PlanProvider>> = {},
) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <PlanProvider planId="growth" {...plan}>
          <ContentUsageCard usage={of} onBought={onBought} />
        </PlanProvider>
      </NextIntlClientProvider>,
    );
  });
}
const button = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent?.trim() === label,
  );
async function click(el: HTMLElement | undefined) {
  await act(async () => el!.click());
  await act(async () => {});
}
const packWindow = () => document.querySelector<HTMLElement>('[data-slot="content-pack-window"]');
const packs = () => [
  ...(packWindow()?.querySelectorAll<HTMLElement>('[data-slot="content-pack-size"]') ?? []),
];
const byLabel = (name: string) =>
  packWindow()!.querySelector<HTMLElement>(`button[aria-label="${name}"]`)!;

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
  chat.on = true;
  onBought.mockReset();
  addOns.readPlanAddOns.mockReset().mockResolvedValue(view());
  addOns.applyAddOnChange.mockReset().mockResolvedValue({ ok: true, changed: true });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('Add pack on the content usage card', () => {
  it('opens the content packs once a limit is reached, one of the middle size picked', async () => {
    await render();
    expect(container.textContent).toContain('Limit reached');
    await click(button('Add pack'));
    expect(packWindow()?.textContent).toContain(
      'Anyone can export the data. We turn it into content AI can cite.',
    );
    expect(packs().map((p) => p.textContent?.match(/^(Small|Medium|Large)\$\d+/)?.[0])).toEqual([
      // The price, then how many: one Medium.
      'Small$390',
      'Medium$691',
      'Large$1290',
    ]);
    expect(packs().map((p) => p.querySelector('[aria-live]')?.textContent)).toEqual([
      '0',
      '1',
      '0',
    ]);
    expect(packs()[2].textContent).toContain('1,000 optimized pages');
  });

  it('charges nothing before the second Pay, then reads the allowance again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await render();
    await click(button('Add pack'));
    await click(byLabel('One Medium pack fewer'));
    await click(byLabel('One Small pack more'));
    await click(button('Pay $39'));
    expect(addOns.applyAddOnChange).not.toHaveBeenCalled();
    expect(packWindow()?.textContent).toContain('Pay $39 now, from the card on file?');
    await click(button('Pay $39'));
    expect(addOns.applyAddOnChange).toHaveBeenCalledExactlyOnceWith({
      trackingUnits: 100,
      extraBrands: 1,
      packs: { '5': 1 },
      packsOnly: true,
    });
    expect(packWindow()?.textContent).toContain('Pack bought.');
    expect(onBought).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTime(5_000));
    expect(onBought).toHaveBeenCalledOnce();
  });

  it('pays several sizes and quantities at once', async () => {
    await render();
    await click(button('Add pack'));
    await click(byLabel('One Medium pack more'));
    await click(byLabel('One Large pack more'));
    await click(button('Pay $267'));
    expect(packWindow()?.textContent).toContain(
      'Content pack · Medium × 2, Content pack · LargePay $267 now, from the card on file?',
    );
    await click(button('Pay $267'));
    expect(addOns.applyAddOnChange).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ packs: { '10': 2, '20': 1 }, packsOnly: true }),
    );
    expect(packWindow()?.textContent).toContain('Packs bought.');
  });

  it('lets other members see the packs and ask an Admin, not pay', async () => {
    addOns.readPlanAddOns.mockResolvedValue(view('not_admin'));
    await render();
    await click(button('Add pack'));
    expect(packs()).toHaveLength(3);
    expect(packs().every((p) => [...p.querySelectorAll('button')].every((b) => b.disabled))).toBe(
      true,
    );
    expect(button('Pay $69')).toBeUndefined();
    expect(button('Ask your Admin')).toBeDefined();
  });

  it('is there before the limit too', async () => {
    await render(usage({ opportunities: { used: 3, limit: 50, remaining: 47, perRequest: 5 } }));
    expect(button('Add pack')).toBeDefined();
  });

  it('is not there where no pack is sold: Starter, a trial, an ended plan, self-hosted', async () => {
    await render(usage({ plan: 'starter', planName: 'Starter' }), { planId: 'starter' });
    expect(button('Add pack')).toBeUndefined();
    expect(container.textContent).toContain('Upgrade plan');
    await render(usage(), { trialEndsAt: '2026-12-30T00:00:00.000Z' });
    expect(button('Add pack')).toBeUndefined();
    await render(usage({ noPlan: true }), { subscriptionActive: false });
    expect(button('Add pack')).toBeUndefined();
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    await render();
    expect(button('Add pack')).toBeUndefined();
  });
});
