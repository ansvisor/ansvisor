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

/** What the staff Accounts page says an account and its brands used, and cost us (00623). */

const counts = (over: Partial<Record<string, number>> = {}) => ({
  answers: 0,
  aiUses: 0,
  aiCostUsd: 0,
  contentDrafts: 0,
  opportunities: 0,
  siteAudits: 0,
  ...over,
});

const { answerCostUsd, brandUsageOf, byCost, withEstimate } = await import('./staff-accounts');

describe('answerCostUsd', () => {
  it('reads the server’s rate, and has none when it is unset or not a number', () => {
    expect(answerCostUsd('0.25')).toBe(0.25);
    expect(answerCostUsd(' 1 ')).toBe(1);
    expect(answerCostUsd('0')).toBe(0);
    expect(answerCostUsd(undefined)).toBeNull();
    expect(answerCostUsd('')).toBeNull();
    expect(answerCostUsd('  ')).toBeNull();
    expect(answerCostUsd('abc')).toBeNull();
    expect(answerCostUsd('-1')).toBeNull();
  });
});

describe('withEstimate', () => {
  it('is the answers at the rate plus the AI spend recorded', () => {
    expect(withEstimate(counts({ answers: 1000, aiCostUsd: 3.5 }), 0.5).estCostUsd).toBe(503.5);
  });

  it('has no estimate without a rate, but keeps the counts', () => {
    const figures = withEstimate(counts({ answers: 10, aiUses: 2 }), null);
    expect(figures.estCostUsd).toBeNull();
    expect(figures.answers).toBe(10);
    expect(figures.aiUses).toBe(2);
  });
});

describe('byCost', () => {
  it('puts the most costly first; without a rate, the most answers', () => {
    const cheap = withEstimate(counts({ answers: 10 }), 1);
    const dear = withEstimate(counts({ answers: 100 }), 1);
    expect([cheap, dear].sort(byCost)).toEqual([dear, cheap]);
    const few = withEstimate(counts({ answers: 1 }), null);
    const many = withEstimate(counts({ answers: 9 }), null);
    expect([few, many].sort(byCost)).toEqual([many, few]);
  });
});

describe('brandUsageOf', () => {
  const brands = [
    { id: 'b-quiet', name: 'Quiet', is_active: false },
    { id: 'b-busy', name: 'Busy', is_active: true },
    { id: 'b-new', name: 'New', is_active: null },
  ];

  it('lists every brand, the most costly first, paused or not', () => {
    const usage = new Map<string | null, ReturnType<typeof counts>>([
      ['b-busy', counts({ answers: 500, aiCostUsd: 2 })],
      ['b-quiet', counts({ answers: 20 })],
    ]);
    const rows = brandUsageOf(brands, usage, 0.1);
    expect(rows.map((row) => [row.id, row.active])).toEqual([
      ['b-busy', true],
      ['b-quiet', false],
      ['b-new', true],
    ]);
    expect(rows[0].usage.estCostUsd).toBe(52);
    expect(rows[2].usage.answers).toBe(0);
    expect(rows.every((row) => row.stoppedAt === null)).toBe(true);
  });

  it('says how many prompts each brand tracks, and when its last answer came', () => {
    const [row, busy] = brandUsageOf(brands.slice(0, 2), undefined, 1, {
      prompts: new Map([['b-quiet', 30]]),
      lastAnswers: new Map([['b-quiet', '2026-12-20T00:00:00Z']]),
    });
    expect(row).toMatchObject({ prompts: 30, lastAnswerAt: '2026-12-20T00:00:00Z' });
    expect(busy).toMatchObject({ prompts: 0, lastAnswerAt: null });
  });

  it('says when staff stopped a brand (00624)', () => {
    const stopped = brandUsageOf(
      [
        {
          id: 'b-stopped',
          name: 'Stopped',
          is_active: false,
          staff_stopped_at: '2026-12-14T10:00:00Z',
        },
      ],
      undefined,
      null,
    );
    expect(stopped[0]).toMatchObject({ active: false, stoppedAt: '2026-12-14T10:00:00Z' });
  });

  it('adds what isn’t tied to a brand last, only when it used anything', () => {
    const loose = brandUsageOf(
      brands,
      new Map([[null, counts({ aiUses: 4, aiCostUsd: 1.2 })]]),
      0.1,
    );
    expect(loose.at(-1)).toMatchObject({ id: null, name: null });
    expect(loose.at(-1)?.usage.estCostUsd).toBeCloseTo(1.2);
    const none = brandUsageOf(brands, new Map([[null, counts()]]), 0.1);
    expect(none.some((row) => row.id === null)).toBe(false);
    expect(brandUsageOf(brands, undefined, null)).toHaveLength(3);
  });
});
