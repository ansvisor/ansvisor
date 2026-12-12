import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Which organizations the nightly work may still run for (2026-10-27): on
 * the cloud, those with an active or trialing subscription; self-hosted,
 * every one, without a read. Never a demo brand (00380), on either.
 */

const reads = [];
let rows = {};
let failWith = null;
vi.mock('../config/supabase.js', () => ({
  default: {
    from: (table) => {
      const read = { table };
      reads.push(read);
      const chain = {
        select: (columns) => {
          read.columns = columns;
          return chain;
        },
        in: (column, ids) => {
          read.in = [column, ids];
          return chain;
        },
        then: (resolve, reject) =>
          Promise.resolve(
            failWith
              ? { data: null, error: { message: failWith } }
              : {
                  data: (rows[table] ?? []).filter((row) => ids(read).includes(row.id)),
                  error: null,
                },
          ).then(resolve, reject),
      };
      return chain;
    },
  },
}));

const ids = (read) => read.in?.[1] ?? [];

const {
  ACTIVE_SUBSCRIPTION_STATUSES,
  CACHED_ANSWER_MS,
  CACHED_INACTIVE_MS,
  MAX_CACHED_ANSWERS,
  activeBrandFilter,
  activeOrgFilter,
  brandStopReason,
  brandStopReasons,
  clearCachedAnswers,
  isBrandActive,
  isBrandActiveCached,
  isBrandTracked,
  isOrgActive,
  isOrgActiveCached,
  onlyTrackedBrands,
  trackedBrandColumns,
  trackedBrandFilter,
} = await import('./active-subscriptions.js');
const { isSubscriptionActive } = await import('../config/plans.js');

beforeEach(() => {
  reads.length = 0;
  failWith = null;
  clearCachedAnswers();
  rows = {
    organizations: [
      { id: 'trialing', subscription_status: 'trialing' },
      { id: 'active', subscription_status: 'active' },
      { id: 'canceled', subscription_status: 'canceled' },
      { id: 'past-due', subscription_status: 'past_due' },
      { id: 'incomplete', subscription_status: 'incomplete' },
    ],
    brands: [
      { id: 'b-active', is_active: true, organizations: { subscription_status: 'active' } },
      { id: 'b-trialing', is_active: true, organizations: { subscription_status: 'trialing' } },
      { id: 'b-canceled', is_active: true, organizations: { subscription_status: 'canceled' } },
      { id: 'b-orphan', is_active: true, organizations: null },
      {
        id: 'b-demo',
        is_demo: true,
        is_active: true,
        organizations: { subscription_status: 'active' },
      },
      { id: 'b-paused', is_active: false, organizations: { subscription_status: 'active' } },
    ],
  };
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('self-hosted', () => {
  beforeEach(() => vi.stubEnv('IS_CLOUD', 'false'));

  it('lets every organization through without reading anything', async () => {
    const isOrgActive = await activeOrgFilter(['canceled', 'anything']);

    expect(isOrgActive('canceled')).toBe(true);
    expect(isOrgActive(undefined)).toBe(true);
    expect(reads).toHaveLength(0);
  });

  it('lets every brand through but a demo one, reading only which is which', async () => {
    const isBrandActive = await activeBrandFilter(['b-canceled', 'b-orphan', 'b-demo']);

    expect(['b-canceled', 'b-orphan', 'b-demo'].filter(isBrandActive)).toEqual([
      'b-canceled',
      'b-orphan',
    ]);
    expect(reads).toEqual([
      { table: 'brands', columns: 'id, is_demo', in: ['id', ['b-canceled', 'b-orphan', 'b-demo']] },
    ]);
  });
});

describe('cloud', () => {
  beforeEach(() => vi.stubEnv('IS_CLOUD', 'true'));

  it('lets through only the organizations with an active or trialing subscription', async () => {
    const isActive = await activeOrgFilter([
      'trialing',
      'active',
      'canceled',
      'past-due',
      'incomplete',
      'missing',
      'active',
      null,
    ]);

    expect(
      ['trialing', 'active', 'canceled', 'past-due', 'incomplete', 'missing'].filter(isActive),
    ).toEqual(['trialing', 'active']);
    // One read, each id once.
    expect(reads).toEqual([
      {
        table: 'organizations',
        columns: 'id, subscription_status',
        in: ['id', ['trialing', 'active', 'canceled', 'past-due', 'incomplete', 'missing']],
      },
    ]);
  });

  it('lets through only the brands whose organization has one, never a demo brand', async () => {
    const all = ['b-active', 'b-trialing', 'b-canceled', 'b-orphan', 'b-demo'];
    const isActive = await activeBrandFilter(all);

    expect(all.filter(isActive)).toEqual(['b-active', 'b-trialing']);
    expect(reads[0]).toMatchObject({
      table: 'brands',
      columns: 'id, is_demo, organizations(subscription_status)',
    });
  });

  it('reads nothing and lets nothing through for no ids', async () => {
    expect((await activeOrgFilter([]))('active')).toBe(false);
    expect((await activeBrandFilter([null]))('b-active')).toBe(false);
    expect(reads).toHaveLength(0);
  });

  it('throws when it cannot tell, so a sweep runs for nobody', async () => {
    failWith = 'statement timeout';
    await expect(activeOrgFilter(['active'])).rejects.toThrow(
      'organizations read: statement timeout',
    );
    await expect(activeBrandFilter(['b-active'])).rejects.toThrow('brands read: statement timeout');
  });
});

describe('brandStopReasons and brandStopReason', () => {
  it('says why no work may start: demo_brand before an ended plan, null when it may', async () => {
    vi.stubEnv('IS_CLOUD', 'true');
    const reasonFor = await brandStopReasons(['b-active', 'b-canceled', 'b-orphan', 'b-demo']);
    expect(['b-active', 'b-canceled', 'b-orphan', 'b-demo', 'b-missing'].map(reasonFor)).toEqual([
      null,
      'subscription_inactive',
      'subscription_inactive',
      'demo_brand',
      'subscription_inactive',
    ]);
    expect(reads).toHaveLength(1);
  });

  it('self-hosted, stops only a demo brand', async () => {
    vi.stubEnv('IS_CLOUD', 'false');
    expect(await brandStopReason('b-canceled')).toBe(null);
    expect(await brandStopReason('b-demo')).toBe('demo_brand');
  });

  it('reads nothing for no ids', async () => {
    expect((await brandStopReasons([]))('b-active')).toBe('subscription_inactive');
    expect(reads).toHaveLength(0);
  });

  it('stops a paused brand only when asked, after a demo brand and an ended plan', async () => {
    vi.stubEnv('IS_CLOUD', 'true');
    rows.brands.push({
      id: 'b-paused-canceled',
      is_active: false,
      organizations: { subscription_status: 'canceled' },
    });
    expect(await brandStopReason('b-paused')).toBe(null);
    expect(reads[0].columns).toBe('id, is_demo, organizations(subscription_status)');

    const reasonFor = await brandStopReasons(['b-paused', 'b-paused-canceled', 'b-active'], {
      paused: true,
    });
    expect(['b-paused', 'b-paused-canceled', 'b-active'].map(reasonFor)).toEqual([
      'brand_paused',
      'subscription_inactive',
      null,
    ]);
    expect(reads[1].columns).toBe('id, is_demo, is_active, organizations(subscription_status)');
    expect(await brandStopReason('b-paused', { paused: true })).toBe('brand_paused');
  });
});

/**
 * A tracked brand (2026-12-12): the background work runs only for one whose
 * organization is on a plan (cloud), that isn't a demo brand and that isn't
 * paused (brands.is_active, 00020).
 */
describe('trackedBrandFilter and isBrandTracked', () => {
  const all = ['b-active', 'b-trialing', 'b-canceled', 'b-orphan', 'b-demo', 'b-paused'];

  it('on the cloud, lets through only a brand on a plan, not a demo, not paused', async () => {
    vi.stubEnv('IS_CLOUD', 'true');
    const isTracked = await trackedBrandFilter(all);

    expect(all.filter(isTracked)).toEqual(['b-active', 'b-trialing']);
    expect(isTracked('b-missing')).toBe(false);
    expect(reads).toEqual([
      {
        table: 'brands',
        columns: 'id, is_demo, is_active, organizations(subscription_status)',
        in: ['id', all],
      },
    ]);
  });

  it('self-hosted, skips the plan (there is none) and leaves out only paused and demo brands', async () => {
    vi.stubEnv('IS_CLOUD', 'false');
    const isTracked = await trackedBrandFilter(all);

    expect(all.filter(isTracked)).toEqual(['b-active', 'b-trialing', 'b-canceled', 'b-orphan']);
    // No organization is read: billing doesn't apply.
    expect(reads).toEqual([
      { table: 'brands', columns: 'id, is_demo, is_active', in: ['id', all] },
    ]);
  });

  it('tells one brand', async () => {
    vi.stubEnv('IS_CLOUD', 'true');
    expect(await isBrandTracked('b-trialing')).toBe(true);
    expect(await isBrandTracked('b-paused')).toBe(false);
    expect(await isBrandTracked('b-canceled')).toBe(false);
    vi.stubEnv('IS_CLOUD', 'false');
    expect(await isBrandTracked('b-canceled')).toBe(true);
    expect(await isBrandTracked('b-paused')).toBe(false);
    expect(await isBrandTracked('b-demo')).toBe(false);
  });

  it('lets nothing through for no ids, and throws when it cannot tell', async () => {
    expect((await trackedBrandFilter([]))('b-active')).toBe(false);
    expect(reads).toHaveLength(0);
    failWith = 'statement timeout';
    await expect(trackedBrandFilter(['b-active'])).rejects.toThrow(
      'brands read: statement timeout',
    );
  });
});

/**
 * The same test in a query, for a sweep that reads a bounded number of rows
 * with the brand embedded.
 */
describe('trackedBrandColumns and onlyTrackedBrands', () => {
  /** A query that records its filters, and keeps the rows they let through. */
  function recordingQuery() {
    const filters = [];
    const query = {
      filters,
      eq: (column, value) => {
        filters.push(['eq', column, value]);
        return query;
      },
      in: (column, values) => {
        filters.push(['in', column, values]);
        return query;
      },
      keeps: (row) =>
        filters.every(([kind, column, value]) => {
          const at = column.split('.').reduce((v, key) => v?.[key], row);
          return kind === 'eq' ? at === value : value.includes(at);
        }),
    };
    return query;
  }
  // As the database has them: is_demo is never null (false by default).
  const embedded = () =>
    rows.brands.map((brand) => ({ brand_id: brand.id, brands: { is_demo: false, ...brand } }));

  it('on the cloud, embeds the plan and keeps the rows trackedBrandFilter lets through', async () => {
    vi.stubEnv('IS_CLOUD', 'true');
    expect(trackedBrandColumns()).toBe(
      'is_demo, is_active, organizations!inner(subscription_status)',
    );
    const query = onlyTrackedBrands(recordingQuery());
    expect(query.filters).toEqual([
      ['eq', 'brands.is_demo', false],
      ['eq', 'brands.is_active', true],
      ['in', 'brands.organizations.subscription_status', ['active', 'trialing']],
    ]);
    const isTracked = await trackedBrandFilter(rows.brands.map((b) => b.id));
    expect(
      embedded()
        .filter(query.keeps)
        .map((row) => row.brand_id),
    ).toEqual(rows.brands.map((b) => b.id).filter(isTracked));
  });

  it('self-hosted, neither embeds nor filters the plan', async () => {
    vi.stubEnv('IS_CLOUD', 'false');
    expect(trackedBrandColumns()).toBe('is_demo, is_active');
    const query = onlyTrackedBrands(recordingQuery(), 'actions.brands');
    expect(query.filters).toEqual([
      ['eq', 'actions.brands.is_demo', false],
      ['eq', 'actions.brands.is_active', true],
    ]);
    const isTracked = await trackedBrandFilter(rows.brands.map((b) => b.id));
    const nested = embedded().map((row) => ({ ...row, actions: { brands: row.brands } }));
    expect(nested.filter(query.keeps).map((row) => row.brand_id)).toEqual(
      rows.brands.map((b) => b.id).filter(isTracked),
    );
  });

  it('leaves the plan to the sweep with subscription: false', () => {
    vi.stubEnv('IS_CLOUD', 'true');
    const query = onlyTrackedBrands(recordingQuery(), 'brands', { subscription: false });
    expect(query.filters).toEqual([
      ['eq', 'brands.is_demo', false],
      ['eq', 'brands.is_active', true],
    ]);
  });
});

describe('isOrgActive', () => {
  it('tells one organization, on the cloud by its subscription, self-hosted always', async () => {
    vi.stubEnv('IS_CLOUD', 'true');
    expect(await isOrgActive('trialing')).toBe(true);
    expect(await isOrgActive('canceled')).toBe(false);
    vi.stubEnv('IS_CLOUD', 'false');
    reads.length = 0;
    expect(await isOrgActive('canceled')).toBe(true);
    expect(reads).toHaveLength(0);
  });
});

describe('isBrandActive', () => {
  it("tells one brand by its organization's subscription, self-hosted always", async () => {
    vi.stubEnv('IS_CLOUD', 'true');
    expect(await isBrandActive('b-trialing')).toBe(true);
    expect(await isBrandActive('b-canceled')).toBe(false);
    expect(await isBrandActive('b-orphan')).toBe(false);
    vi.stubEnv('IS_CLOUD', 'false');
    expect(await isBrandActive('b-canceled')).toBe(true);
  });

  it('never tells a demo brand active, on the cloud or self-hosted', async () => {
    vi.stubEnv('IS_CLOUD', 'true');
    expect(await isBrandActive('b-demo')).toBe(false);
    vi.stubEnv('IS_CLOUD', 'false');
    expect(await isBrandActive('b-demo')).toBe(false);
  });
});

/**
 * What outside sites send us (2026-10-27): one read per organization or
 * brand every CACHED_ANSWER_MS, not one per event.
 */
describe('isOrgActiveCached and isBrandActiveCached', () => {
  const T0 = 1_800_000_000_000;

  it('keeps an active answer for minutes, without a read, until they are up', async () => {
    vi.stubEnv('IS_CLOUD', 'true');
    expect(await isOrgActiveCached('active', { now: T0 })).toBe(true);
    expect(reads).toHaveLength(1);

    // The plan ends meanwhile: still the kept answer, without a read.
    rows.organizations.find((org) => org.id === 'active').subscription_status = 'canceled';
    expect(await isOrgActiveCached('active', { now: T0 + CACHED_ANSWER_MS - 1 })).toBe(true);
    expect(reads).toHaveLength(1);

    // Once they are up, read again.
    expect(await isOrgActiveCached('active', { now: T0 + CACHED_ANSWER_MS })).toBe(false);
    expect(reads).toHaveLength(2);
  });

  it('keeps an inactive answer a minute at most, so a plan bought now counts soon', async () => {
    vi.stubEnv('IS_CLOUD', 'true');
    expect(CACHED_INACTIVE_MS).toBeLessThanOrEqual(60_000);
    expect(await isOrgActiveCached('canceled', { now: T0 })).toBe(false);
    expect(await isBrandActiveCached('b-canceled', { now: T0 })).toBe(false);

    rows.organizations.find((org) => org.id === 'canceled').subscription_status = 'active';
    rows.brands.find((brand) => brand.id === 'b-canceled').organizations.subscription_status =
      'trialing';
    expect(await isOrgActiveCached('canceled', { now: T0 + CACHED_INACTIVE_MS - 1 })).toBe(false);
    expect(reads).toHaveLength(2);
    expect(await isOrgActiveCached('canceled', { now: T0 + CACHED_INACTIVE_MS })).toBe(true);
    expect(await isBrandActiveCached('b-canceled', { now: T0 + CACHED_INACTIVE_MS })).toBe(true);
    expect(reads).toHaveLength(4);
  });

  it('keeps organizations and brands apart, and a burst waits on one read', async () => {
    vi.stubEnv('IS_CLOUD', 'true');
    const answers = await Promise.all([
      isBrandActiveCached('b-active', { now: T0 }),
      isBrandActiveCached('b-active', { now: T0 }),
      isBrandActiveCached('b-canceled', { now: T0 }),
      isOrgActiveCached('active', { now: T0 }),
    ]);
    expect(answers).toEqual([true, true, false, true]);
    expect(reads.map((read) => [read.table, read.in[1]])).toEqual([
      ['brands', ['b-active']],
      ['brands', ['b-canceled']],
      ['organizations', ['active']],
    ]);
  });

  it("doesn't keep a read that failed: the next event asks again", async () => {
    vi.stubEnv('IS_CLOUD', 'true');
    failWith = 'statement timeout';
    await expect(isOrgActiveCached('active', { now: T0 })).rejects.toThrow('statement timeout');
    failWith = null;
    expect(await isOrgActiveCached('active', { now: T0 + 1 })).toBe(true);
    expect(reads).toHaveLength(2);
  });

  it('forgets the oldest answer first once full', async () => {
    vi.stubEnv('IS_CLOUD', 'true');
    for (let i = 0; i < MAX_CACHED_ANSWERS; i++) await isOrgActiveCached(`org-${i}`, { now: T0 });
    await isOrgActiveCached('one-more', { now: T0 });
    reads.length = 0;
    await isOrgActiveCached(`org-${MAX_CACHED_ANSWERS - 1}`, { now: T0 });
    expect(reads).toHaveLength(0);
    await isOrgActiveCached('org-0', { now: T0 });
    expect(reads).toHaveLength(1);
  });

  it('lets nothing through without an id, and everything self-hosted, without a read', async () => {
    vi.stubEnv('IS_CLOUD', 'true');
    expect(await isOrgActiveCached(null, { now: T0 })).toBe(false);
    expect(await isBrandActiveCached(undefined, { now: T0 })).toBe(false);
    vi.stubEnv('IS_CLOUD', 'false');
    expect(await isOrgActiveCached('canceled', { now: T0 })).toBe(true);
    expect(await isBrandActiveCached('b-canceled', { now: T0 })).toBe(true);
    expect(reads).toHaveLength(0);
  });
});

describe('ACTIVE_SUBSCRIPTION_STATUSES', () => {
  it('is what isSubscriptionActive takes as active, for a filter in a query', () => {
    vi.stubEnv('IS_CLOUD', 'true');
    const statuses = [
      'active',
      'trialing',
      'past_due',
      'canceled',
      'unpaid',
      'incomplete',
      'incomplete_expired',
      'paused',
      null,
    ];
    expect(statuses.filter((status) => isSubscriptionActive(status))).toEqual(
      ACTIVE_SUBSCRIPTION_STATUSES,
    );
  });
});
