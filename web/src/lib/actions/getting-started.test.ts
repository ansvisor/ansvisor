// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, type FakeSupabase } from '@/lib/chat/testing/fake-supabase';

/**
 * A Getting started explore page opened (AC-ALT2 §4): recorded through
 * getting_started_page_opened, answered as a value and never thrown
 * (#1777). The demo brand keeps no steps: nothing is recorded or logged.
 * Skipping Getting started writes the brand's row, made when it has none.
 * The Prompts guide keeps a step's skip or mark under its own key (UX-11).
 * An online store gets "Add your product feed", done once a catalog synced.
 */

const db = vi.hoisted(() => ({
  calls: [] as { fn: string; args: unknown }[],
  data: true as unknown,
  error: null as { message: string } | null,
  throws: false,
  tables: null as { from: (table: string) => unknown } | null,
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => {
    if (db.throws) throw new Error('down');
    return {
      rpc: async (fn: string, args: unknown) => {
        db.calls.push({ fn, args });
        return { data: db.data, error: db.error };
      },
      from: (table: string) => db.tables!.from(table),
    };
  },
}));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable: vi.fn() }));

const { getGettingStarted, markGettingStartedPageOpened, setPromptsGuideStep, skipGettingStarted } =
  await import('./getting-started');

let errorLog: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  db.calls = [];
  db.data = true;
  db.error = null;
  db.throws = false;
  errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => errorLog.mockRestore());

describe('markGettingStartedPageOpened', () => {
  it('records the page and says whether the step counts', async () => {
    expect(await markGettingStartedPageOpened('brand-1', 'mentions')).toEqual({
      ok: true,
      recorded: true,
    });
    expect(db.calls).toEqual([
      { fn: 'getting_started_page_opened', args: { p_brand_id: 'brand-1', p_step: 'mentions' } },
    ]);
    db.data = false;
    expect(await markGettingStartedPageOpened('brand-1', 'mentions')).toEqual({
      ok: true,
      recorded: false,
    });
  });

  it('answers the demo brand quietly: nothing recorded, nothing logged', async () => {
    db.error = { message: 'demo_brand' };
    expect(await markGettingStartedPageOpened('demo-brand', 'mentions')).toEqual({
      ok: true,
      recorded: false,
    });
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('answers any other failure as a value, never a thrown error', async () => {
    db.error = { message: 'permission denied' };
    expect(await markGettingStartedPageOpened('brand-1', 'mentions')).toEqual({
      ok: false,
      failure: 'failed',
    });
    db.throws = true;
    expect(await markGettingStartedPageOpened('brand-1', 'mentions')).toEqual({
      ok: false,
      failure: 'failed',
    });
    expect(errorLog).toHaveBeenCalledTimes(2);
  });

  it('asks nothing for a step that is not an explore page', async () => {
    expect(await markGettingStartedPageOpened('brand-1', 'connect_gsc')).toEqual({
      ok: false,
      failure: 'step',
    });
    expect(db.calls).toEqual([]);
  });
});

describe('skipGettingStarted', () => {
  const BRAND = 'brand-1';
  const AT = '2026-10-01T00:00:00.000Z';
  let fake: FakeSupabase;

  beforeEach(() => {
    fake = createFakeSupabase();
    fake.tables.getting_started = [];
    db.tables = fake;
  });

  it('skips it for a brand from before Getting started, which has no row yet', async () => {
    await skipGettingStarted(BRAND);
    expect(fake.log).toEqual([['getting_started', 'upsert']]);
    expect(fake.tables.getting_started).toEqual([
      expect.objectContaining({ brand_id: BRAND, dismissed_at: expect.any(String) }),
    ]);
  });

  it('skips it for a brand that runs it, keeping when it started and was confirmed', async () => {
    fake.tables.getting_started = [
      { brand_id: BRAND, started_at: AT, confirmed_at: AT, dismissed_at: null },
    ];
    await skipGettingStarted(BRAND);
    expect(fake.tables.getting_started).toEqual([
      { brand_id: BRAND, started_at: AT, confirmed_at: AT, dismissed_at: expect.any(String) },
    ]);
  });

  it('throws when the policies refuse it (not an admin or manager), writing nothing', async () => {
    fake.failures.getting_started = {
      code: '42501',
      message: 'new row violates row-level security policy for table "getting_started"',
    };
    await expect(skipGettingStarted(BRAND)).rejects.toThrow('row-level security');
    expect(fake.tables.getting_started).toEqual([]);
  });
});

describe('setPromptsGuideStep', () => {
  const BRAND = 'brand-1';
  let fake: FakeSupabase;

  beforeEach(() => {
    fake = createFakeSupabase();
    fake.tables.getting_started_steps = [];
    db.tables = fake;
  });

  it("keeps a skip under the guide's own key, apart from Getting started's steps", async () => {
    expect(await setPromptsGuideStep(BRAND, 'trafficCode', 'skipped')).toEqual({ ok: true });
    expect(await setPromptsGuideStep(BRAND, 'moreTracking', 'done')).toEqual({ ok: true });
    expect(fake.tables.getting_started_steps).toEqual([
      expect.objectContaining({
        brand_id: BRAND,
        step: 'prompts_guide_traffic_code',
        state: 'skipped',
      }),
      expect.objectContaining({
        brand_id: BRAND,
        step: 'prompts_guide_more_tracking',
        state: 'done',
      }),
    ]);
  });

  it('refuses a step outside the guide, a coming-soon one, or done for a step the data shows', async () => {
    expect(await setPromptsGuideStep(BRAND, 'kpis', 'skipped')).toEqual({ ok: false });
    expect(await setPromptsGuideStep(BRAND, 'ads', 'skipped')).toEqual({ ok: false });
    expect(await setPromptsGuideStep(BRAND, 'gsc', 'done')).toEqual({ ok: false });
    expect(fake.log).toEqual([]);
  });
});

describe('getGettingStarted', () => {
  const BRAND = 'brand-1';
  let fake: FakeSupabase;
  const feed = async () =>
    (await getGettingStarted(BRAND))?.steps.find((step) => step.key === 'feed');

  beforeEach(() => {
    fake = createFakeSupabase();
    fake.tables.brands = [{ id: BRAND, site_type: 'ecommerce', shopping_mode_enabled: false }];
    fake.tables.catalog_sources = [];
    db.tables = fake;
    db.data = { started_at: '2026-10-20T10:00:00Z', confirmed_at: '2026-10-20T10:00:00Z' };
  });

  it('lists the product feed for an online store, to do until a catalog source synced', async () => {
    expect((await getGettingStarted(BRAND))?.total).toBe(8);
    expect(await feed()).toMatchObject({
      state: 'new',
      href: '/dashboard/settings/integrations?integration=product-catalog',
    });
    // Added but not read yet, or read with an error: still to do.
    fake.tables.catalog_sources = [
      { brand_id: BRAND, last_status: null, last_synced_at: null },
      { brand_id: BRAND, last_status: 'error', last_synced_at: '2026-11-30T10:00:00Z' },
    ];
    expect((await feed())?.state).toBe('new');
    fake.tables.catalog_sources.push({
      brand_id: BRAND,
      last_status: 'ok',
      last_synced_at: '2026-12-01T10:00:00Z',
    });
    expect((await feed())?.state).toBe('done');
  });

  it('counts Shopping mode as selling online, whatever the site type', async () => {
    fake.tables.brands = [{ id: BRAND, site_type: 'saas', shopping_mode_enabled: true }];
    expect(await feed()).toBeDefined();
  });

  it('leaves it out for a site that sells nothing online, or when the brand cannot be read', async () => {
    fake.tables.brands = [{ id: BRAND, site_type: 'saas', shopping_mode_enabled: false }];
    expect((await getGettingStarted(BRAND))?.total).toBe(7);
    expect(await feed()).toBeUndefined();
    fake.tables.brands = [];
    expect(await feed()).toBeUndefined();
  });

  it('answers null for a brand the caller cannot see', async () => {
    db.data = null;
    expect(await getGettingStarted(BRAND)).toBeNull();
  });
});
