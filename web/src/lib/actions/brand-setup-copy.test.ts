import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Another brand's setup, read and copied as the signed-in person (#4239). */

const OLD = '11111111-1111-1111-1111-111111111111';
const NEW = '22222222-2222-2222-2222-222222222222';
const USER = '33333333-3333-3333-3333-333333333333';
const ORG = '44444444-4444-4444-4444-444444444444';

type Call = { table: string; verb: string; row?: unknown; where: unknown[][] };
let calls: Call[];
let role: string;
let brands: Record<string, Record<string, unknown>>;
let rows: Record<string, unknown[]>;
let refused: Set<string>;

vi.mock('@/lib/subscription-guard', () => ({ assertWritable: vi.fn(async () => undefined) }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: USER } } }) },
    from: (table: string) => {
      const call: Call = { table, verb: 'select', where: [] };
      calls.push(call);
      const where = (column: string) => call.where.find(([c]) => c === column)?.[1];
      const answer = () => {
        if (refused.has(`${table}.${call.verb}`)) return { data: null, error: { message: 'no' } };
        if (call.verb !== 'select') return { data: [{ id: where('id') }], error: null };
        if (table === 'profiles') return { data: { role, organization_id: ORG }, error: null };
        if (table === 'brands') {
          const brand = brands[String(where('id'))];
          return { data: brand && where('organization_id') === ORG ? brand : null, error: null };
        }
        const found = rows[table] ?? [];
        return { data: found, count: found.length, error: null };
      };
      let one = false;
      const q = {
        select: () => q,
        update: (row: unknown) => ((call.verb = 'update'), (call.row = row), q),
        upsert: (row: unknown) => ((call.verb = 'upsert'), (call.row = row), q),
        eq: (...w: unknown[]) => (call.where.push(w), q),
        order: () => q,
        range: () => q,
        maybeSingle: () => ((one = true), q),
        then: (resolve: (v: unknown) => void) => {
          const { data, ...rest } = answer();
          resolve({ ...rest, data: one && Array.isArray(data) ? (data[0] ?? null) : data });
        },
      };
      return q;
    },
  })),
}));

const { applyBrandSetup, getBrandSetup } = await import('./brand-setup-copy');

const brand = (id: string, name: string, domain: string, rest = {}) => ({
  id,
  organization_id: ORG,
  name,
  aliases: [],
  region: 'US',
  language: 'en',
  brand_rules: [],
  prompt_rules: [],
  content_rules: {},
  trusted_sources: [],
  brand_domains: [{ domain, is_primary: true }],
  ...rest,
});
const writes = () => calls.filter((c) => c.verb !== 'select');
const all = { sourceId: OLD, brandId: NEW, rules: true, alerts: true, columns: true };

beforeEach(() => {
  calls = [];
  role = 'admin';
  refused = new Set();
  rows = {};
  brands = {
    [OLD]: brand(OLD, 'Acme', 'acme.com', {
      brand_rules: ['Write Acme in capitals'],
      content_rules: { bannedPhrases: ['cheap'], signatureTerms: ['AcmeBrew'] },
    }),
    [NEW]: brand(NEW, 'Northwind', 'northwind.example', { region: 'TR' }),
  };
});

describe('getBrandSetup', () => {
  it('reads what can be copied, in the workspace of the person, and never the demo brand', async () => {
    rows = {
      topics: [{ id: 't1', name: 'Beans' }],
      competitors: [{ name: 'Fabrikam', domain: 'fabrikam.example' }],
      prompts: [
        { text: 'best beans', topic_id: 't1', platforms: ['chatgpt'], models: [], regions: ['US'] },
        { text: 'old', topic_id: 'gone', platforms: ['gemini'], models: [], regions: ['DE'] },
      ],
    };
    const setup = await getBrandSetup(OLD);
    expect(setup).toMatchObject({
      name: 'Acme',
      domain: 'acme.com',
      topics: ['Beans'],
      platforms: ['chatgpt', 'gemini'],
      regions: ['US', 'DE'],
      promptTotal: 2,
      // The rule and the banned phrase; its own product name isn't one to copy.
      rules: 2,
      alerts: false,
    });
    expect(setup!.prompts.map((p) => p.topic)).toEqual(['Beans', null]);
    const read = calls.find((c) => c.table === 'brands')!;
    expect(read.where).toEqual([
      ['id', OLD],
      ['organization_id', ORG],
      ['is_demo', false],
    ]);
    expect(writes()).toEqual([]);
  });

  it('answers null for a brand the person cannot see, reading nothing of it', async () => {
    delete brands[OLD];
    expect(await getBrandSetup(OLD)).toBeNull();
    expect(calls.map((c) => c.table)).toEqual(['profiles', 'brands']);
    expect(await getBrandSetup('nope')).toBeNull();
  });
});

describe('applyBrandSetup', () => {
  it('writes the rules with the new name, the alerts and the columns, on the new brand only', async () => {
    rows = {
      brand_change_alert_settings: [{ enabled: true, min_answers: 5 }],
      brand_visibility_alerts: [{ threshold: 40 }],
      prompt_table_views: [
        { user_id: USER, columns: { order: ['topic', 'loc:visibility:US'], hidden: [] } },
        { user_id: null, columns: { order: ['topic'], hidden: ['runs'] } },
      ],
    };
    expect(await applyBrandSetup(all)).toEqual({ failed: [] });
    const [rules, change, visibility, columns] = [
      'brands',
      'brand_change_alert_settings',
      'brand_visibility_alerts',
      'prompt_table_views',
    ].map((table) => writes().find((c) => c.table === table)!);
    expect(rules.where).toEqual([['id', NEW]]);
    expect(rules.row).toMatchObject({
      brand_rules: ['Write Northwind in capitals'],
      content_rules: { bannedPhrases: ['cheap'], signatureTerms: [] },
    });
    expect(change.row).toMatchObject({ brand_id: NEW, organization_id: ORG, min_answers: 5 });
    expect(visibility.row).toMatchObject({ brand_id: NEW, threshold: 40 });
    expect(columns.row).toMatchObject([
      { brand_id: NEW, user_id: USER, columns: { order: ['topic', 'loc:visibility:TR'] } },
      { brand_id: NEW, user_id: null },
    ]);
    // The brand copied from is only read.
    expect(JSON.stringify(writes())).not.toContain(OLD);
  });

  it('writes nothing for a brand of another workspace, or for someone who cannot add brands', async () => {
    const refusedAll = { failed: ['rules', 'alerts', 'columns'] };
    const { [OLD]: old } = brands;
    delete brands[OLD];
    expect(await applyBrandSetup(all)).toEqual(refusedAll);
    brands[OLD] = old;
    delete brands[NEW];
    expect(await applyBrandSetup(all)).toEqual(refusedAll);
    role = 'analyst';
    expect(await applyBrandSetup(all)).toEqual(refusedAll);
    expect(await applyBrandSetup({ ...all, brandId: OLD })).toEqual(refusedAll);
    expect(writes()).toEqual([]);
  });

  it('names the part that failed, and still copies the others', async () => {
    rows = { prompt_table_views: [{ user_id: null, columns: { order: [], hidden: [] } }] };
    refused.add('prompt_table_views.upsert');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await applyBrandSetup({ ...all, alerts: false })).toEqual({ failed: ['columns'] });
    expect(writes().map((c) => c.table)).toEqual(['brands', 'prompt_table_views']);
  });
});
