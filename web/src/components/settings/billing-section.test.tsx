import { act, useInsertionEffect, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import trMessages from '../../../messages/tr.json';
import { mergeMessages, type Messages } from '@/i18n/messages';
import { DemoBrandProvider } from '@/components/providers/demo-brand-provider';
import { PlanProvider } from '@/components/providers/plan-provider';
import { BillingSection } from './billing-section';

/**
 * Billing's current plan: a workspace that never started a plan has none to
 * name ("No plan yet", not "Starter incomplete"), and its cards offer the
 * free trial beside Buy now; a plan that ended keeps its name and status.
 */

/** The organization's row, as Billing reads it. */
let org: { plan: string | null; subscription_status: string | null };

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) },
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data:
              table === 'profiles'
                ? { organization_id: 'org1' }
                : { ...org, subscription_ends_at: null },
          }),
        }),
      }),
    }),
  }),
}));

// The cards, as Billing hands them the subscription; their own test covers them.
const switcher = vi.hoisted(() => vi.fn());
vi.mock('@/components/settings/plan-switcher', () => ({
  PlanSwitcher: (props: { trialOffered?: boolean; onUpdate: (data: unknown) => void }) => {
    switcher(props);
    return <div data-slot="plan-switcher" />;
  },
}));
// The AI usage card: each time it mounts, it reads the usage.
const usageReads = vi.hoisted(() => vi.fn());
vi.mock('@/components/settings/ai-usage-card', async () => {
  const { useEffect } = await import('react');
  return {
    AiUsageCard: () => {
      useEffect(() => usageReads(), []);
      return null;
    },
  };
});
vi.mock('@/components/settings/add-ons-card', () => ({
  AddOnsCard: () => <div data-slot="add-ons-card" />,
}));
vi.mock('@/components/settings/plan-add-ons-card', () => ({
  PlanAddOnsCard: () => <div data-slot="plan-add-ons-card" />,
}));
// The invoices, as their list tells the page how many there are.
const invoices = vi.hoisted(() => ({ count: 0 }));
vi.mock('@/components/settings/invoice-list', async () => {
  const { useEffect } = await import('react');
  return {
    InvoiceList: ({ onCount }: { onCount?: (count: number) => void }) => {
      useEffect(() => onCount?.(invoices.count), [onCount]);
      return <div data-slot="invoice-list" />;
    },
  };
});

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

/** Stripe's subscription, when a test has one; else the organization's row stands. */
let stripe: Record<string, unknown> | null = null;

async function render(
  everSubscribed: boolean,
  locale: 'en' | 'tr' = 'en',
  beside: ReactNode = null,
) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider
        locale={locale}
        messages={
          locale === 'tr' ? mergeMessages(messages as unknown as Messages, trMessages) : messages
        }
      >
        <PlanProvider planId="starter" subscriptionActive={false}>
          <DemoBrandProvider everSubscribed={everSubscribed}>
            {beside}
            <BillingSection />
          </DemoBrandProvider>
        </PlanProvider>
      </NextIntlClientProvider>,
    );
  });
  await vi.waitFor(() =>
    expect(container.querySelector('[data-slot="plan-switcher"]')).not.toBeNull(),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
  // Stripe has no subscription to add: the organization's row stands.
  stripe = null;
  invoices.count = 0;
  window.history.replaceState(null, '', '/dashboard/settings/billing');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url === '/api/stripe/subscription' && stripe
        ? Response.json(stripe)
        : url === '/api/stripe/portal'
          ? Response.json({ url: '#stripe-portal' })
          : Response.json({ error: 'none' }, { status: 404 }),
    ),
  );
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('BillingSection', () => {
  it('says a workspace that never started a plan has none yet, and offers the trial', async () => {
    org = { plan: 'free', subscription_status: 'incomplete' };
    await render(false);
    expect(container.textContent).toContain('No plan yet');
    expect(container.textContent).toContain(
      'Your brands are saved. Tracking starts once you choose a plan below.',
    );
    expect(container.textContent).not.toContain('Starter');
    expect(container.textContent).not.toContain('incomplete');
    expect(container.textContent).not.toContain('$49/');
    expect(container.textContent).toContain('Choose how to start');
    expect(switcher).toHaveBeenLastCalledWith(expect.objectContaining({ trialOffered: true }));
  });

  it('names the plan that ended, with Buy now alone on its cards', async () => {
    org = { plan: 'growth', subscription_status: 'canceled' };
    await render(true);
    expect(container.textContent).toContain('Growth');
    expect(container.textContent).toContain('Canceled');
    expect(container.textContent).not.toContain('No plan yet');
    expect(container.textContent).toContain('Choose a plan');
    expect(switcher).toHaveBeenLastCalledWith(expect.objectContaining({ trialOffered: false }));
  });

  // Owner (30 Nov 2026): the status badge read "Active" in Turkish too.
  it('names the subscription status in the interface language', async () => {
    org = { plan: 'starter', subscription_status: 'trialing' };
    await render(true, 'tr');
    await act(async () => {
      switcher.mock.lastCall![0].onUpdate({ planId: 'starter', status: 'active' });
    });
    expect(container.textContent).toContain('Aktif');
    expect(container.textContent).not.toContain('Active');
  });

  it('reads the AI usage again once the plan changes, as a trial bought starts at 0', async () => {
    org = { plan: 'starter', subscription_status: 'trialing' };
    await render(true);
    expect(usageReads).toHaveBeenCalledTimes(1);

    await act(async () => {
      switcher.mock.lastCall![0].onUpdate({ planId: 'starter', status: 'active' });
    });
    expect(container.textContent).toContain('Active');
    expect(usageReads).toHaveBeenCalledTimes(2);
  });

  describe('the summary card and the views (the redesign)', () => {
    const summary = () => container.querySelector<HTMLElement>('[data-slot="plan-summary"]')!;
    const tab = (name: string) =>
      [...container.querySelectorAll<HTMLElement>('[role="tab"]')].find((el) =>
        el.textContent?.startsWith(name),
      )!;
    const selected = () =>
      [...container.querySelectorAll<HTMLElement>('[role="tab"]')]
        .filter((el) => el.getAttribute('aria-selected') === 'true')
        .map((el) => el.textContent);
    const panelOf = (slot: string) =>
      container.querySelector(`[data-slot="${slot}"]`)!.closest('[role="tabpanel"]')!;
    const buttonIn = (scope: HTMLElement, label: string) =>
      [...scope.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent?.trim() === label,
      )!;

    function active(planId = 'growth', more: Record<string, unknown> = {}) {
      org = { plan: planId, subscription_status: 'active' };
      stripe = {
        planId,
        status: 'active',
        currentPeriodEnd: '2026-12-21T12:00:00.000Z',
        cancelAtPeriodEnd: false,
        priceAmount: 249,
        interval: 'month',
        ...more,
      };
    }

    it('sums the plan up on top: name, status, price, renewal and AI usage, then the two actions', async () => {
      active();
      await render(true);
      const text = summary().textContent;
      expect(text).toContain('Current Plan');
      expect(text).toContain('GrowthActive');
      expect(text).toContain('$249/mo · Renews on December 21, 2026');
      // This period's AI usage is in it, read once.
      expect(usageReads).toHaveBeenCalledTimes(1);
      expect(buttonIn(summary(), 'Change Plan')).toBeDefined();
      const manage = buttonIn(summary(), 'Manage Billing');
      expect(manage.getAttribute('title')).toBe(
        'Update your payment method, billing address and tax ID on Stripe',
      );
      expect(manage.querySelector('svg')).not.toBeNull();
    });

    it('opens Stripe’s billing page from Manage billing, as before', async () => {
      active();
      await render(true);
      await act(async () => buttonIn(summary(), 'Manage Billing').click());
      expect(fetch).toHaveBeenCalledWith('/api/stripe/portal', { method: 'POST' });
      expect(window.location.hash).toBe('#stripe-portal');
    });

    it('says when a plan set to end ends, and opens on Plans, where it can be kept', async () => {
      active('growth', { cancelAtPeriodEnd: true });
      await render(true);
      expect(summary().textContent).toContain('Subscription ends on December 21, 2026');
      expect(summary().textContent).not.toContain('Renews on');
      expect(selected()).toEqual(['Plans']);
    });

    // Owner (11 Dec 2026): Plans first, Add-ons second, and it opens on Plans.
    it('lists Plans, Add-ons, Invoices and opens on Plans while a plan runs', async () => {
      active();
      await render(true);
      expect(
        [...container.querySelectorAll<HTMLElement>('[role="tab"]')].map((el) => el.textContent),
      ).toEqual(['Plans', 'Add-ons', 'Invoices']);
      expect(selected()).toEqual(['Plans']);
    });

    it('keeps every view mounted, and Change plan moves back to Plans', async () => {
      active();
      invoices.count = 12;
      await render(true);
      expect(tab('Invoices').textContent).toBe('Invoices12');
      // Each view reads as it did on one page: all three are there, two hidden.
      expect(panelOf('plan-switcher').hasAttribute('hidden')).toBe(false);
      expect(panelOf('plan-add-ons-card').hasAttribute('hidden')).toBe(true);
      expect(panelOf('add-ons-card').hasAttribute('hidden')).toBe(true);
      expect(panelOf('invoice-list').hasAttribute('hidden')).toBe(true);

      await act(async () => tab('Add-ons').click());
      expect(selected()).toEqual(['Add-ons']);
      expect(panelOf('plan-add-ons-card').hasAttribute('hidden')).toBe(false);
      expect(panelOf('add-ons-card').hasAttribute('hidden')).toBe(false);
      // The view picked is in the address, so a reload opens it again.
      expect(new URLSearchParams(window.location.search).get('view')).toBe('addons');

      await act(async () => buttonIn(summary(), 'Change Plan').click());
      expect(selected()).toEqual(['Plans']);
      expect(panelOf('plan-switcher').hasAttribute('hidden')).toBe(false);
      expect(new URLSearchParams(window.location.search).get('view')).toBe('plans');

      await act(async () => tab('Invoices').click());
      expect(selected()).toEqual(['Invoices12']);
      expect(panelOf('invoice-list').hasAttribute('hidden')).toBe(false);
    });

    it('opens the view an address names', async () => {
      active();
      for (const [address, view] of [
        ['/dashboard/settings/billing?view=invoices', 'Invoices'],
        ['/dashboard/settings/billing?view=addons', 'Add-ons'],
        ['/dashboard/settings/billing?add=tracking#plan-add-ons', 'Add-ons'],
        ['/dashboard/settings/billing#plan-add-ons', 'Add-ons'],
        ['/dashboard/settings/billing?checkout=canceled', 'Plans'],
      ] as const) {
        window.history.replaceState(null, '', address);
        act(() => root.unmount());
        root = createRoot(container);
        await render(true);
        expect(selected(), address).toEqual([view]);
      }
    });

    it('opens the view of a link within the app, which changes the address after the first render', async () => {
      active();
      function Address() {
        useInsertionEffect(() => {
          window.history.replaceState(null, '', '/dashboard/settings/billing?view=addons');
        }, []);
        return null;
      }
      await render(true, 'en', <Address />);
      expect(selected()).toEqual(['Add-ons']);
    });

    it('opens on Plans while no plan runs, its title on the button and over the cards', async () => {
      org = { plan: 'growth', subscription_status: 'canceled' };
      await render(true);
      expect(selected()).toEqual(['Plans']);
      expect(buttonIn(summary(), 'Choose a plan')).toBeDefined();
      expect(panelOf('plan-switcher').querySelector('h2')?.textContent).toBe('Choose a plan');
    });
  });
});
