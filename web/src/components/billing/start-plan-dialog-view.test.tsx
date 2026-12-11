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

async function render() {
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <StartPlanDialog open onOpenChange={onOpenChange} cardSaved={false} />
      </NextIntlClientProvider>,
    ),
  );
}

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

  it('names the plan picked on Just save a card, the one that starts when the trial ends', async () => {
    await render();
    const saveCard = () =>
      [...document.querySelectorAll<HTMLElement>('button')].find((b) =>
        b.textContent?.startsWith('Just save a card'),
      )!;
    expect(saveCard().textContent).toBe('Just save a card: Starter starts when the trial ends');
    await act(async () => plan('Growth').click());
    expect(saveCard().textContent).toBe('Just save a card: Growth starts when the trial ends');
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
