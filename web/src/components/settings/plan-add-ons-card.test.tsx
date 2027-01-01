import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { PlanAddOnsView } from '@/lib/actions/plan-add-ons';
import { PlanProvider } from '@/components/providers/plan-provider';

/**
 * Settings › Billing › Add more to your plan (00546): Growth's extra
 * tracking, brands and AI top-ups, picked together, reviewed with Stripe's
 * figures and paid once. The server actions are mocked.
 */

const api = vi.hoisted(() => ({
  read: vi.fn(),
  preview: vi.fn(),
  apply: vi.fn(),
}));
vi.mock('@/lib/actions/plan-add-ons', () => ({
  readPlanAddOns: api.read,
  previewAddOnChange: api.preview,
  applyAddOnChange: api.apply,
}));
vi.mock('@/lib/actions/add-ons', () => ({}));
const refresh = vi.hoisted(() => vi.fn());
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ refresh }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

const { PlanAddOnsCard } = await import('./plan-add-ons-card');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const VIEW: PlanAddOnsView = {
  state: 'open',
  interval: 'month',
  currency: 'usd',
  base: { prompts: 200, brands: 4 },
  current: { trackingUnits: 0, extraBrands: 0 },
  tiers: [
    { units: 100, priceCents: 7500, contactSales: false },
    { units: 1000, priceCents: 65900, contactSales: false },
    { units: 5000, priceCents: 289900, contactSales: true },
  ],
  brandPriceCents: 2500,
  topUps: [
    { multiplier: 5, priceCents: 3900, briefs: 50, opportunities: 50, siteAudits: 100 },
    { multiplier: 10, priceCents: 6900, briefs: 100, opportunities: 100, siteAudits: 200 },
  ],
  renewsOn: '2026-11-29T10:00:00.000Z',
  packsUntil: '2026-11-29T10:00:00.000Z',
  simulations: null,
  buyState: 'open',
  planId: 'growth',
  planPriceCents: 24900,
  slots: null,
};

const SLOTS: NonNullable<PlanAddOnsView['slots']> = {
  state: 'open',
  contactSales: false,
  platforms: [
    {
      id: 'chatgpt-web',
      group: 'standard',
      unitCents: 1500,
      unitSlots: 100,
      included: 250,
      units: 0,
      maxUnits: 20,
      inUse: 120,
    },
    {
      id: 'claude-web',
      group: 'signed_in',
      unitCents: 6000,
      unitSlots: 100,
      included: 0,
      units: 0,
      maxUnits: 20,
      inUse: 0,
    },
  ],
};

/** Enterprise: no price, nothing to buy; what it holds can be lowered. */
const CONTRACT_SLOTS: typeof SLOTS = {
  ...SLOTS,
  contactSales: true,
  platforms: SLOTS.platforms.map((p) => ({ ...p, unitCents: 0, maxUnits: 0 })),
};

const SLOTS_PRICE = { listCents: 0, percentOff: 0, discountCents: 0, next: null };

let container: HTMLDivElement;
let root: Root;

async function render(view: Partial<PlanAddOnsView> | null = {}, locale = 'en') {
  api.read.mockResolvedValue(
    view === null ? { ok: false, failure: 'failed' } : { ok: true, addOns: { ...VIEW, ...view } },
  );
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale={locale} messages={messages}>
        <PlanAddOnsCard />
      </NextIntlClientProvider>,
    );
  });
}

const byText = (text: string) =>
  [...document.querySelectorAll<HTMLElement>('button, a')].find((el) =>
    el.textContent?.includes(text),
  );
const label = (name: string) =>
  document.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
async function click(el: HTMLElement | undefined) {
  await act(async () => {
    el!.click();
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState(null, '', '/dashboard/settings/billing');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('the add-ons card', () => {
  it('lists the tiers with None and Contact sales, and the brands', async () => {
    await render();
    const text = container.textContent ?? '';
    expect(text).toContain('Extra brands');
    expect(text).toContain('+100 prompt locations$75/mo');
    expect(text).toContain('None');
    expect(byText('+5,000 prompt locations')?.getAttribute('href')).toContain('contact');
    expect(text).toContain('$25 a month per brand');
    expect(text).toContain("One payment · until Nov 29, 2026 · doesn't renew");
  });

  it('shows the top-ups as content packs, each with what it is enough for, none picked', async () => {
    await render();
    const text = container.textContent ?? '';
    expect(text).toContain('Anyone can export the data. We turn it into content AI can cite.');
    const packs = [
      ...document.querySelectorAll(
        '[role="group"][aria-label="Content packs"] [data-slot="content-pack-size"]',
      ),
    ] as HTMLElement[];
    expect(packs.map((p) => p.textContent)).toEqual([
      'Small$390Roughly, one of these125 new pages250 optimized pages150 pages with FAQsAlso +50 content opportunities and +50 briefs+100 Site Audits',
      'Medium$690Roughly, one of these250 new pages500 optimized pages300 pages with FAQsAlso +100 content opportunities and +100 briefs+200 Site Audits',
    ]);
    const cart = () => document.querySelector('[data-slot="add-ons-cart"]')!.textContent;
    // The cart is paid as one, so nothing is in it until it's added.
    expect(cart()).not.toContain('Content pack');
    expect(label('One Medium pack fewer').disabled).toBe(true);
    await click(label('One Medium pack more'));
    expect(cart()).toContain('Content pack · MediumUntil Nov 29, 2026−+$69 once');
    await click(label('One Medium pack more'));
    expect(cart()).toContain('Content pack · Medium × 2Until Nov 29, 2026−+$138 once');
    await click(label('One Medium pack fewer'));
    await click(label('One Medium pack fewer'));
    expect(cart()).not.toContain('Content pack');
    // How far a pack goes is on the (i).
    const info = document.querySelector('button[aria-label="What a pack covers"]')!;
    expect(document.getElementById(info.getAttribute('aria-describedby')!)!.textContent).toContain(
      'Every 3 pages with FAQs also use one of its content opportunities.',
    );
  });

  it('ends a pack with the billing month on a yearly plan, not at its renewal', async () => {
    await render({ interval: 'year', renewsOn: '2027-06-29T10:00:00.000Z' });
    await click(label('One Medium pack more'));
    const cart = document.querySelector('[data-slot="add-ons-cart"]')!.textContent;
    expect(container.textContent).toContain("One payment · until Nov 29, 2026 · doesn't renew");
    expect(cart).toContain('Content pack · MediumUntil Nov 29, 2026');
    expect(container.textContent).not.toContain('Jun 29, 2027');
  });

  it('writes the renewal day in the interface language', async () => {
    await render({}, 'tr');
    expect(container.textContent).toContain('One payment · until 29 Kas 2026');
  });

  it('says what is due today on the button, and marks the plan as already paid', async () => {
    api.preview.mockResolvedValue({
      ok: true,
      changed: true,
      limits: { prompts: 200, brands: 5 },
      dueTodayCents: 4688,
      totalCents: 27400,
      currency: 'usd',
      interval: 'month',
      prorationDate: 1_800_000_000,
      slots: {},
      slotsPrice: SLOTS_PRICE,
      slotsWaiting: [],
    });
    await render();
    expect(container.textContent).toContain('Already in your subscription · no change');
    await click(document.querySelector<HTMLElement>('[aria-label="One brand more"]')!);
    // Before Stripe answers, the button doesn't guess an amount.
    expect(byText('Review and pay')?.textContent).toBe('Review and pay');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 700));
    });
    expect(api.preview).toHaveBeenCalledWith({ trackingUnits: 0, extraBrands: 1, packs: {} });
    expect(byText('Review and pay')?.textContent).toBe('Review and pay $46.88');
    expect(container.textContent).toContain(
      'Due today: $46.88, only for the days left until Nov 29, 2026. From Nov 29, 2026, you pay the monthly total above.',
    );
  });

  it('reviews the whole cart with Stripe’s figures, then pays it once', async () => {
    api.preview.mockResolvedValue({
      ok: true,
      changed: true,
      limits: { prompts: 1200, brands: 7 },
      dueTodayCents: 55800,
      totalCents: 98300,
      currency: 'usd',
      interval: 'month',
      prorationDate: 1_800_000_000,
      slots: {},
      slotsPrice: SLOTS_PRICE,
      slotsWaiting: [],
    });
    api.apply.mockResolvedValue({ ok: true, changed: true, limits: { prompts: 1200, brands: 7 } });
    await render();
    await click(byText('+1,000 prompt locations'));
    for (let i = 0; i < 3; i++)
      await click(document.querySelector<HTMLElement>('[aria-label="One brand more"]')!);
    await click(label('One Medium pack more'));
    expect(container.textContent).toContain('Monthly total from the next renewal $983/mo');

    await click(byText('Review and pay'));
    expect(api.preview).toHaveBeenCalledWith({
      trackingUnits: 1000,
      extraBrands: 3,
      packs: { '10': 1 },
    });
    const dialog = document.body.textContent ?? '';
    expect(dialog).toContain('Due today$558');
    // Both kinds are in the cart, and nothing is lowered.
    expect(dialog).toContain(
      'The rest of this period for slots, extra tracking and brands, and packs in full.',
    );
    expect(dialog).not.toContain('leave a credit for your next invoices');
    expect(dialog).toContain('$983 a month');

    await click(byText('Pay $558'));
    expect(api.apply).toHaveBeenCalledWith({
      trackingUnits: 1000,
      extraBrands: 3,
      packs: { '10': 1 },
      prorationDate: 1_800_000_000,
    });
    expect(refresh).toHaveBeenCalled();
    expect(api.read).toHaveBeenCalledTimes(2);
    // After the reload that shows the new add-ons, the cart still says what was paid.
    const notice = container.querySelector('[data-slot="add-ons-notice"]')!;
    expect(notice.getAttribute('role')).toBe('status');
    expect(notice.textContent).toContain('Payment complete');
    expect(notice.textContent).toContain('Added: 3 brands, Extra tracking, Content pack · Medium.');
    expect(notice.textContent).toContain('Charged today: $558.');
  });

  it('takes several packs and sizes, up to 10 of each, and says they are charged once, in full', async () => {
    api.preview.mockResolvedValue({
      ok: true,
      changed: true,
      limits: { prompts: 200, brands: 4 },
      dueTodayCents: 46800,
      totalCents: 24900,
      currency: 'usd',
      interval: 'month',
      prorationDate: 1_800_000_000,
      slots: {},
      slotsPrice: SLOTS_PRICE,
      slotsWaiting: [],
    });
    api.apply.mockResolvedValue({ ok: true, changed: true, limits: { prompts: 200, brands: 4 } });
    await render();
    for (let i = 0; i < 12; i++) await click(label('One Small pack more'));
    // Every + of the size stops there, the cart's too.
    const more = document.querySelectorAll<HTMLButtonElement>('[aria-label="One Small pack more"]');
    expect([...more].map((b) => b.disabled)).toEqual([true, true]);
    await click(label('One Small pack fewer'));
    await click(label('One Medium pack more'));
    // Packs alone are their price: said at once, without asking Stripe.
    expect(byText('Review and pay')?.textContent).toBe('Review and pay $420');
    expect(container.textContent).toContain('Due today: $420, charged once, in full.');
    await click(label('One Small pack more'));
    await click(byText('Review and pay'));
    expect(api.preview).toHaveBeenCalledExactlyOnceWith({
      trackingUnits: 0,
      extraBrands: 0,
      packs: { '5': 10, '10': 1 },
    });
    const dialog = document.querySelector('[data-slot="dialog-content"]')!.textContent;
    expect(dialog).toContain('Content pack · Small × 10$390 once');
    expect(dialog).toContain('Content pack · Medium$69 once');
    expect(dialog).toContain('Charged once, in full.');
    expect(dialog).not.toContain('The rest of this period');
    expect(dialog).not.toContain('leave a credit for your next invoices');

    await click(byText('Pay $468'));
    expect(container.querySelector('[data-slot="add-ons-notice"]')!.textContent).toContain(
      'Added: Content pack · Small × 10, Content pack · Medium.',
    );
  });

  it('says what was removed and that nothing more is charged', async () => {
    api.preview.mockResolvedValue({
      ok: true,
      changed: true,
      limits: { prompts: 200, brands: 4 },
      dueTodayCents: -2000,
      totalCents: 24900,
      currency: 'usd',
      interval: 'month',
      prorationDate: 1_800_000_000,
      slots: {},
      slotsPrice: SLOTS_PRICE,
      slotsWaiting: [],
    });
    api.apply.mockResolvedValue({ ok: true, changed: true, limits: { prompts: 200, brands: 4 } });
    await render({ slots: { ...SLOTS, platforms: [{ ...SLOTS.platforms[1], units: 1 }] } });
    await click(document.querySelector<HTMLElement>('[aria-label="100 fewer Claude slots"]')!);
    await click(byText('Review and pay'));
    expect(document.body.textContent).toContain('leave a credit for your next invoices');
    await click(
      [...document.querySelectorAll<HTMLElement>('button')].find(
        (b) => b.textContent === 'Confirm',
      ),
    );
    const notice = container.querySelector('[data-slot="add-ons-notice"]')!;
    expect(notice.textContent).toContain('Change saved');
    expect(notice.textContent).toContain('Removed: 100 Claude slots.');
    expect(notice.textContent).not.toContain('Charged today');
  });

  it('makes a failed payment plain, and nothing changes', async () => {
    api.preview.mockResolvedValue({
      ok: true,
      changed: true,
      limits: { prompts: 200, brands: 5 },
      dueTodayCents: 2500,
      totalCents: 27400,
      currency: 'usd',
      interval: 'month',
      prorationDate: 1_800_000_000,
      slots: {},
      slotsPrice: SLOTS_PRICE,
      slotsWaiting: [],
    });
    api.apply.mockResolvedValue({
      ok: false,
      failure: 'payment_failed',
      message: 'Your card was declined.',
    });
    await render();
    await click(document.querySelector<HTMLElement>('[aria-label="One brand more"]')!);
    await click(byText('Review and pay'));
    await click(
      [...document.querySelectorAll<HTMLElement>('button')].find((b) =>
        b.textContent?.startsWith('Pay'),
      ),
    );
    const notice = container.querySelector('[data-slot="add-ons-notice"]')!;
    expect(notice.getAttribute('role')).toBe('alert');
    expect(notice.textContent).toContain('Not completed: nothing was changed or charged');
    expect(notice.textContent).toContain('Your card was declined.');
    expect(api.read).toHaveBeenCalledTimes(1);
  });

  it('never says nothing was charged when Pay couldn’t be confirmed, and reads again', async () => {
    api.preview.mockResolvedValue({
      ok: true,
      changed: true,
      limits: { prompts: 200, brands: 5 },
      dueTodayCents: 2500,
      totalCents: 27400,
      currency: 'usd',
      interval: 'month',
      prorationDate: 1_800_000_000,
      slots: {},
      slotsPrice: SLOTS_PRICE,
      slotsWaiting: [],
    });
    api.apply.mockResolvedValue({ ok: false, failure: 'unconfirmed' });
    await render();
    await click(document.querySelector<HTMLElement>('[aria-label="One brand more"]')!);
    await click(byText('Review and pay'));
    await click(
      [...document.querySelectorAll<HTMLElement>('button')].find((b) =>
        b.textContent?.startsWith('Pay'),
      ),
    );
    const notice = container.querySelector('[data-slot="add-ons-notice"]')!;
    expect(notice.getAttribute('role')).toBe('alert');
    expect(notice.textContent).toContain('Payment not confirmed');
    expect(notice.textContent).toContain('Check your invoices on Billing before you try again');
    expect(notice.textContent).not.toContain('nothing was changed or charged');
    // It may have gone through: the add-ons are read again, the notice stays.
    expect(api.read).toHaveBeenCalledTimes(2);
  });

  it('says why a change is refused, with the numbers when it is below use', async () => {
    api.preview.mockResolvedValue({
      ok: false,
      failure: 'below_usage',
      inUse: { prompts: 950, brands: 6 },
      limits: { prompts: 300, brands: 6 },
    });
    await render({ current: { trackingUnits: 1000, extraBrands: 2 } });
    await click(byText('+100 prompt locations'));
    await click(byText('Review and pay'));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'You use 950 prompt locations and 6 brands; the new limits are 300 and 6.',
    );
  });

  it('can’t be bought outside an active Growth plan, and says why', async () => {
    await render({ state: 'starter' });
    expect(container.textContent).toContain('Add-ons come with the Growth plan.');
    expect(byText('Review and pay')?.hasAttribute('disabled')).toBe(true);
    expect(byText('+100 prompt locations')?.hasAttribute('disabled')).toBe(true);
  });

  it('leaves buying to admins', async () => {
    await render({ state: 'not_admin' });
    expect(container.textContent).toContain('Only admins change add-ons.');
  });

  it('preselects the next tier from a deep link', async () => {
    window.history.replaceState(null, '', '/dashboard/settings/billing?add=tracking');
    await render({ current: { trackingUnits: 100, extraBrands: 0 } });
    expect(byText('+1,000 prompt locations')?.getAttribute('aria-checked')).toBe('true');
  });

  it('scrolls to itself once read, when a link opened Billing on it', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    window.history.replaceState(null, '', '/dashboard/settings/billing#plan-add-ons');
    await render({});
    expect(scroll).toHaveBeenCalledWith({ block: 'start' });
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  it('picks nothing from the link for one who can’t buy', async () => {
    window.history.replaceState(null, '', '/dashboard/settings/billing?add=tracking');
    await render({ state: 'not_admin', current: { trackingUnits: 100, extraBrands: 0 } });
    expect(byText('+1,000 prompt locations')?.getAttribute('aria-checked')).not.toBe('true');
  });

  it('sells tracking slots in a table, with the volume discount worked out as you pick', async () => {
    await render({ slots: SLOTS });
    const text = () => container.textContent ?? '';
    expect(text()).toContain('Buy extra slots');
    expect(text()).toContain('Growth includes 250 slots on each standard platform.');
    expect(text()).toContain('In your plan');
    // The Extra slots header explains a slot on hover, from an (i) button.
    expect(document.querySelector('th button[aria-label="What is a slot?"]')).not.toBeNull();
    expect(text()).toContain('Extra tracking: $0 a month. Add $1,000 more a month for 2% off');

    const more = document.querySelector<HTMLElement>('[aria-label="100 more Claude slots"]')!;
    for (let i = 0; i < 20; i++) await click(more);
    // $1,200: 2% of the $200 above $1,000 is $4, 0.33%.
    expect(text()).toContain('0.33% off your extra tracking: $3.96 off $1,200 a month.');
    expect(text()).toContain('Add $1,800 more a month for 3% off the part above $3,000.');
    // Rows keep the list price; the discount is a line of the cart.
    const row = document.querySelector('tr[data-platform="claude-web"]')!.textContent ?? '';
    expect(row).toContain('$60$1,200');
    // The cart: what the plan will have, and the monthly total.
    const cart = document.querySelector('[data-slot="add-ons-cart"]')!.textContent ?? '';
    expect(cart).toContain('Growth planAlready in your subscription · no change$249/mo');
    expect(cart).toContain('Claude extra tracking2,000 slots');
    expect(cart).toContain('$1,200/mo');
    expect(cart).toContain('Volume discount (0.33%)−$3.96/mo');
    expect(cart).toContain('Monthly total from the next renewal $1,445.04/mo');

    api.preview.mockResolvedValue({
      ok: true,
      changed: true,
      limits: { prompts: 200, brands: 4 },
      slots: { 'chatgpt-web': 250, 'claude-web': 2000 },
      slotsPrice: { listCents: 120000, percentOff: 0.33, discountCents: 396, next: null },
      slotsWaiting: [],
      dueTodayCents: 30000,
      totalCents: 78700,
      currency: 'usd',
      interval: 'month',
      prorationDate: 1_800_000_000,
    });
    await click(byText('Review and pay'));
    expect(api.preview).toHaveBeenCalledWith({
      trackingUnits: 0,
      extraBrands: 0,
      packs: {},
      slots: { 'chatgpt-web': 0, 'claude-web': 20 },
    });
    const dialog = document.body.textContent ?? '';
    expect(dialog).toContain('Claude slots2,000 (+2,000 added)');
    expect(dialog).toContain('The rest of this period for slots, extra tracking and brands.');
    expect(dialog).not.toContain('a content pack in full');
    expect(dialog).not.toContain('leave a credit for your next invoices');
    expect(dialog).toContain('Volume discount (0.33%)−$3.96 a month');
  });

  it('shows the volume discount as a step bar, filled to the extra tracking picked, with the next step', async () => {
    await render({ slots: SLOTS });
    const fill = () =>
      document.querySelector<HTMLElement>('[data-slot="slots-step-fill"]')!.style.width;
    const steps = () =>
      [...document.querySelectorAll('[data-slot="slots-step-bar"] ol li')].map((li) => [
        li.textContent,
        li.getAttribute('aria-current'),
      ]);
    expect(fill()).toBe('0%');
    expect(steps()).toEqual([
      ['$0base', null],
      ['$1,0002% off', null],
      ['$3,0003% off', null],
      ['$6,0005% off', null],
    ]);
    expect(container.textContent).toContain(
      'Add $1,000 more a month for 2% off the part above $1,000.',
    );

    const more = document.querySelector<HTMLElement>('[aria-label="100 more Claude slots"]')!;
    for (let i = 0; i < 20; i++) await click(more);
    // $1,200 a month: the first stretch full, then $200 of the $2,000 to the next step.
    expect(fill()).toBe('27.5%');
    expect(steps()[1]).toEqual(['$1,0002% off', 'step']);
    expect(container.textContent).toContain(
      'Add $1,800 more a month for 3% off the part above $3,000.',
    );
    // How the steps work, on the (i) beside it, a step a sentence.
    const how = document.querySelector<HTMLElement>(
      'button[aria-label="How the volume discount works"]',
    )!;
    expect(document.getElementById(how.getAttribute('aria-describedby')!)!.textContent).toBe(
      'Each step takes its rate off the part above it: 2% off above $1,000/mo. 3% off above $3,000/mo. 5% off above $6,000/mo.',
    );
  });

  it('lists the platforms in the plan, then those to add, with the same columns and steppers', async () => {
    await render({ slots: SLOTS });
    const group = (slot: string) =>
      [...document.querySelectorAll(`tbody[data-slot="${slot}"] tr`)].map(
        (tr) => tr.getAttribute('data-platform') ?? tr.textContent,
      );
    expect(group('slots-included')).toEqual(['Included in your plan', 'chatgpt-web']);
    expect(group('slots-add')).toEqual(['Add a platform', 'claude-web']);
    for (const platform of ['ChatGPT', 'Claude']) {
      expect(document.querySelector(`[aria-label="100 more ${platform} slots"]`)).not.toBeNull();
      expect(document.querySelector(`[aria-label="100 fewer ${platform} slots"]`)).not.toBeNull();
      expect(document.querySelector(`[aria-label="Extra slots on ${platform}"]`)).not.toBeNull();
    }
    expect(document.querySelectorAll('thead th')).toHaveLength(5);
  });

  it('says the slots in short, what a slot is on the (i), and asks to pay once', async () => {
    await render({ slots: SLOTS });
    const description = container.querySelector(
      '[data-slot="plan-slots"] [data-slot="card-description"]',
    )!;
    expect(description.querySelector('span')?.textContent).toBe(
      'Growth includes 250 slots on each standard platform.',
    );
    const tip = description.querySelector<HTMLElement>('button[aria-label="What is a slot?"]')!;
    expect(document.getElementById(tip.getAttribute('aria-describedby')!)!.textContent).toBe(
      'Choose extra slots on any platform; you can lower any of them, down to 0. 1 slot = 1 prompt tracked in 1 location on that platform, every day.',
    );
    expect(
      [...document.querySelectorAll('button')].filter((b) =>
        b.textContent?.startsWith('Review and pay'),
      ),
    ).toHaveLength(1);
  });

  it('shows the answers a month and price per 1,000 the picked slots give', async () => {
    await render({ slots: SLOTS });
    expect(container.textContent).not.toContain('answers a month');
    await click(document.querySelector<HTMLElement>('[aria-label="100 more Claude slots"]')!);
    // 250 + 100 slots a day × 30 days; $249 + $60 over 10,500 answers.
    expect(container.textContent).toContain('Up to 10,500 answers a month · $29.43 per 1,000');
  });

  it('tells the page what it read', async () => {
    const onRead = vi.fn();
    api.read.mockResolvedValue({ ok: true, addOns: { ...VIEW, slots: SLOTS } });
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <PlanAddOnsCard onRead={onRead} />
        </NextIntlClientProvider>,
      );
    });
    expect(onRead).toHaveBeenCalledWith(expect.objectContaining({ slots: SLOTS }));
  });

  it('takes a platform out of the cart with ×, and undoes everything', async () => {
    await render({ slots: { ...SLOTS, platforms: [{ ...SLOTS.platforms[1], units: 3 }] } });
    const cart = () => document.querySelector('[data-slot="add-ons-cart"]')!.textContent ?? '';
    expect(cart()).toContain('Claude extra tracking300 slots');
    await click(
      document.querySelector<HTMLElement>('[aria-label="Remove Claude extra tracking"]')!,
    );
    expect(cart()).not.toContain('Claude extra tracking');
    expect(document.querySelector('[aria-label="Undo (was 300)"]')!.className).not.toContain(
      'invisible',
    );
    await click(byText('Undo all changes'));
    expect(cart()).toContain('Claude extra tracking300 slots');
  });

  it('hides the retired tracking tiers unless the workspace holds one', async () => {
    await render({ slots: SLOTS, tiers: [] });
    expect(container.querySelector('[aria-label="Extra tracking tiers"]')).toBeNull();
  });

  it('keeps showing a retired tier to a workspace that holds one', async () => {
    await render({ slots: SLOTS, tiers: [], current: { trackingUnits: 100, extraBrands: 0 } });
    expect(container.querySelector('[aria-label="Extra tracking tiers"]')).not.toBeNull();
  });

  it('sends Enterprise to us for slots, and sells it extra brands and top-ups', async () => {
    await render({ state: 'enterprise', planId: 'enterprise', slots: CONTRACT_SLOTS, tiers: [] });
    const text = container.textContent ?? '';
    expect(text).toContain('More tracking');
    expect(text).toContain('Need more slots or another platform?');
    expect(text).toContain('Enterprise plan');
    expect(text).toContain('Extra brands');
    expect(text).toContain('Content pack');
    expect(container.querySelector('[aria-label="Extra tracking tiers"]')).toBeNull();
    // No slot prices, discount steps or steppers anywhere.
    const card = container.querySelector('[data-slot="plan-slots"]')!;
    expect(card.textContent).not.toContain('$');
    expect(card.querySelector('table')).toBeNull();
    expect(card.querySelector('[data-slot="slots-discount"]')).toBeNull();
    expect(card.querySelector('[data-slot="slots-contact"] a')?.getAttribute('href')).toBe(
      'https://www.ansvisor.com/contact-us',
    );
  });

  it('lets Enterprise lower the slots it holds, never raise them', async () => {
    const [chatgpt, claude] = CONTRACT_SLOTS.platforms;
    await render({
      state: 'enterprise',
      planId: 'enterprise',
      slots: {
        ...CONTRACT_SLOTS,
        platforms: [chatgpt, { ...claude, unitCents: 6000, units: 3, maxUnits: 3 }],
      },
      tiers: [],
    });
    const rows = [...container.querySelectorAll('tr[data-platform]')];
    expect(rows.map((r) => r.getAttribute('data-platform'))).toEqual(['claude-web']);
    const more = document.querySelector<HTMLElement>('[aria-label="100 more Claude slots"]')!;
    expect(more.hasAttribute('disabled')).toBe(true);
    await click(document.querySelector<HTMLElement>('[aria-label="100 fewer Claude slots"]')!);
    expect(more.hasAttribute('disabled')).toBe(false);
    expect(document.querySelector('[aria-label="Undo (was 300)"]')!.className).not.toContain(
      'invisible',
    );
  });

  it('stops at 2,000 extra slots a platform and says how to get more', async () => {
    await render({
      slots: { ...SLOTS, platforms: [{ ...SLOTS.platforms[1], units: 19 }] },
    });
    const more = document.querySelector<HTMLElement>('[aria-label="100 more Claude slots"]')!;
    await click(more);
    expect(more.hasAttribute('disabled')).toBe(true);
    expect(container.textContent).toContain('Up to 2,000 extra slots on each platform here.');
    expect(document.querySelector('[data-slot="add-ons-cart"]')!.textContent).toContain(
      '2,000 slots',
    );
  });

  it('lets Enterprise buy an extra brand with no slots on sale', async () => {
    api.preview.mockResolvedValue({
      ok: true,
      changed: true,
      limits: { prompts: 3000, brands: 11 },
      slots: {},
      slotsPrice: SLOTS_PRICE,
      slotsWaiting: [],
      dueTodayCents: 1250,
      totalCents: 26400,
      currency: 'usd',
      interval: 'month',
      prorationDate: 1_800_000_000,
    });
    await render({
      state: 'enterprise',
      planId: 'enterprise',
      slots: null,
      tiers: [],
      base: { prompts: 3000, brands: 10 },
    });
    await click(document.querySelector<HTMLElement>('[aria-label="One brand more"]')!);
    const cart = document.querySelector('[data-slot="add-ons-cart"]')!.textContent ?? '';
    expect(cart).toContain('Extra brands');
    expect(cart).toContain('Monthly total from the next renewal $274/mo');
    await click(byText('Review and pay'));
    expect(api.preview).toHaveBeenCalledWith({ trackingUnits: 0, extraBrands: 1, packs: {} });
  });

  it('names an agency contract plan (00618) on its cart line, as Billing does', async () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    try {
      api.read.mockResolvedValue({
        ok: true,
        addOns: { ...VIEW, state: 'enterprise', planId: 'enterprise', slots: null, tiers: [] },
      });
      await act(async () => {
        root.render(
          <NextIntlClientProvider locale="en" messages={messages}>
            <PlanProvider planId="enterprise" contractPlan="agency_25">
              <PlanAddOnsCard />
            </PlanProvider>
          </NextIntlClientProvider>,
        );
      });
      const cart = document.querySelector('[data-slot="add-ons-cart"]')!.textContent ?? '';
      expect(cart).toContain('Agency 25 plan');
      expect(cart).not.toContain('Enterprise plan');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('keeps Enterprise’s brands closed when it can’t buy now', async () => {
    await render({
      state: 'enterprise',
      buyState: 'not_admin',
      planId: 'enterprise',
      slots: null,
      tiers: [],
    });
    expect(container.textContent).toContain('Only admins change add-ons.');
    expect(document.querySelector('[aria-label="One brand more"]')?.hasAttribute('disabled')).toBe(
      true,
    );
  });

  it('shows unlimited Enterprise top-ups and slots, no extra brands', async () => {
    await render({
      state: 'enterprise',
      planId: 'enterprise',
      slots: SLOTS,
      tiers: [],
      base: { prompts: -1, brands: -1 },
      brandPriceCents: null,
    });
    const text = container.textContent ?? '';
    expect(text).not.toContain('Extra brands');
    expect(text).toContain('Content pack');
    expect(document.querySelector('[aria-label="One brand more"]')).toBeNull();
  });

  it('says on Review and pay how many locations will wait when slots go below use', async () => {
    api.preview.mockResolvedValue({
      ok: true,
      changed: true,
      limits: { prompts: 200, brands: 4 },
      slots: { 'claude-web': 200 },
      slotsPrice: { listCents: 12000, percentOff: 0, discountCents: 0, next: null },
      slotsWaiting: [{ platform: 'claude-web', inUse: 250, limit: 200 }],
      dueTodayCents: 0,
      totalCents: 36900,
      currency: 'usd',
      interval: 'month',
      prorationDate: 1_800_000_000,
    });
    await render({
      slots: { ...SLOTS, platforms: [{ ...SLOTS.platforms[1], units: 3, inUse: 250 }] },
    });
    await click(document.querySelector<HTMLElement>('[aria-label="100 fewer Claude slots"]')!);
    await click(byText('Review and pay'));
    expect(document.body.textContent).toContain(
      'Claude: the newest 50 prompt locations will wait for a slot.',
    );
  });

  it('shows Enterprise nothing while no slots are on sale', async () => {
    await render({
      state: 'enterprise',
      planId: 'enterprise',
      slots: null,
      brandPriceCents: null,
      topUps: [],
    });
    const text = container.textContent ?? '';
    expect(text).not.toContain('Your add-ons');
    expect(text).not.toContain('Content pack');
    expect(text).not.toContain('Review and pay');
  });

  it('says when it can’t be read', async () => {
    await render(null);
    expect(container.textContent).toContain('Couldn’t read your add-ons.'.replace('’', "'"));
  });
});

describe('stepBarFill', () => {
  it('gives each stretch between two steps an equal part of the bar', async () => {
    const { stepBarFill } = await import('./plan-slots-section');
    expect(stepBarFill(0)).toBe(0);
    expect(stepBarFill(50_000)).toBe(12.5);
    expect(stepBarFill(100_000)).toBe(25);
    expect(stepBarFill(200_000)).toBe(37.5);
    expect(stepBarFill(450_000)).toBe(62.5);
    expect(stepBarFill(600_000)).toBe(75);
    expect(stepBarFill(1_200_000)).toBe(100);
    expect(stepBarFill(5_000_000)).toBe(100);
  });
});

describe('simulation packs (00837)', () => {
  const SIMULATIONS: NonNullable<PlanAddOnsView['simulations']> = {
    mode: 'buy',
    month: { left: 8, limit: 50, resetsAt: '2026-11-29T10:00:00.000Z' },
    packs: null,
    sizes: [
      { units: 100, priceCents: 7900 },
      { units: 250, priceCents: 18900 },
      { units: 500, priceCents: 35900 },
    ],
  };
  const text = () => container.textContent ?? '';
  const sent = (need: number, back = 'agents') =>
    window.history.replaceState(
      null,
      '',
      `/dashboard/settings/billing?view=addons&back=${back}&need=${need}#simulation-packs`,
    );

  it('shows what is left, and the sizes at their own price each', async () => {
    await render({ simulations: SIMULATIONS });
    expect(text()).toContain('8 / 50');
    expect(text()).toContain('No pack yet');
    for (const part of ['$79', '$0.79 each', '$189', '$0.76 each', '$359', '$0.72 each'])
      expect(text()).toContain(part);
    // Nobody came from the simulation: no way back to it.
    expect(byText('Back to the simulation')).toBeUndefined();
  });

  it('opens with the smallest pack that covers what was missing, and leads back once paid', async () => {
    sent(120);
    await render({ simulations: SIMULATIONS });
    expect(byText('Back to the simulation')?.getAttribute('href')).toBe(
      '/dashboard/simulation?side=agents',
    );
    // A one-time pack alone: its price is known without asking Stripe.
    expect(text()).toContain('Due today: $189, charged once, in full.');
    api.preview.mockResolvedValue({
      ok: true,
      changed: true,
      limits: { prompts: 200, brands: 4 },
      slots: {},
      slotsPrice: SLOTS_PRICE,
      slotsWaiting: [],
      dueTodayCents: 18900,
      totalCents: 24900,
      currency: 'usd',
      interval: 'month',
      prorationDate: 1,
    });
    api.apply.mockResolvedValue({ ok: true, changed: true, limits: { prompts: 200, brands: 4 } });
    await click(byText('Review and pay'));
    // What the plan holds stays as it is: nothing of it to review.
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('$189');
    expect(dialog.textContent).not.toContain('New limits');
    expect(dialog.textContent).not.toContain('Extra brands');
    vi.useFakeTimers();
    await click(byText('Pay $189'));
    expect(api.apply).toHaveBeenCalledWith(expect.objectContaining({ simulations: { 250: 1 } }));
    const notice = container.querySelector('[data-slot="add-ons-notice"]')!;
    expect(notice.textContent).toContain('250 simulations bought');
    expect(notice.querySelector('a')?.getAttribute('href')).toBe(
      '/dashboard/simulation?side=agents',
    );
    // Read again after Pay, the cart doesn't fill itself a second time.
    expect(text()).not.toContain('Due today: $189');
    // Stripe tells us of the pack a moment later: it shows by itself, and the looking ends.
    expect(text()).toContain('No pack yet');
    await act(async () => vi.advanceTimersByTimeAsync(1500));
    expect(text()).toContain('No pack yet');
    const packs = { left: 250, until: '2027-11-29T10:00:00.000Z' };
    api.read.mockResolvedValue({
      ok: true,
      addOns: { ...VIEW, simulations: { ...SIMULATIONS, packs } },
    });
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    expect(text()).not.toContain('No pack yet');
    expect(container.querySelector('[data-slot="add-ons-notice"]')).not.toBeNull();
    const reads = api.read.mock.calls.length;
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(api.read).toHaveBeenCalledTimes(reads);
    vi.useRealTimers();
  });

  it('puts them in the cart with what else is there, up to ten of a size', async () => {
    await render({ simulations: SIMULATIONS });
    for (let i = 0; i < 10; i++) await click(label('One pack of 100 more'));
    expect(label('One pack of 100 more').disabled).toBe(true);
    await click(label('One pack of 500 more'));
    expect(text()).toContain('100 simulations × 10');
    expect(text()).toContain(`Due today: $1,149`);
  });

  it('shows Starter what Growth has, with nothing to put in the cart', async () => {
    sent(5);
    await render({ state: 'starter', simulations: { ...SIMULATIONS, mode: 'growth' } });
    expect(text()).toContain('50 simulations every month with Growth');
    expect(label('One pack of 100 more')).toBeNull();
    expect(text()).not.toContain('$79');
  });

  it('is not there where the plan doesn’t sell them', async () => {
    await render();
    expect(document.getElementById('simulation-packs')).toBeNull();
  });
});
