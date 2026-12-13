// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: {} }));

const { escapeLike, isStripeCustomerId, isUuid, parseAccountQuery } =
  await import('./staff-accounts');

/** The staff Accounts page's search box (00618). */

describe('parseAccountQuery', () => {
  it('reads an id, a Stripe customer, an e-mail or a name', () => {
    expect(parseAccountQuery('  11111111-1111-4111-8111-11111111ABCD ')).toEqual({
      kind: 'id',
      value: '11111111-1111-4111-8111-11111111abcd',
    });
    expect(parseAccountQuery('cus_Example123')).toEqual({
      kind: 'customer',
      value: 'cus_Example123',
    });
    expect(parseAccountQuery('Owner@Example.com')).toEqual({
      kind: 'email',
      value: 'owner@example.com',
    });
    expect(parseAccountQuery('Example Agency')).toEqual({ kind: 'name', value: 'Example Agency' });
    expect(parseAccountQuery('   ')).toBeNull();
    expect(parseAccountQuery(undefined)).toBeNull();
  });
});

describe('escapeLike', () => {
  it('reads % and _ (and the escape itself) as themselves', () => {
    expect(escapeLike('100%_off\\now')).toBe('100\\%\\_off\\\\now');
    expect(escapeLike('Example Agency')).toBe('Example Agency');
  });
});

describe('ids', () => {
  it('knows a uuid and a Stripe customer id', () => {
    expect(isUuid('11111111-1111-4111-8111-111111111111')).toBe(true);
    expect(isUuid('nope')).toBe(false);
    expect(isStripeCustomerId('cus_ABC123')).toBe(true);
    expect(isStripeCustomerId('cus_')).toBe(false);
    expect(isStripeCustomerId('cus_abc-1')).toBe(false);
    expect(isStripeCustomerId(null)).toBe(false);
  });
});
