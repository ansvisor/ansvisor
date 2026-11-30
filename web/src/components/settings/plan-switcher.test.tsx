import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import trMessages from '../../../messages/tr.json';
import { mergeMessages, type Messages } from '@/i18n/messages';
import { toast } from 'sonner';
import { RoleProvider } from '@/components/providers/role-provider';
import { ChatAgenticProvider } from '@/components/providers/chat-agentic-provider';
import type { TeamRole } from '@/components/providers/role-provider';
import { sendCancelFeedback } from '@/lib/actions/cancel-feedback';
import { track } from '@/lib/analytics';
import { PlanSwitcher } from './plan-switcher';

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));
vi.mock('@/lib/actions/cancel-feedback', () => ({
  sendCancelFeedback: vi.fn(async () => ({ ok: true })),
}));
const refresh = vi.hoisted(() => vi.fn());
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ refresh }) }));
const refreshAiUsage = vi.hoisted(() => vi.fn());
// The workspace's AI usage: unread unless a test turns the new Chat on (chatMetered).
const aiUsage = vi.hoisted(() => ({ usage: null as { chatMetered: boolean } | null }));
vi.mock('@/components/providers/ai-usage-provider', () => ({
  useAiUsage: () => ({ usage: aiUsage.usage, refresh: refreshAiUsage }),
}));

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const onUpdate = vi.fn();

async function render(
  planId = 'starter',
  {
    status = 'active',
    interval = 'month',
    role = 'admin',
    cancelAtPeriodEnd = false,
    trialOffered = false,
    chatAgentic = false,
    addOns,
    firstMonthDiscount,
    locale = 'en',
  }: {
    status?: string;
    interval?: string;
    role?: TeamRole;
    cancelAtPeriodEnd?: boolean;
    trialOffered?: boolean;
    /** The new Chat on for the workspace (CHAT_AGENTIC). */
    chatAgentic?: boolean;
    /** Growth's extra tracking and brands on the subscription (00546). */
    addOns?: { prompts: number; brands: number };
    /** The trial's subscription carries the app's first-month coupon. */
    firstMonthDiscount?: boolean;
    /** The interface language: Turkish over English, as the app loads it. */
    locale?: 'en' | 'tr';
  } = {},
) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider
        locale={locale}
        messages={
          locale === 'tr' ? mergeMessages(messages as unknown as Messages, trMessages) : messages
        }
      >
        <ChatAgenticProvider enabled={chatAgentic}>
          <RoleProvider role={role}>
            <PlanSwitcher
              subscription={{
                planId,
                status,
                currentPeriodEnd: null,
                cancelAtPeriodEnd,
                priceAmount: 49,
                interval,
                addOns,
                firstMonthDiscount,
              }}
              onUpdate={onUpdate}
              organizationId="org1"
              trialOffered={trialOffered}
            />
          </RoleProvider>
        </ChatAgenticProvider>
      </NextIntlClientProvider>,
    );
  });
}

const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);

async function click(label: string) {
  await act(async () => {
    button(label)!.click();
  });
}

/**
 * The plan cards by plan name: a paid plan's cards, or, once it has ended,
 * the cards a new plan starts from (as the plan dialog's).
 */
const planCards = () =>
  [...container.querySelectorAll('[data-slot="card"], section[data-plan]')].map(
    (card) =>
      [
        card.querySelector('[data-slot="card-title"], h3')?.textContent ?? '',
        card as HTMLElement,
      ] as const,
  );
const planCard = (plan: string) => planCards().find(([name]) => name === plan)?.[1];

/** Each plan card's text, by plan name. */
const cardText = () =>
  Object.fromEntries(planCards().map(([name, card]) => [name, card.textContent]));

/** A plan card's way to start ('buy' or 'trial'), by plan name. */
const startButton = (plan: string, mode: 'buy' | 'trial') =>
  planCard(plan)?.querySelector<HTMLButtonElement>(`button[data-mode="${mode}"]`) ?? null;

/** Picks how a plan starts, above the cards: the trial, monthly or a year. */
async function choose(choice: 'trial' | 'month' | 'year') {
  await act(async () => {
    container.querySelector<HTMLButtonElement>(`[data-choice="${choice}"]`)!.click();
  });
}

/** What a plan card says is due today. */
const dueToday = (plan: string) =>
  planCard(plan)?.querySelector('[data-slot="due-amount"]')?.textContent ?? null;

/** Each plan card's name and its list, in order. */
const cards = () =>
  Object.fromEntries(
    [...container.querySelectorAll('[data-slot="card"]')].map((card) => [
      card.querySelector('[data-slot="card-title"]')?.textContent,
      [...card.querySelectorAll('li')].map((li) => li.textContent),
    ]),
  );

beforeEach(() => {
  vi.clearAllMocks();
  aiUsage.usage = null;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('the plan cards', () => {
  it('list what each plan includes, as the pricing page does: each the one before, plus', async () => {
    await render();
    expect(cards()).toEqual({
      Starter: [
        '1 brand',
        'Unlimited seats',
        '50 prompts tracked',
        '2 AI platforms',
        '10 content briefs a month',
        '100 site audits a month',
        '1x AI usage',
        'Up to 25 new pages or 50 page optimizations a month',
        'MCP & API access',
      ],
      // Growth's brands, prompts and AI usage grow with add-ons (00546). Its
      // seats are Starter's, in "Everything in Starter".
      Growth: [
        '4 brands+ add-ons',
        '250 prompts tracked+ add-ons',
        '5 AI platforms',
        '50 content briefs a month',
        '500 site audits a month',
        '5x AI usage+ add-ons',
        'Up to 125 new pages or 250 page optimizations a month',
        'Multi-region tracking',
        'White-label reports & exports',
        'Looker Studio',
      ],
      Custom: [
        'Custom AI usage, from 10x',
        '1 brand and 3,000 prompts to start, more by contract',
        'Every answer engine, Claude by contract',
        'Unlimited content briefs, opportunities and site audits',
        'SSO / SAML, priority support and an SLA',
        'Invoice billing and API access',
        'Your own AI keys: OpenAI, Anthropic, Google, Azure or OpenRouter',
      ],
    });
    expect(cardText().Starter).toContain('This includes:');
    expect(cardText().Growth).toContain('Everything in Starter, plus:');
    expect(cardText().Custom).toContain('Everything in Growth, plus:');
    expect(container.textContent).not.toContain('8 answer engines');
    // Starter's lines grow by upgrading, not by add-ons.
    expect(cards().Starter.some((line: string) => line.includes('+ add-ons'))).toBe(false);
    const mark = container.querySelector('[data-slot="expandable-mark"]');
    expect(mark?.getAttribute('title')).toContain('on Settings › Billing');
    // AI usage says what it covers on hover, its line underlined dashed.
    const ai = [...container.querySelectorAll('li span')].find(
      (el) => el.textContent === '5x AI usage',
    );
    expect(ai?.getAttribute('data-slot')).toBe('hover-detail');
    expect(ai?.className).toContain('decoration-dashed');
    expect(ai?.getAttribute('aria-description')).toContain(
      "Improve suggestions, the Content Editor's AI and the Action Center",
    );
    expect(container.textContent).toContain(
      'For small teams getting started with AI visibility monitoring and optimization.',
    );
    // The platforms each plan tracks, named on hover.
    const platforms = (text: string) =>
      [...container.querySelectorAll('li span')]
        .find((el) => el.textContent === text)
        ?.getAttribute('aria-description');
    expect(platforms('2 AI platforms')).toBe('ChatGPT and Google Gemini');
    expect(platforms('5 AI platforms')).toBe(
      'ChatGPT, Google Gemini, Google AI Overviews, Google AI Mode and Bing AI Mode',
    );
    // The content estimate says it shares the AI allowance.
    const pages = [...container.querySelectorAll('li span')].find((el) =>
      el.textContent?.startsWith('Up to 125 new pages'),
    );
    expect(pages?.getAttribute('aria-description')).toContain('shared with Chat and agents');
  });

  it('shows a line’s full wording on hover only, a sentence a line', async () => {
    await render();
    const ai = [...container.querySelectorAll<HTMLElement>('li span')].find(
      (el) => el.textContent === '5x AI usage',
    )!;
    expect(document.querySelector('[data-slot="tooltip-content"]')).toBeNull();
    await act(async () => {
      ai.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      ai.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
      ai.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 250)));
    const lines = [...document.querySelectorAll('[data-slot="tooltip-content"] span span')].map(
      (line) => line.textContent,
    );
    expect(lines[0]).toBe(
      "A monthly allowance for Ansvisor's AI features: Improve suggestions, the Content Editor's AI and the Action Center's task writing.",
    );
    expect(lines).toContain('Agent Chat runs on your own AI key.');
  });

  it('lists Chat and Agents once the new Chat is on, Full auto from Growth up', async () => {
    await render('starter', { chatAgentic: true });
    const { Starter, Growth, Custom } = cards();
    expect(Starter.slice(6)).toEqual([
      '1x AI usage',
      'Up to 25 new pages or 50 page optimizations a month',
      'Chat and Agents',
      'MCP & API access',
    ]);
    // Chat and Agents is Starter's too, in "Everything in Starter".
    expect(Growth.slice(5)).toEqual([
      '5x AI usage+ add-ons',
      'Up to 125 new pages or 250 page optimizations a month',
      'Full auto, with agents that publish on their own',
      'Multi-region tracking',
      'White-label reports & exports',
      'Looker Studio',
    ]);
    // The custom plan's Chat points are Growth's, in "Everything in Growth".
    expect(Custom[0]).toBe('Custom AI usage, from 10x');
    expect(Custom).not.toContain('Chat and Agents');
    expect(Custom).not.toContain('Full auto, with agents that publish on their own');
  });

  it('leaves Chat off the cards while the new Chat is off', async () => {
    await render('starter');
    expect(container.textContent).not.toContain('Chat and Agents');
    expect(container.textContent).not.toContain('Full auto');
  });

  it('says Chat and agents draw on AI usage once the new Chat is on, own keys on Enterprise only', async () => {
    const hint = (text: string) =>
      [...container.querySelectorAll('li span')]
        .find((el) => el.textContent === text)
        ?.getAttribute('aria-description');
    await render('growth');
    expect(hint('5x AI usage')).toContain('Agent Chat runs on your own AI key.');

    act(() => root.unmount());
    root = createRoot(container);
    aiUsage.usage = { chatMetered: true };
    await render('growth');
    expect(hint('5x AI usage')).toBe(
      "A monthly allowance for Ansvisor's AI features: Chat and agents, Improve suggestions, the Content Editor's AI and the Action Center's task writing. Your own AI key comes with Enterprise only. The free trial comes with a smaller allowance.",
    );
    expect(hint('Custom AI usage, from 10x')).toContain(
      'On Enterprise, Chat can also run on your own AI key.',
    );
    expect(hint('Custom AI usage, from 10x')).not.toContain('Agent Chat');
  });

  it('says the same with the new Chat on where no AI usage is read, as once the plan ended', async () => {
    const found = (text: string) =>
      [...container.querySelectorAll('li span')].find((el) => el.textContent === text);
    // The cards a new plan starts from are the plan dialog's: a title on hover.
    const hint = (text: string) =>
      found(text)?.getAttribute('aria-description') ?? found(text)?.getAttribute('title');
    await render('growth', { status: 'canceled', chatAgentic: true });
    expect(hint('5x AI usage')).toContain('Chat and agents');
    expect(hint('5x AI usage')).toContain('Your own AI key comes with Enterprise only.');
    expect(hint('Custom AI usage, from 10x')).toContain(
      'On Enterprise, Chat can also run on your own AI key.',
    );
  });

  it('says what a custom plan adds, with a way to ask', async () => {
    await render('growth');
    expect(cardText().Custom).toContain(
      'For large companies and agencies managing AI visibility at scale.',
    );
    expect(cardText().Custom).toContain('From$1,999/mo');
    // Its AI usage is set per customer, from Enterprise's $50 (10x Starter's).
    const ai = [...container.querySelectorAll('li span')].find(
      (el) => el.textContent === 'Custom AI usage, from 10x',
    );
    expect(ai?.getAttribute('aria-description')).toContain('A monthly allowance for Ansvisor');
    // The trial's smaller allowance isn't Enterprise's.
    expect(ai?.getAttribute('aria-description')).not.toContain('free trial');
    expect(ai?.getAttribute('aria-description')).toContain('Ansvisor sets the amount with you.');
    expect(container.textContent).not.toContain('10x AI usage');
    for (const point of [
      '1 brand and 3,000 prompts to start, more by contract',
      'Every answer engine, Claude by contract',
      'SSO / SAML, priority support and an SLA',
      'Invoice billing and API access',
    ]) {
      expect(container.textContent).toContain(point);
    }
    expect(
      container.querySelector('a[href="https://www.ansvisor.com/contact-us"]')?.textContent,
    ).toBe('Contact Us');
    // Not this workspace's plan: no "Your plan" on it.
    expect(cardText().Custom).not.toContain('Your plan');
  });

  it('marks the plan the workspace has as Your plan, the custom one for Enterprise', async () => {
    await render('growth');
    expect(cardText().Growth).toContain('Your plan');
    expect(cardText().Starter).not.toContain('Your plan');
    act(() => root.unmount());
    root = createRoot(container);
    await render('enterprise');
    expect(cardText().Custom).toContain('Your plan');
    expect(cardText().Growth).not.toContain('Your plan');
  });

  it('links to every feature on the pricing page, in a new tab, for any role', async () => {
    await render('starter', { role: 'manager' });
    const link = container.querySelector('a[href="https://www.ansvisor.com/pricing"]');
    expect(link?.textContent).toBe('See everything each plan includes');
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
  });
});

describe('the billing period', () => {
  it('shows a year up front with the full year struck through and the saving', async () => {
    await render();
    expect(cardText().Starter).toContain('$49/mo');
    expect(cardText().Growth).toContain('Most popular');
    expect(cardText().Starter).not.toContain('Most popular');

    await click('AnnualSave 20%');

    const starter = container.querySelectorAll('[data-slot="card"]')[0];
    const struck = starter.querySelector('.line-through');
    expect(struck?.textContent).toBe('Regular price $588');
    expect(starter.textContent).toContain('$470/yr');
    expect(starter.textContent).toContain('Save 20%');
    const growth = container.querySelectorAll('[data-slot="card"]')[1];
    expect(growth.querySelector('.line-through')?.textContent).toBe('Regular price $2,988');
    expect(growth.textContent).toContain('$2,390/yr');
  });

  it('marks the period shown, filled dark, and only that one', async () => {
    await render('starter', { status: 'trialing' });
    const pressed = () =>
      [...container.querySelectorAll<HTMLButtonElement>('[role="group"] button')]
        .filter((b) => b.getAttribute('aria-pressed') === 'true')
        .map((b) => [b.textContent, b.classList.contains('bg-primary')]);
    const filled = () =>
      [...container.querySelectorAll<HTMLButtonElement>('[role="group"] button')].filter((b) =>
        b.classList.contains('bg-primary'),
      );

    expect(pressed()).toEqual([['Monthly', true]]);
    expect(filled()).toHaveLength(1);
    await click('AnnualSave 20%');
    expect(pressed()).toEqual([['AnnualSave 20%', true]]);
    expect(filled()).toHaveLength(1);
  });

  it('moves a paid plan to annual billing from its own card', async () => {
    await render('starter');
    expect(button('Switch to annual billing')).toBeUndefined();

    await click('AnnualSave 20%');
    await click('Switch to annual billing');

    expect(document.body.textContent).toContain('Switch to annual billing?');
    expect(document.body.textContent).toContain('Your Starter plan will cost $470 a year.');
  });
});

describe('buying during the free trial', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ planId: 'growth', status: 'active', interval: 'month', priceAmount: 249 }),
      ),
    );
  });

  it('leaves buying and changing the plan to admins', async () => {
    await render('starter', { status: 'trialing', role: 'manager' });
    expect(document.body.textContent).toContain(
      'Only admins can buy or change the plan. Ask an admin in your organization.',
    );
    expect(
      [...document.querySelectorAll('button')].filter((b) =>
        /^(Buy|Upgrade|Downgrade|Switch)/.test(b.textContent?.trim() ?? ''),
      ),
    ).toEqual([]);
  });

  it('leaves cancelling to admins', async () => {
    const cancel = () =>
      [...document.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === 'Cancel Subscription',
      );
    await render('growth', { status: 'active', role: 'manager' });
    expect(cancel()).toBeUndefined();
    await render('growth', { status: 'active', role: 'admin' });
    expect(cancel()).toBeDefined();
  });

  it('offers every plan now, with the first-month code on monthly', async () => {
    await render('starter', { status: 'trialing' });
    expect(button('Buy Starter now')).toBeDefined();
    expect(button('Buy Growth now')).toBeDefined();
    expect(container.textContent).toContain('50% off your first month with code SAVE50');
  });

  it('says the first month is 50% off either way when the trial carries the discount', async () => {
    await render('starter', { status: 'trialing', firstMonthDiscount: true });
    expect(container.querySelector('[data-slot="first-month-either-way"]')?.textContent).toBe(
      'Your first month is 50% off either way: now, or when the trial ends.',
    );
    expect(container.textContent).not.toContain('with code SAVE50');
  });

  it('promises nothing about the trial’s end when it does not carry the discount', async () => {
    await render('starter', { status: 'trialing', firstMonthDiscount: false });
    expect(container.querySelector('[data-slot="first-month-either-way"]')).toBeNull();
  });

  it('buys Growth monthly with SAVE50 filled in', async () => {
    await render('starter', { status: 'trialing' });
    await click('Buy Growth now');

    expect(document.body.textContent).toContain('Buy Growth now?');
    expect(document.body.textContent).toContain(
      'Your free trial ends today and the card you added is charged $249 for the first month.',
    );
    const code = document.querySelector<HTMLInputElement>('#promo-code');
    expect(code?.value).toBe('SAVE50');
    expect(document.body.textContent).toContain('With SAVE50, your first month is $124.50.');

    await click('Buy now');

    expect(fetch).toHaveBeenCalledWith('/api/stripe/subscription', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        newPlanId: 'growth',
        interval: 'month',
        buyNow: true,
        promoCode: 'SAVE50',
      }),
    });
    expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ status: 'active' }));
    // The layout reads the plan again: a read-only workspace opens up.
    expect(refresh).toHaveBeenCalledTimes(1);
    // The header meter reads the AI usage again: the paid period starts at 0.
    expect(refreshAiUsage).toHaveBeenCalledTimes(1);
  });

  it('buys a year without a code', async () => {
    await render('starter', { status: 'trialing' });
    await click('AnnualSave 20%');
    expect(container.textContent).not.toContain('SAVE50');
    await click('Buy Starter now');

    expect(document.querySelector('#promo-code')).toBeNull();
    await click('Buy now');

    expect(JSON.parse((vi.mocked(fetch).mock.calls[0][1] as RequestInit).body as string)).toEqual({
      newPlanId: 'starter',
      interval: 'year',
      buyNow: true,
    });
  });

  it('offers to update the card when the payment fails', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({ error: 'Your card was declined.', code: 'payment_failed' }, { status: 402 }),
    );
    await render('starter', { status: 'trialing' });
    await click('Buy Starter now');
    await click('Buy now');

    expect(toast.error).toHaveBeenCalledWith('Your card was declined.', {
      description: 'Your free trial carries on. Update your card on Stripe, then try again.',
      action: { label: 'Update card', onClick: expect.any(Function) },
    });
    expect(onUpdate).not.toHaveBeenCalled();
    expect(refreshAiUsage).not.toHaveBeenCalled();
    // The dialog stays open to try again.
    expect(document.body.textContent).toContain('Buy Starter now?');
  });
});

describe('choosing a plan once the old one has ended', () => {
  /** How the server says the workspace can start; the first-month offer doesn't go unless a test says. */
  let start: Record<string, unknown>;
  /** Checkout's answer: its address, a hash jsdom can navigate to. */
  let checkout: Response;

  /** The JSON body sent to an address, the last time. */
  const sent = (url: string) => {
    const call = vi
      .mocked(fetch)
      .mock.calls.filter(([to]) => to === url)
      .at(-1);
    return call ? JSON.parse((call[1] as RequestInit).body as string) : undefined;
  };

  beforeEach(() => {
    start = { trialAvailable: false, trialDays: 7, firstMonthOffer: false };
    checkout = Response.json({ url: '#checkout' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => (url === '/api/stripe/trial' ? Response.json(start) : checkout)),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** The trial used, never paid: the first-month offer goes with Monthly. */
  const OFFER = { trialAvailable: false, trialDays: 7, firstMonthOffer: true };

  it('starts a new subscription through Checkout, in the period chosen', async () => {
    await render('starter', { status: 'canceled', cancelAtPeriodEnd: true });
    expect(container.textContent).toContain(
      "Your plan isn't active. Choose one to start it again; you'll pay on Stripe's secure checkout.",
    );
    // No plan is current, and nothing to cancel or reactivate.
    expect(cardText().Starter).not.toContain('Your plan');
    expect(button('Reactivate')).toBeUndefined();
    expect(button('Cancel Subscription')).toBeUndefined();

    // One choice above the cards: monthly or a year, no trial for a plan that ended.
    expect(
      [...container.querySelectorAll('[data-choice]')].map((b) => b.getAttribute('data-choice')),
    ).toEqual(['month', 'year']);
    await choose('year');
    expect(dueToday('Growth')).toBe('$2,390');
    await click('Choose Growth');

    expect(sent('/api/stripe/checkout')).toEqual({
      planId: 'growth',
      organizationId: 'org1',
      interval: 'year',
      returnTo: 'billing',
      mode: 'buy',
    });
    expect(window.location.hash).toBe('#checkout');
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('says so when Checkout does not open, and lets the admin try again', async () => {
    checkout = Response.json({}, { status: 500 });
    await render('starter', { status: 'canceled' });
    await click('Choose Starter');
    // By the plan's button, in place of the checkout's word, and no spinner left.
    expect(planCard('Starter')?.querySelector('[role="alert"]')?.textContent).toBe(
      "Couldn't open the checkout. Try again.",
    );
    expect(planCard('Starter')?.querySelector('[data-slot="trust-line"]')).toBeNull();
    expect(planCard('Growth')?.querySelector('[role="alert"]')).toBeNull();
    expect(button('Choose Starter')?.disabled).toBe(false);
    expect(container.textContent).not.toContain('Opening checkout');
  });

  it('shows the plans’ details in their cards on request, and hides them again', async () => {
    await render('starter', { status: 'canceled' });
    const toggle = () =>
      container.querySelector<HTMLButtonElement>('[data-slot="plan-details-toggle"]')!;
    const details = () => planCard('Growth')!.querySelector('[data-slot="plan-details"]')!;
    expect(toggle().textContent).toBe('Show plan details');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(details().className).toContain('invisible');
    expect(details().textContent).toContain('White-label reports & exports');
    expect(details().textContent).toContain('Looker Studio');

    await act(async () => toggle().click());
    expect(toggle().textContent).toBe('Hide plan details');
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(details().className).not.toContain('invisible');
    // The price and button give their place to the details, in the same cell.
    expect(startButton('Growth', 'buy')!.parentElement!.parentElement!.className).toContain(
      'invisible',
    );

    await act(async () => toggle().click());
    expect(details().className).toContain('invisible');
  });

  it('promises no offer to a plan that ended before the server answers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => {})),
    );
    await render('growth', { status: 'canceled' });
    expect(startButton('Starter', 'buy')?.textContent).toBe('Choose Starter');
    expect(dueToday('Starter')).toBe('$49');
  });

  it('shows a workspace that never had a plan the offer from the first frame', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => {})),
    );
    await render('starter', { status: 'incomplete', trialOffered: true });
    expect(cardText().Starter).toContain('Limited offer');
    expect(cardText().Starter).toContain('SAVE50 applied: first paid month 50% off');
  });

  it('offers a used trial never paid for Buy now, at 50% off the first month', async () => {
    start = OFFER;
    await render('growth', { status: 'canceled' });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(startButton('Starter', 'buy')?.textContent).toBe('Buy now');
    expect(cardText().Starter).toContain('Limited offer');
    expect(cardText().Starter).toContain('$24.50first monththen $49/mo');
    expect(dueToday('Starter')).toBe('$24.50');
    expect(cardText().Starter).toContain('Secure checkout with Stripe · Cancel any time');
    // The offer is on the cards, not by Monthly; and no demo, which is onboarding's.
    expect([...container.querySelectorAll('[data-choice]')].map((b) => b.textContent)).toEqual([
      'Monthly1st month 50% off',
      'YearlySave 20%',
    ]);
    expect(container.querySelector('[data-choice="demo"]')).toBeNull();
    expect(container.querySelector('[data-choice="trial"]')).toBeNull();
    expect(startButton('Starter', 'trial')).toBeNull();
    expect(container.textContent).not.toContain('free trial');

    await act(async () => startButton('Growth', 'buy')!.click());
    expect(sent('/api/stripe/checkout')).toEqual({
      planId: 'growth',
      organizationId: 'org1',
      interval: 'month',
      returnTo: 'billing',
      mode: 'buy',
      promotionCode: 'SAVE50',
    });
  });

  it('offers a workspace that never had a plan the trial or a year, as the plan dialog does', async () => {
    start = { trialAvailable: true, trialDays: 7, firstMonthOffer: true };
    await render('starter', { status: 'incomplete', trialOffered: true });
    expect(container.textContent).toContain(
      "Start with the 7-day free trial, or pay a year up front. Either way you add a card on Stripe's secure checkout.",
    );
    // The trial first; no separate Monthly.
    expect(startButton('Starter', 'buy')).toBeNull();
    expect(container.querySelector('[data-choice="month"]')).toBeNull();
    expect(startButton('Growth', 'trial')?.textContent).toBe('Start 7-day free trial');
    expect(dueToday('Growth')).toBe('$0');
    expect(cardText().Growth).toMatch(
      /Free until [A-Z][a-z]{2} \d{1,2}, then \$124\.50 for the first monththen \$249\/month/,
    );
    expect(cardText().Growth).not.toContain('Limited AI usage');
    await choose('year');
    expect(cardText().Starter).toContain('Full plan from day one');
    await choose('trial');

    // The trial takes no code: the server applies the offer.
    await act(async () => startButton('Growth', 'trial')!.click());
    expect(sent('/api/stripe/checkout')).toEqual({
      planId: 'growth',
      organizationId: 'org1',
      interval: 'month',
      returnTo: 'billing',
      mode: 'trial',
    });
  });

  it('marks the chosen way to start, filled dark, and only that one', async () => {
    await render('starter', { status: 'incomplete', trialOffered: true });
    const choices = () => [...container.querySelectorAll<HTMLButtonElement>('[data-choice]')];
    const chosen = () =>
      choices()
        .filter((b) => b.getAttribute('aria-pressed') === 'true')
        .map((b) => b.dataset.choice);
    const filled = () =>
      choices()
        .filter((b) => b.classList.contains('bg-primary'))
        .map((b) => b.dataset.choice);

    // The trial at first; no demo, which is onboarding's.
    expect(choices().map((b) => b.dataset.choice)).toEqual(['trial', 'year']);
    expect(container.querySelector('[data-slot="start-choice-divider"]')).toBeNull();
    expect(chosen()).toEqual(['trial']);
    expect(filled()).toEqual(['trial']);
    expect(container.querySelector('[data-choice="trial"]')!.className).toContain(
      'text-primary-foreground',
    );
    // The chosen one's small line in its own colour, softened; the other's emerald.
    const caption = (choice: string) =>
      container.querySelector(`[data-choice="${choice}"] [data-slot="choice-caption"]`)!;
    expect(caption('trial').className).toContain('text-primary-foreground/80');
    expect(caption('year').className).toContain('text-emerald-700');

    for (const choice of ['year', 'trial'] as const) {
      await choose(choice);
      expect(chosen()).toEqual([choice]);
      expect(filled()).toEqual([choice]);
      expect(
        choices()
          .filter((b) => b.dataset.choice !== choice)
          .every((b) => b.className.includes('text-muted-foreground')),
      ).toBe(true);
    }
  });

  it('says so when Stripe turns the code down at Checkout, and shows the plain prices', async () => {
    start = OFFER;
    checkout = Response.json(
      { error: 'Invalid promotion code', code: 'invalid_promo_code' },
      { status: 400 },
    );
    await render('starter', { status: 'canceled' });
    await vi.waitFor(() => expect(startButton('Starter', 'buy')?.textContent).toBe('Buy now'));
    await act(async () => startButton('Starter', 'buy')!.click());
    expect(toast.error).toHaveBeenCalledWith('“SAVE50” isn’t a valid code.');
    expect(startButton('Starter', 'buy')?.textContent).toBe('Choose Starter');
    expect(startButton('Starter', 'buy')?.disabled).toBe(false);
  });

  it('leaves choosing a plan to admins', async () => {
    await render('starter', { status: 'canceled', role: 'analyst' });
    expect(button('Choose Starter')).toBeUndefined();
    expect(button('Choose Growth')).toBeUndefined();
    // A member's page never asks about the offer.
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('a payment being retried (past_due)', () => {
  it('changes the plan on the subscription, and never opens a second Checkout', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          planId: 'growth',
          status: 'past_due',
          interval: 'month',
          priceAmount: 249,
        }),
      ),
    );
    await render('starter', { status: 'past_due' });
    expect(button('Choose Starter')).toBeUndefined();
    expect(button('Choose Growth')).toBeUndefined();
    expect(container.textContent).not.toContain("Your plan isn't active.");
    await click('Upgrade to Growth');
    await click('Confirm Change');
    expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toEqual(['/api/stripe/subscription']);
  });
});

describe('cancelling', () => {
  it('asks what went wrong first, then cancels at the end of the period and tells the team', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ cancelAtPeriodEnd: true, currentPeriodEnd: '2026-11-20T00:00:00Z' }),
      ),
    );
    await render('growth');
    await click('Cancel Subscription');
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Before you go, what went wrong?');
    await act(async () => {
      [...dialog.querySelectorAll('button')]
        .find((b) => b.textContent?.trim() === 'Cancel Subscription')!
        .click();
    });
    expect(fetch).toHaveBeenCalledWith('/api/stripe/subscription', { method: 'DELETE' });
    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        cancelAtPeriodEnd: true,
        currentPeriodEnd: '2026-11-20T00:00:00Z',
      }),
    );
    expect(sendCancelFeedback).toHaveBeenCalledWith({ reasons: [], message: '', choice: 'cancel' });
    expect(vi.mocked(track).mock.calls).toEqual([
      ['cancel_dialog_opened', { plan: 'growth', interval: 'month', days_left: null }],
      [
        'subscription_canceled',
        { reasons: [], reason_count: 0, has_message: false, wait_offered: false },
      ],
    ]);
  });

  it('counts a cancelled plan set to renew again', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ status: 'active', currentPeriodEnd: '2026-11-20T00:00:00Z' }),
      ),
    );
    await render('growth', { cancelAtPeriodEnd: true, interval: 'year' });
    await click('Reactivate Subscription');
    expect(fetch).toHaveBeenCalledWith(
      '/api/stripe/subscription',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ reactivate: true }) }),
    );
    expect(track).toHaveBeenCalledWith('subscription_reactivated', {
      plan: 'growth',
      interval: 'year',
    });
  });

  it("says a refused reactivation in the UI's words when its code is known, else the server's (LOC-008)", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ error: 'Too many requests', code: 'rate_limited' }, { status: 429 }),
      ),
    );
    await render('growth', { cancelAtPeriodEnd: true });
    await click('Reactivate Subscription');
    expect(toast.error).toHaveBeenLastCalledWith(messages.serverErrors.rate_limited);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'Stripe is unhappy' }, { status: 500 })),
    );
    await click('Reactivate Subscription');
    expect(toast.error).toHaveBeenLastCalledWith('Stripe is unhappy');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({}, { status: 500 })),
    );
    await click('Reactivate Subscription');
    expect(toast.error).toHaveBeenLastCalledWith(messages.settings.reactivateFailed);
  });
});

describe('Growth add-ons through a plan change (00546)', () => {
  it('says they move to the new period’s prices', async () => {
    await render('growth', { addOns: { prompts: 1000, brands: 3 } });
    await click('AnnualSave 20%');
    await click('Switch to annual billing');
    expect(document.body.textContent).toContain(
      'Your extra tracking and extra brands move to yearly prices too, prorated on the same invoice.',
    );
  });

  it('says they end with Growth on a move to Starter, credited', async () => {
    await render('growth', { addOns: { prompts: 1000, brands: 3 } });
    await click('Downgrade to Starter');
    expect(document.body.textContent).toContain(
      'Your add-ons end with Growth: extra tracking (+1,000 prompt locations) and 3 extra brands. Their unused time is credited to your next invoices.',
    );
  });

  it('says nothing without add-ons', async () => {
    await render('growth');
    await click('Downgrade to Starter');
    expect(document.body.textContent).not.toContain('Your add-ons end with Growth');
  });
});

describe('the plan cards in another language', () => {
  it('words every line in Turkish, and leaves out the plan before’s lines all the same', async () => {
    await render('starter', { locale: 'tr', chatAgentic: true });
    const { Starter, Growth, Özel: Custom } = cards();
    expect(Starter.slice(-2)).toEqual(['Sohbet ve Ajanlar', 'MCP ve API erişimi']);
    // Chat and Agents is Starter's too: Growth lists only what it adds.
    expect(Growth.slice(-4)).toEqual([
      'Kendi başına yayın yapan ajanlarla tam otomatik',
      'Çoklu bölge takibi',
      'White-label raporlar ve dışa aktarmalar',
      'Looker Studio',
    ]);
    expect(Custom).toContain('Başlangıç için 1 marka ve 3.000 Prompt, daha fazlası sözleşmeyle');
    expect(Custom).toContain('SSO / SAML, öncelikli destek ve SLA');
    expect(Custom).toContain(
      'Kendi AI anahtarlarınız: OpenAI, Anthropic, Google, Azure veya OpenRouter',
    );
    // The custom plan's Chat points are Growth's, in "Everything in Growth".
    expect(Custom).not.toContain('Sohbet ve Ajanlar');
    expect(Custom).not.toContain('Kendi başına yayın yapan ajanlarla tam otomatik');
    for (const english of [
      'Chat and Agents',
      'MCP & API access',
      'Multi-region tracking',
      'White-label reports & exports',
      '1 brand and 3,000 prompts to start, more by contract',
      'Invoice billing and API access',
    ]) {
      expect(container.textContent).not.toContain(english);
    }
  });
});

describe('changing a self-serve plan', () => {
  /** A plan card's button, if it has one. */
  const cardButton = (plan: string) =>
    planCard(plan)?.querySelector<HTMLButtonElement>('button[data-slot="button"]') ?? null;

  it('offers Growth on Starter as an upgrade, and nothing on Starter’s own card', async () => {
    await render('starter');
    expect(cardButton('Starter')).toBeNull();
    const upgrade = cardButton('Growth')!;
    expect(upgrade.textContent).toBe('Upgrade to Growth');
    expect(upgrade.className).toContain('bg-primary');
    expect(upgrade.querySelector('svg')?.getAttribute('class')).toContain('lucide-arrow-up');
    expect(container.querySelector('[data-slot="plan-managed"]')).toBeNull();
  });

  it('offers Starter on Growth as a downgrade', async () => {
    await render('growth');
    expect(cardButton('Growth')).toBeNull();
    const downgrade = cardButton('Starter')!;
    expect(downgrade.textContent).toBe('Downgrade to Starter');
    expect(downgrade.className).not.toContain('bg-primary');
    expect(downgrade.querySelector('svg')?.getAttribute('class')).toContain('lucide-arrow-down');
    expect(button('Upgrade to Starter')).toBeUndefined();
  });
});

describe('a plan under contract (Enterprise)', () => {
  const CONTACT = 'https://www.ansvisor.com/contact-us';
  /** The buttons that would buy, change or switch a plan. */
  const changeButtons = () =>
    [...document.querySelectorAll('button')].filter((b) =>
      /^(Buy|Upgrade|Downgrade|Switch)/.test(b.textContent?.trim() ?? ''),
    );

  it('shows Starter and Growth with no button to change to them, and says to contact us', async () => {
    await render('enterprise', { interval: 'year' });
    expect(changeButtons()).toEqual([]);
    expect(planCard('Starter')?.querySelector('button')).toBeNull();
    expect(planCard('Growth')?.querySelector('button')).toBeNull();
    const note = container.querySelector('[data-slot="plan-managed"]')!;
    expect(note.textContent).toContain(
      'Your plan is managed by contract. To change it, contact us.',
    );
    const contact = note.querySelector('a')!;
    expect(contact.getAttribute('href')).toBe(CONTACT);
    expect(contact.getAttribute('target')).toBe('_blank');
    expect(contact.textContent).toBe('Contact Us');
    expect(cardText().Custom).toContain('Your plan');
    // The period changes the prices shown, for reference: still no button.
    await click('Monthly');
    expect(cardText().Starter).toContain('$49/mo');
    expect(changeButtons()).toEqual([]);
  });

  it('offers to contact us in place of cancelling, never the cancel form', async () => {
    await render('enterprise');
    expect(button('Cancel Subscription')).toBeUndefined();
    const contact = container.querySelector<HTMLAnchorElement>('a[data-slot="contact-to-cancel"]')!;
    expect(contact.textContent).toBe('Contact us to change or cancel your plan');
    expect(contact.getAttribute('href')).toBe(CONTACT);
    expect(contact.getAttribute('target')).toBe('_blank');
    // A link out, not the cancel form's button: nothing opens here, nothing is counted.
    expect(container.querySelector('[data-slot="cancel-subscription"]')).toBeNull();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(track).not.toHaveBeenCalled();
  });

  it('says the same to a member, without the admins-only line', async () => {
    await render('enterprise', { role: 'manager' });
    expect(container.querySelector('[data-slot="plan-managed"]')).not.toBeNull();
    expect(container.textContent).not.toContain('Only admins can buy or change the plan.');
    expect(container.querySelector('[data-slot="contact-to-cancel"]')).toBeNull();
  });

  it('treats any plan the app doesn’t sell as a contract, never as an upgrade to everything', async () => {
    await render('legacy_custom');
    expect(changeButtons()).toEqual([]);
    expect(container.querySelector('[data-slot="plan-managed"]')).not.toBeNull();
  });
});
