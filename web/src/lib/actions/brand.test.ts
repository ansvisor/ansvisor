import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PLANS, type Plan } from '@/config/plans';

/**
 * createBrand reports the brand limit as a value, not a throw: production
 * masks errors thrown from a server action, so a thrown limit error reached
 * the user as the generic Server Components digest message.
 */

let brandCount = 0;
let countCalls: unknown[][] = [];
let inserted: unknown[] = [];
let readBackFilters: unknown[][][] = [];
let returningRequested = false;
let updates: Record<string, unknown>[] = [];
let plan: Plan;
// The creator and their pick in Settings › Account (00468), for a new brand's tracking zone.
let authUser: { id: string } | null = null;
let profileZone: string | null = null;

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

// What runs once the answer has gone (after()): kept to run by hand.
const later = vi.hoisted(() => ({ tasks: [] as (() => Promise<void>)[], fire: vi.fn() }));
vi.mock('next/server', () => ({
  after: (task: () => Promise<void>) => {
    later.tasks.push(task);
  },
}));
vi.mock('@/lib/chat/agent-triggers', () => ({ fireBrandAdded: later.fire }));
const rematch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/shopping-card-rematch', () => ({ scheduleShoppingCardRematch: rematch }));

vi.mock('@/lib/guards/plan-guard', () => ({
  getOrgPlan: vi.fn(async () => plan),
}));

// Pitch projects (00677): the limits and the marking, decided by the test.
const pitch = vi.hoisted(() => ({
  refusal: { reason: null as string | null, domain: 'northwind.bike' as string | null },
  started: [] as unknown[],
}));
vi.mock('@/lib/pitch-start', () => ({
  PITCH_REFUSAL_TEXT: { running_full: 'All of your pitch projects are running.' },
  pitchStartRefusal: vi.fn(async () => pitch.refusal),
  startPitch: vi.fn(async (_supabase: unknown, args: unknown) => {
    pitch.started.push(args);
    return '2026-12-30T12:00:00.000Z';
  }),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: authUser } }) },
    rpc: async (...call: unknown[]) => {
      countCalls.push(call);
      return { data: brandCount, error: null };
    },
    from: (table: string) => ({
      select: () => {
        const filters: unknown[][] = [];
        const chain = {
          eq: (...filter: unknown[]) => {
            filters.push(filter);
            return chain;
          },
          // The creator's own row: their time zone.
          maybeSingle: async () => ({
            data: table === 'profiles' ? { time_zone: profileZone } : null,
            error: null,
          }),
          // The read-back after the insert (by the id createBrand chose).
          single: async () => {
            readBackFilters.push(filters);
            const id = filters.find(([column]) => column === 'id')?.[1];
            return {
              data: { id, organization_id: 'org-1', name: 'Acme', slug: 'acme' },
              error: null,
            };
          },
        };
        return chain;
      },
      update: (payload: Record<string, unknown>) => {
        updates.push(payload);
        const row = {
          id: 'b1',
          organization_id: 'org-1',
          name: 'Acme',
          slug: 'acme',
          site_type: payload.site_type ?? null,
          brand_domains: [],
        };
        return {
          eq: () => ({ select: () => ({ single: async () => ({ data: row, error: null }) }) }),
        };
      },
      insert: (row: unknown) => {
        inserted.push({ table, row });
        return {
          // insert … returning: refused for a Selected-brands person (00389).
          select: () => {
            returningRequested = true;
            return {
              single: async () => ({
                data: { id: 'b1', organization_id: 'org-1', name: 'Acme', slug: 'acme' },
                error: null,
              }),
            };
          },
          then: (resolve: (value: { error: null }) => void) => resolve({ error: null }),
        };
      },
    }),
  })),
}));

const { createBrand, updateBrand } = await import('./brand');

const input = { organizationId: 'org-1', name: 'Acme', domains: [] };
const capped = (maxBrands: number): Plan => ({
  ...PLANS.enterprise,
  limits: { ...PLANS.enterprise.limits, maxBrands },
});

describe('createBrand plan limit', () => {
  beforeEach(() => {
    inserted = [];
    countCalls = [];
    readBackFilters = [];
    returningRequested = false;
    later.tasks = [];
    later.fire.mockReset();
  });

  it('counts every brand of the organization, whatever the person sees, never the demo brand (00380, 00390)', async () => {
    brandCount = 0;
    plan = capped(5);

    await createBrand(input);

    expect(countCalls).toEqual([['org_brand_count', { p_organization_id: 'org-1' }]]);
  });

  it('returns a readable plan_limit result and inserts nothing at the limit', async () => {
    brandCount = 5;
    plan = capped(5);

    const result = await createBrand(input);

    expect(result).toEqual({
      code: 'plan_limit',
      limit: 'brands',
      error: 'Your plan includes 5 brands. Upgrade your plan to add more.',
    });
    expect(inserted).toEqual([]);
  });

  it('creates the brand below the limit', async () => {
    brandCount = 4;
    plan = capped(5);

    const result = await createBrand(input);

    expect(inserted).toHaveLength(1);
    const { row } = inserted[0] as { row: { id: string } };
    expect(row.id).toMatch(/^[0-9a-f-]{36}$/);
    expect('brand' in result && result.brand.id).toBe(row.id);
  });

  it('inserts with its own id and reads the brand back after, never insert … returning', async () => {
    // A Selected-brands manager (00388/00389) sees a new brand only once the
    // creator grant has run, after the insert: returning would fail RLS.
    brandCount = 0;
    plan = capped(5);

    await createBrand(input);

    const { row } = inserted[0] as { row: { id: string } };
    expect(returningRequested).toBe(false);
    expect(readBackFilters).toEqual([[['id', row.id]]]);
  });

  it('fires the agents’ When a brand is added once the answer has gone, never at the limit (00482)', async () => {
    brandCount = 0;
    plan = capped(5);

    const result = await createBrand(input);

    // Nothing fired while the page waited: it runs after the answer.
    expect(later.fire).not.toHaveBeenCalled();
    expect(later.tasks).toHaveLength(1);
    await later.tasks[0]();
    const id = 'brand' in result ? result.brand.id : null;
    expect(later.fire).toHaveBeenCalledWith(id, expect.any(Date), null);

    // A failed fire is logged; the brand stays.
    later.fire.mockRejectedValueOnce(new Error('down'));
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await createBrand(input);
    await expect(later.tasks[1]()).resolves.toBeUndefined();
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();

    brandCount = 5;
    later.tasks = [];
    await createBrand(input);
    expect(later.tasks).toEqual([]);
  });
});

describe('a brand’s daily tracking time zone (00627)', () => {
  const brandRow = () =>
    (
      inserted.find((entry) => (entry as { table: string }).table === 'brands') as {
        row: Record<string, unknown>;
      }
    ).row;

  beforeEach(() => {
    inserted = [];
    updates = [];
    brandCount = 0;
    plan = capped(5);
    authUser = { id: 'user-1' };
    profileZone = null;
  });

  it('gives a new brand its creator’s pick in Settings › Account first', async () => {
    profileZone = 'Europe/Istanbul';
    await createBrand({ ...input, browserTimeZone: 'America/New_York' });
    expect(brandRow().tracking_time_zone).toBe('Europe/Istanbul');
  });

  it('else the creator’s browser zone, else UTC', async () => {
    await createBrand({ ...input, browserTimeZone: 'America/New_York' });
    expect(brandRow().tracking_time_zone).toBe('America/New_York');

    inserted = [];
    await createBrand({ ...input, browserTimeZone: 'Not/AZone' });
    expect(brandRow().tracking_time_zone).toBe('UTC');
  });

  it('uses the browser zone when the creator can’t be read', async () => {
    authUser = null;
    await createBrand({ ...input, browserTimeZone: 'Asia/Tokyo' });
    expect(brandRow().tracking_time_zone).toBe('Asia/Tokyo');
  });

  it('saves a zone picked in the settings, or Not set as null', async () => {
    await updateBrand('b1', { trackingTimeZone: 'America/Los_Angeles' });
    await updateBrand('b1', { trackingTimeZone: null });
    expect(updates).toEqual([
      { tracking_time_zone: 'America/Los_Angeles' },
      { tracking_time_zone: null },
    ]);
  });

  it('refuses a zone it doesn’t know, before writing', async () => {
    await expect(updateBrand('b1', { trackingTimeZone: 'Europe/Nowhere' })).rejects.toThrow(
      'Unknown time zone',
    );
    expect(updates).toEqual([]);
  });

  it('leaves the zone alone on a save without it', async () => {
    await updateBrand('b1', { surveyEnabled: true });
    expect(updates).toEqual([{ survey_enabled: true }]);
  });
});

describe('updateBrand site type (Content Editor CE-023)', () => {
  beforeEach(() => {
    updates = [];
  });

  it('saves the site type picked in the settings', async () => {
    const brand = await updateBrand('b1', { siteType: 'ecommerce' });
    expect(updates).toEqual([{ site_type: 'ecommerce' }]);
    expect(brand.siteType).toBe('ecommerce');
  });

  it('saves Mobile app (00456)', async () => {
    await updateBrand('b1', { siteType: 'app' });
    expect(updates).toEqual([{ site_type: 'app' }]);
  });

  it('refuses a site type it doesn’t know, before writing', async () => {
    await expect(
      updateBrand('b1', { siteType: 'agency' as Parameters<typeof updateBrand>[1]['siteType'] }),
    ).rejects.toThrow('Unknown site type');
    expect(updates).toEqual([]);
  });
});

describe('updateBrand conversions (CE-017)', () => {
  beforeEach(() => {
    updates = [];
  });

  it('saves conversions on or off and the consent mode', async () => {
    await updateBrand('b1', { conversionsEnabled: true });
    await updateBrand('b1', { conversionsConsent: 'always' });
    expect(updates).toEqual([{ conversions_enabled: true }, { conversions_consent: 'always' }]);
  });

  it('saves the thank-you survey on or off (00613)', async () => {
    await updateBrand('b1', { surveyEnabled: true });
    await updateBrand('b1', { surveyEnabled: false });
    expect(updates).toEqual([{ survey_enabled: true }, { survey_enabled: false }]);
  });

  it('refuses a consent mode it doesn’t know, before writing', async () => {
    await expect(
      updateBrand('b1', {
        conversionsConsent: 'sometimes' as Parameters<typeof updateBrand>[1]['conversionsConsent'],
      }),
    ).rejects.toThrow('Unknown consent mode');
    expect(updates).toEqual([]);
  });
});

describe('updateBrand shopping cards (00577)', () => {
  beforeEach(() => rematch.mockClear());

  it('has the brand’s stored shopping cards matched again after a save of its names', async () => {
    await updateBrand('b1', { name: 'Lacoste' });
    expect(rematch).toHaveBeenCalledWith('b1');
    rematch.mockClear();
    await updateBrand('b1', { aliases: ['Lacoste Kids'] });
    expect(rematch).toHaveBeenCalledWith('b1');
  });

  it('leaves them for a save without names', async () => {
    await updateBrand('b1', { siteType: 'ecommerce' });
    expect(rematch).not.toHaveBeenCalled();
  });
});

describe('createBrand pitch project (00677)', () => {
  const pitchInput = {
    ...input,
    name: 'Northwind Bikes',
    domains: [{ domain: 'northwind.bike', isPrimary: true }],
    pitch: true,
  };

  beforeEach(() => {
    inserted = [];
    countCalls = [];
    pitch.started = [];
    pitch.refusal = { reason: null, domain: 'northwind.bike' };
  });

  it('starts outside the plan’s brands: no brand count, even with the plan full', async () => {
    brandCount = 5;
    plan = capped(5);

    const result = await createBrand(pitchInput);

    expect(countCalls).toEqual([]);
    expect('brand' in result).toBe(true);
    const brandRow = inserted.find((i) => (i as { table: string }).table === 'brands') as {
      row: Record<string, unknown>;
    };
    // The client never writes the pitch column: the server marks it.
    expect(brandRow.row).not.toHaveProperty('pitch_expires_at');
    expect(pitch.started).toEqual([
      {
        brandId: brandRow.row.id,
        organizationId: 'org-1',
        name: 'Northwind Bikes',
        domain: 'northwind.bike',
      },
    ]);
  });

  it('returns the refusal as a value and inserts nothing', async () => {
    plan = capped(5);
    pitch.refusal = { reason: 'running_full', domain: 'northwind.bike' };

    const result = await createBrand(pitchInput);

    expect(result).toEqual({
      code: 'pitch_refused',
      reason: 'running_full',
      error: 'All of your pitch projects are running.',
    });
    expect(inserted).toEqual([]);
    expect(pitch.started).toEqual([]);
  });

  it('leaves an ordinary brand unmarked', async () => {
    brandCount = 0;
    plan = capped(5);

    await createBrand(input);

    expect(pitch.started).toEqual([]);
  });
});
