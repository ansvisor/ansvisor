// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { owedGa4Events, type OwedInput } from './browser-events';
import { GA4_EVENTS_SINCE } from './config';

const made = new Date(GA4_EVENTS_SINCE + 60_000).toISOString();
const trialing = {
  subscription_status: 'trialing',
  plan: 'growth',
  trial_without_card: false,
  no_card_trial_plan: null,
};

function input(over: Partial<OwedInput> = {}, meta: Record<string, unknown> = {}): OwedInput {
  return {
    user: {
      created_at: made,
      invited_at: undefined,
      app_metadata: { provider: 'google', ...meta },
    },
    role: 'admin',
    org: null,
    gaClientId: null,
    ...over,
  };
}

describe('owedGa4Events', () => {
  it('owes a new account its sign_up, with how it signed up, and claims it', () => {
    const owed = owedGa4Events(input({ gaClientId: '1.2' }));
    expect(owed.events).toEqual([{ name: 'sign_up', params: { method: 'google' } }]);
    expect(owed.write).toMatchObject({ ga4_sign_up_at: expect.any(String), ga_client_id: '1.2' });
    // The trial may still come.
    expect(owed.done).toBe(false);
  });

  it("owes the admin's trial_start with the plan's price, once", () => {
    const owed = owedGa4Events(input({ org: trialing }, { ga4_sign_up_at: 'x' }));
    expect(owed.events).toEqual([
      { name: 'trial_start', params: { plan: 'growth', value: 249, currency: 'USD' } },
    ]);
    expect(owed.write).toHaveProperty('ga4_trial_start_at');
    expect(owed.done).toBe(true);

    const again = owedGa4Events(
      input({ org: trialing }, { ga4_sign_up_at: 'x', ga4_trial_start_at: 'y' }),
    );
    expect(again).toEqual({ events: [], write: {}, done: true });
  });

  it("reads a trial without a card's own plan", () => {
    const owed = owedGa4Events(
      input(
        {
          org: {
            ...trialing,
            plan: 'free',
            trial_without_card: true,
            no_card_trial_plan: 'starter',
          },
        },
        { ga4_sign_up_at: 'x' },
      ),
    );
    expect(owed.events).toEqual([
      { name: 'trial_start', params: { plan: 'starter', value: 49, currency: 'USD' } },
    ]);
  });

  it('owes nothing to an older account, an invited one or a member', () => {
    const old = input();
    old.user.created_at = new Date(GA4_EVENTS_SINCE - 1).toISOString();
    expect(owedGa4Events(old)).toEqual({ events: [], write: {}, done: true });

    const invited = input();
    invited.user.invited_at = made;
    expect(owedGa4Events(invited).events).toEqual([]);

    const member = owedGa4Events(
      input({ role: 'analyst', org: trialing }, { ga4_sign_up_at: 'x' }),
    );
    expect(member.events).toEqual([]);
    expect(member.done).toBe(true);
  });

  it('never keeps a second client id over the first', () => {
    const owed = owedGa4Events(
      input({ gaClientId: '3.4' }, { ga_client_id: '1.2', ga4_sign_up_at: 'x' }),
    );
    expect(owed.write).toEqual({});
  });
});
