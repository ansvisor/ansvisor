import { describe, expect, it, vi } from 'vitest';
import { NO_CARD_TRIAL, PLANS, applyNoCardTrial, noCardTrialScrapers } from '@/config/plans';
import { planFromOrgRow } from '@/lib/guards/plan-row';

vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: {} }));
vi.mock('@/lib/stripe', () => ({ stripe: {} }));

import {
  NO_CARD_METADATA_KEY,
  isDisposableMail,
  mailDomain,
  noCardSubscriptionParams,
  noCardTrialDailyCap,
  noCardTrialOn,
  noCardTrialRefusal,
  updatedSubscriptionPlan,
  utcDayStart,
  type NoCardTrialDb,
} from './no-card-trial';

/** An organizations table that answers each count with the next of `counts`. */
function fakeDb(counts: (number | 'error')[]) {
  const calls: { method: string; args: unknown[] }[] = [];
  const answer = () => {
    const next = counts.shift();
    return Promise.resolve(
      next === 'error'
        ? { count: null, error: new Error('down') }
        : { count: next ?? 0, error: null },
    );
  };
  const query = {
    eq: (...args: unknown[]) => (calls.push({ method: 'eq', args }), answer()),
    ilike: (...args: unknown[]) => (calls.push({ method: 'ilike', args }), answer()),
    gte: (...args: unknown[]) => (calls.push({ method: 'gte', args }), answer()),
  };
  const db = { from: () => ({ select: () => query }) } as unknown as NoCardTrialDb;
  return { db, calls };
}

describe('the switch and the daily cap', () => {
  it('follows NO_CARD_TRIAL=on|off, else the config (on)', () => {
    expect(noCardTrialOn({ NO_CARD_TRIAL: 'on' })).toBe(true);
    expect(noCardTrialOn({ NO_CARD_TRIAL: 'OFF' })).toBe(false);
    expect(noCardTrialOn({})).toBe(NO_CARD_TRIAL.enabled);
    expect(NO_CARD_TRIAL.enabled).toBe(true);
  });

  it('takes the cap from the env when it is a whole number, else 20', () => {
    expect(noCardTrialDailyCap({ NO_CARD_TRIAL_DAILY_CAP: '35' })).toBe(35);
    expect(noCardTrialDailyCap({ NO_CARD_TRIAL_DAILY_CAP: 'lots' })).toBe(20);
    expect(noCardTrialDailyCap({})).toBe(20);
  });
});

describe('addresses', () => {
  it('reads the domain, lowercased, and nothing from a non-address', () => {
    expect(mailDomain(' Ada@Example.COM ')).toBe('example.com');
    expect(mailDomain('nobody')).toBeNull();
    expect(mailDomain('a@localhost')).toBeNull();
  });

  it('knows throwaway domains, their subdomains too', () => {
    expect(isDisposableMail('x@mailinator.com')).toBe(true);
    expect(isDisposableMail('x@eu.mailinator.com')).toBe(true);
    expect(isDisposableMail('x@example.com')).toBe(false);
  });
});

describe('noCardTrialRefusal', () => {
  const now = new Date('2026-12-04T15:00:00Z');

  it('refuses bad and throwaway addresses before reading anything', async () => {
    const { db, calls } = fakeDb([]);
    expect(await noCardTrialRefusal(db, null, { now, cap: 20 })).toBe('bad_email');
    expect(await noCardTrialRefusal(db, 'x@yopmail.com', { now, cap: 20 })).toBe(
      'disposable_email',
    );
    expect(calls).toEqual([]);
  });

  it('counts a company by its domain, a public mail address alone', async () => {
    const company = fakeDb([1]);
    expect(await noCardTrialRefusal(company.db, 'b@acme.io', { now, cap: 20 })).toBe(
      'trial_unavailable',
    );
    expect(company.calls[0]).toEqual({
      method: 'ilike',
      args: ['no_card_trial_email', '%@acme.io'],
    });

    const gmail = fakeDb([0, 0]);
    expect(await noCardTrialRefusal(gmail.db, 'B@gmail.com', { now, cap: 20 })).toBeNull();
    expect(gmail.calls[0]).toEqual({ method: 'eq', args: ['no_card_trial_email', 'b@gmail.com'] });
  });

  it('sends the day past its cap to the card trial, from the UTC day start', async () => {
    const full = fakeDb([0, 20]);
    expect(await noCardTrialRefusal(full.db, 'b@acme.io', { now, cap: 20 })).toBe('daily_cap');
    expect(full.calls[1]).toEqual({
      method: 'gte',
      args: ['no_card_trial_started_at', '2026-12-04T00:00:00.000Z'],
    });
    expect(await noCardTrialRefusal(fakeDb([0, 19]).db, 'b@acme.io', { now, cap: 20 })).toBeNull();
    expect(await noCardTrialRefusal(fakeDb([0]).db, 'b@acme.io', { now, cap: 0 })).toBe(
      'daily_cap',
    );
  });

  it('never opens the door when a read fails', async () => {
    expect(await noCardTrialRefusal(fakeDb(['error']).db, 'b@acme.io', { now, cap: 20 })).toBe(
      'daily_cap',
    );
    expect(await noCardTrialRefusal(fakeDb([0, 'error']).db, 'b@acme.io', { now, cap: 20 })).toBe(
      'daily_cap',
    );
  });

  it('starts the day at UTC midnight', () => {
    expect(utcDayStart(new Date('2026-12-04T23:59:00+03:00')).toISOString()).toBe(
      '2026-12-04T00:00:00.000Z',
    );
  });
});

describe('noCardSubscriptionParams', () => {
  it('is Starter monthly on trial, canceled at its end without a card', () => {
    const params = noCardSubscriptionParams({
      customerId: 'cus1',
      priceId: 'price_starter',
      organizationId: 'org1',
      userId: 'u1',
      intendedPlan: 'growth',
    });
    expect(params).toMatchObject({
      customer: 'cus1',
      items: [{ price: 'price_starter', quantity: 1 }],
      trial_period_days: 7,
      trial_settings: { end_behavior: { missing_payment_method: 'cancel' } },
      metadata: { organization_id: 'org1', plan_id: 'starter', [NO_CARD_METADATA_KEY]: 'true' },
    });
    expect(params).not.toHaveProperty('default_payment_method');
  });
});

describe('updatedSubscriptionPlan', () => {
  const noCard = { plan_id: 'growth', [NO_CARD_METADATA_KEY]: 'true' };

  it('leaves a trial without a card on its own plan while it trials, a card saved for Growth or not', () => {
    expect(updatedSubscriptionPlan({ status: 'trialing', metadata: noCard })).toBeNull();
  });

  it('gives the plan saved for once that trial ends, paid or not', () => {
    expect(updatedSubscriptionPlan({ status: 'active', metadata: noCard })).toBe('growth');
    expect(updatedSubscriptionPlan({ status: 'past_due', metadata: noCard })).toBe('growth');
  });

  it("gives any other subscription its metadata's plan, trialing included", () => {
    expect(updatedSubscriptionPlan({ status: 'trialing', metadata: { plan_id: 'growth' } })).toBe(
      'growth',
    );
    // A trial started now: its flag is cleared as the plan starts.
    expect(
      updatedSubscriptionPlan({
        status: 'active',
        metadata: { plan_id: 'starter', [NO_CARD_METADATA_KEY]: '' },
      }),
    ).toBe('starter');
    expect(updatedSubscriptionPlan({ status: 'active', metadata: {} })).toBeNull();
  });

  it('gives an agency plan none: it opens only once paid, with its limits (agency PR 1)', () => {
    const agency = { plan_id: 'enterprise', contract_plan: 'agency_25' };
    for (const status of ['incomplete', 'active', 'trialing'] as const) {
      expect(updatedSubscriptionPlan({ status, metadata: agency })).toBeNull();
    }
    expect(
      updatedSubscriptionPlan({
        status: 'active',
        metadata: { ...agency, [NO_CARD_METADATA_KEY]: 'true' },
      }),
    ).toBeNull();
    // Enterprise set up by hand, with no preset, still gets its plan.
    expect(updatedSubscriptionPlan({ status: 'active', metadata: { plan_id: 'enterprise' } })).toBe(
      'enterprise',
    );
  });
});

describe('applyNoCardTrial', () => {
  const trial = { subscription_status: 'trialing', trial_without_card: true };

  it('gives an extended trial 50 prompts on the chosen plan’s platforms (00655)', () => {
    const extended = { ...trial, no_card_trial_extended_at: '2026-12-22T10:00:00Z' };
    const growth = applyNoCardTrial(PLANS.starter, { ...extended, no_card_trial_plan: 'growth' });
    expect(growth.trialExtended).toBe(true);
    expect(growth.limits.maxPrompts).toBe(50);
    expect(growth.limits.maxPlatforms).toBe(5);
    expect(growth.limits.allowedScrapers).toEqual(NO_CARD_TRIAL.extension.scrapers.growth);
    expect(growth.limits.maxBrands).toBe(1);
    expect(growth.limits.features).not.toContain('ai_agent');
    expect(growth.limits.features).not.toContain('api_access');

    const starter = applyNoCardTrial(PLANS.starter, { ...extended, no_card_trial_plan: 'starter' });
    expect(starter.limits.maxPrompts).toBe(50);
    expect(starter.limits.allowedScrapers).toEqual(['chatgpt-web', 'gemini-web']);
  });

  it('reads the extension from the organization row, as the guards do', () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    const plan = planFromOrgRow({
      plan: 'starter',
      ...trial,
      no_card_trial_plan: 'growth',
      no_card_trial_extended_at: '2026-12-22T10:00:00Z',
    });
    expect(plan.limits.maxPrompts).toBe(50);
    expect(plan.limits.maxPlatforms).toBe(5);
    vi.unstubAllEnvs();
  });

  it('names each trial’s platforms', () => {
    expect(noCardTrialScrapers({})).toBeNull();
    expect(noCardTrialScrapers({ no_card_trial_plan: 'growth' })).toEqual(
      NO_CARD_TRIAL.growthScrapers,
    );
    expect(
      noCardTrialScrapers({ no_card_trial_plan: 'growth', no_card_trial_extended_at: 'x' }),
    ).toHaveLength(5);
    expect(noCardTrialScrapers({ no_card_trial_extended_at: 'x' })).toHaveLength(2);
  });

  it('caps prompts and brands and withholds agents and the API, while it runs', () => {
    const plan = applyNoCardTrial(PLANS.starter, trial);
    expect(plan.noCardTrial).toBe(true);
    expect(plan.limits.maxPrompts).toBe(25);
    expect(plan.limits.maxBrands).toBe(1);
    expect(plan.limits.features).not.toContain('api_access');
    expect(plan.limits.features).not.toContain('ai_agent');
    expect(plan.limits.allowedScrapers).toEqual(['chatgpt-web', 'gemini-web']);
  });

  it('adds Google AI Overviews to a trial started from Growth', () => {
    const plan = applyNoCardTrial(PLANS.starter, { ...trial, no_card_trial_plan: 'growth' });
    expect(plan.limits.allowedScrapers).toEqual(['chatgpt-web', 'gemini-web', 'google-aio']);
    expect(plan.limits.maxPlatforms).toBe(3);
    expect(plan.limits.maxPrompts).toBe(25);
  });

  it('keeps the trial limits when a $0 invoice left it reading active', () => {
    const plan = applyNoCardTrial(PLANS.starter, { ...trial, subscription_status: 'active' });
    expect(plan.limits.maxPrompts).toBe(25);
  });

  it('leaves every other workspace its plan', () => {
    expect(applyNoCardTrial(PLANS.starter, { subscription_status: 'trialing' })).toBe(
      PLANS.starter,
    );
    expect(
      applyNoCardTrial(PLANS.growth, { subscription_status: 'active', trial_without_card: false }),
    ).toBe(PLANS.growth);
    expect(
      applyNoCardTrial(PLANS.starter, {
        subscription_status: 'canceled',
        trial_without_card: true,
      }),
    ).toBe(PLANS.starter);
    expect(applyNoCardTrial(PLANS.starter, null)).toBe(PLANS.starter);
  });
});
