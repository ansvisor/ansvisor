import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The sources family: cited domains as ae_citation_sources counts them,
 * sorted by who wins them (classify.js), never a tracked competitor's own
 * site, its subdomains (a blog) included.
 */

const db = vi.hoisted(() => ({
  rpc: vi.fn(),
  competitors: [],
  merged: [],
  rules: null,
  own: [],
  calls: [],
  roles: {},
  rolesAsked: null,
  pages: () => ({}),
}));

vi.mock('../../../config/supabase.js', () => ({
  default: {
    rpc: (name, params) =>
      name === 'ae_source_pages'
        ? Promise.resolve({ data: db.pages(params), error: null })
        : db.rpc(name, params),
    from: (table) => {
      const chain = {
        select: (columns) => (db.calls.push({ table, columns }), chain),
        eq: () => chain,
        order: () => chain,
        maybeSingle: async () => ({ data: { content_rules: db.rules }, error: null }),
        range: async () => ({
          data: table === 'brand_domains' ? db.own : db.competitors,
          error: null,
        }),
        // Merged competitors (00543), read in one go.
        ...(table === 'merged_competitors'
          ? { then: (resolve) => resolve({ data: db.merged, error: null }) }
          : {}),
      };
      return chain;
    },
  },
}));
// A site's role (00579): publication unless a test says otherwise.
vi.mock('../source-roles.js', () => ({
  EARNABLE_ROLES: new Set(['publication', 'community', 'social', 'review', 'reference']),
  readSiteRoles: async (input) => {
    db.rolesAsked = input;
    return new Map(input.sites.map((site) => [site, db.roles[site] ?? 'publication']));
  },
}));
vi.mock('../../logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const { LIBRARY_FAMILIES } = await import('./detect.js');

const NOW = new Date('2026-11-07T05:00:00Z');
const family = LIBRARY_FAMILIES.find((f) => f.name === 'sources');
const run = () =>
  family.run({
    brandId: 'b1',
    now: NOW,
    organizationId: async () => 'org1',
    promptTexts: async () => new Map([['p1', 'best hiking boots']]),
  });
const cited = (domain) => ({
  domain,
  owned: false,
  results: 50,
  prompts: 5,
  with_brand: 0,
  competitor_only: 40,
});

beforeEach(() => {
  db.calls = [];
  db.rules = null;
  db.own = [];
  db.competitors = [{ domain: 'https://www.Rival-Travel.example/' }, { domain: null }];
  db.merged = [];
  db.roles = {};
  db.rolesAsked = null;
  db.pages = () => ({});
  db.rpc.mockReset().mockResolvedValue({
    data: [
      cited('rival-travel.example'),
      cited('blog.rival-travel.example'),
      cited('guidebook.example'),
    ],
    error: null,
  });
});

describe('the sources family', () => {
  it('reads the brand’s competitors with the cited domains', async () => {
    await run();
    expect(db.calls).toContainEqual({ table: 'competitors', columns: 'domain' });
  });

  it('suggests no tracked competitor’s own site, nor its blog, as a source', async () => {
    const found = await run();
    expect(found.map((x) => x.payload.domain)).toEqual(['guidebook.example']);
    expect(JSON.stringify(found)).not.toContain('rival-travel');
  });

  it('drops a blocked domain, its subdomains too', async () => {
    db.rules = { blockedDomains: ['guidebook.example'] };
    db.rpc.mockResolvedValue({
      data: [cited('guidebook.example'), cited('blog.guidebook.example'), cited('other.example')],
      error: null,
    });
    const found = await run();
    expect(found.map((f) => f.payload.domain)).toEqual(['other.example']);
  });

  it('with only-allowed on, keeps the allowed domains and the brand’s own', async () => {
    db.rules = { allowedDomains: ['guidebook.example'], onlyAllowedDomains: true };
    db.own = [{ domain: 'acme.example' }];
    db.rpc.mockResolvedValue({
      data: [cited('guidebook.example'), cited('acme.example'), cited('other.example')],
      error: null,
    });
    const found = await run();
    expect(found.map((f) => f.payload.domain).sort()).toEqual([
      'acme.example',
      'guidebook.example',
    ]);
  });

  it('suggests no merged competitor’s site either (00543): it is the kept one’s', async () => {
    db.merged = [{ merged_into_id: 'c1', name: 'Guide Book', domain: 'guidebook.example' }];
    db.rpc.mockResolvedValue({
      data: [cited('guidebook.example'), cited('www.guidebook.example'), cited('other.example')],
      error: null,
    });
    const found = await run();
    expect(db.calls).toContainEqual({
      table: 'merged_competitors',
      columns: 'id, merged_into_id, name, domain, merged_at',
    });
    expect(found.map((f) => f.payload.domain)).toEqual(['other.example']);
  });

  it('asks the roles of the sites it would raise, on the brand’s organization', async () => {
    await run();
    expect(db.rolesAsked).toEqual({ orgId: 'org1', sites: ['guidebook.example'] });
  });

  it('withdraws a store’s site: being named there is a commercial deal', async () => {
    db.roles = { 'shop.example': 'commerce' };
    db.rpc.mockResolvedValue({
      data: [cited('shop.example'), cited('forum.example')],
      error: null,
    });
    const found = await run();
    const shop = found.find((f) => f.payload.domain === 'shop.example');
    expect(shop.withdraw).toBe(true);
    expect(shop.payload.role).toBe('commerce');
    const forum = found.find((f) => f.payload.domain === 'forum.example');
    expect(forum.withdraw).toBeUndefined();
    expect(forum.overflow).toBeUndefined();
  });

  it('raises nothing new for a site not known yet, and keeps what it had open', async () => {
    db.roles = { 'mystery.example': 'unknown' };
    db.rpc.mockResolvedValue({ data: [cited('mystery.example')], error: null });
    const [mystery] = await run();
    expect(mystery.overflow).toBe(true);
    expect(mystery.withdraw).toBeUndefined();
  });

  it('names the pages cited and the prompts behind them (00580)', async () => {
    let asked = null;
    db.pages = (params) => {
      asked = params.p_domains;
      return {
        'guidebook.example': {
          pages: [{ url: 'https://guidebook.example/boots', answers: 7 }],
          prompts: [
            { id: 'p1', answers: 5 },
            { id: 'gone', answers: 2 },
          ],
        },
      };
    };
    const [guide] = await run();
    expect(asked).toEqual(['guidebook.example']);
    expect(guide.payload.exampleUrls).toEqual([
      { url: 'https://guidebook.example/boots', answers: 7 },
    ]);
    // A prompt deleted since isn't named.
    expect(guide.payload.examplePrompts).toEqual([
      { id: 'p1', text: 'best hiking boots', answers: 5 },
    ]);
  });

  it('reads no pages for a store it withdraws', async () => {
    db.roles = { 'guidebook.example': 'commerce' };
    let asked = false;
    db.pages = () => ((asked = true), {});
    await run();
    expect(asked).toBe(false);
  });
});
