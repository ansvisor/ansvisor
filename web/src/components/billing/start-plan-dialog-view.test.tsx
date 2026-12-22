import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

/**
 * The start-plan dialog (from the free trial's band): each plan's price and
 * the limits people compare by, what a year saves, and a way to every plan's
 * details on Billing.
 */

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, ...props }: { href: string } & Record<string, unknown>) => (
    <a href={href} {...props} />
  ),
}));

const { StartPlanDialog } = await import('./start-plan-dialog');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const onOpenChange = vi.fn();

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  onOpenChange.mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render(props: Partial<React.ComponentProps<typeof StartPlanDialog>> = {}) {
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <StartPlanDialog open onOpenChange={onOpenChange} cardSaved={false} {...props} />
      </NextIntlClientProvider>,
    ),
  );
}

const way = (id: string) => document.querySelector<HTMLElement>(`[data-way="${id}"]`);
const go = () => document.querySelector<HTMLButtonElement>('[data-start-way]')!;

const plan = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find((el) =>
    el.textContent?.startsWith(name),
  )!;

describe('StartPlanDialog', () => {
  it("shows each plan's price and the limits people compare plans by", async () => {
    await render();
    expect(plan('Starter').textContent).toContain('$49 / month');
    expect(plan('Starter').textContent).toContain('50 prompts');
    expect(plan('Starter').textContent).toContain('2 AI platforms');
    expect(plan('Starter').textContent).toContain('1 brand');
    expect(plan('Growth').textContent).toContain('$249 / month');
    expect(plan('Growth').textContent).toContain('4 brands');
  });

  it('shows yearly prices, and what a year saves, by the billing period', async () => {
    await render();
    expect(document.body.textContent).toContain('Yearly saves 20%');
    const yearly = [...document.querySelectorAll<HTMLElement>('button')].find(
      (b) => b.textContent === 'Yearly',
    )!;
    await act(async () => yearly.click());
    expect(plan('Starter').textContent).toContain('$470 / year');
    expect(plan('Growth').textContent).toContain('$2,390 / year');
  });

  it('offers the one-time extension first, then starting now, then keeping the trial', async () => {
    await render({ extendable: true, trialEndsAt: '2026-12-29T10:00:00Z', trialPlan: 'growth' });
    const ways = [...document.querySelectorAll<HTMLElement>('[data-way]')].map(
      (el) => el.dataset.way,
    );
    expect(ways).toEqual(['extend', 'now', 'keep']);
    expect(document.body.textContent).toContain('Keep going with Ansvisor');
    // Extending is picked first, for the plan the trial is for.
    expect(way('extend')!.getAttribute('aria-checked')).toBe('true');
    expect(way('extend')!.textContent).toContain('Add a card · 14-day trial');
    expect(way('extend')!.textContent).toContain('Once');
    expect(way('extend')!.textContent).toContain(
      '7 more days, up to 50 prompts on 5 platforms. You pay $0 today and $249 on Jan 5.',
    );
    expect(way('now')!.textContent).toContain('Start Growth now');
    expect(way('now')!.textContent).toContain('$124.50');
    expect(way('keep')!.textContent).toContain('25 prompts until Dec 29');
    expect(go().textContent).toBe('Add card');
    expect(document.body.textContent).toContain('no charge before Jan 5');
  });

  it('can sell either plan: the extension follows the plan picked', async () => {
    await render({ extendable: true, trialEndsAt: '2026-12-29T10:00:00Z', trialPlan: 'growth' });
    await act(async () => plan('Starter').click());
    expect(way('extend')!.textContent).toContain('up to 50 prompts on 2 platforms');
    expect(way('extend')!.textContent).toContain('$49 on Jan 5');
    expect(way('now')!.textContent).toContain('Start Starter now');
  });

  it('sends the way picked to add-card, and closes on Keep the free trial', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({}) }));
    vi.stubGlobal('fetch', fetchMock);
    await render({ extendable: true, trialEndsAt: '2026-12-29T10:00:00Z', trialPlan: 'growth' });
    await act(async () => go().click());
    expect(
      JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body),
    ).toEqual({
      planId: 'growth',
      interval: 'month',
      start: 'extend',
    });
    await act(async () => way('keep')!.click());
    expect(go().textContent).toBe('Keep trial');
    await act(async () => go().click());
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('offers only starting now once the extension was used', async () => {
    await render({ extendable: false, cardSaved: true, trialEndsAt: '2027-01-05T10:00:00Z' });
    expect(document.querySelector('[data-way]')).toBeNull();
    expect(go().dataset.startWay).toBe('now');
    expect(document.body.textContent).toContain('Start your plan');
  });

  it("links to every plan's details on Billing, closing the dialog", async () => {
    await render();
    const link = document.querySelector<HTMLAnchorElement>('[data-plan-details]')!;
    expect(link.textContent).toBe('See all plan details');
    expect(link.getAttribute('href')).toBe('/dashboard/settings/billing?view=plans');
    await act(async () => link.click());
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
