import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Send to CMS → HubSpot site pages and landing pages (#2380): the templates
 * the account's pages use, a page as a draft site or landing page, a send
 * that updates it, and the pages read back when they go live. Against a fake
 * HubSpot answering in the shape HubSpot's Pages API reference documents
 * (lib/hubspot/__fixtures__), to be replaced with recorded answers at the
 * live test.
 */

const fixture = (name) =>
  JSON.parse(
    readFileSync(new URL(`../hubspot/__fixtures__/${name}.json`, import.meta.url), 'utf8'),
  );

const db = vi.hoisted(() => ({ last: null, updates: [], published: [], connection: null }));
vi.mock('../../config/supabase.js', () => ({
  default: {
    from: (table) => {
      const q = { table, update: null, filters: [] };
      const chain = {
        select: () => chain,
        eq: (c, v) => (q.filters.push([c, v]), chain),
        neq: () => chain,
        not: () => chain,
        gte: () => chain,
        in: () => chain,
        order: () => chain,
        limit: () => chain,
        update: (row) => ((q.update = row), chain),
        maybeSingle: async () =>
          table === 'brands'
            ? { data: { organizations: db.org }, error: null }
            : { data: db.last, error: null },
        then: (resolve) => {
          if (q.update) {
            db.updates.push({ table, row: q.update, filters: q.filters });
            return resolve({ error: null });
          }
          return resolve({ data: db.sends ?? [], error: null });
        },
      };
      return chain;
    },
  },
}));
vi.mock('../logger.js', () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock('../composio.js', () => ({ proxyRequest: vi.fn(), isHubspotConfigured: () => true }));
const conn = vi.hoisted(() => ({ markSignInRefused: vi.fn(), hubspotConnection: vi.fn() }));
vi.mock('../hubspot/connection.js', () => ({ HUBSPOT: 'hubspot', ...conn }));
vi.mock('../content-published.js', () => ({
  markDeliveryPublished: async (send, url) => db.published.push({ id: send.id, url }),
}));
// The brands with HubSpot connected, and which of them are tracked (sweepHubspotPublished).
const sweep = vi.hoisted(() => ({ connected: [], tracked: new Set(), asked: [] }));
vi.mock('../brand-integrations.js', async (importOriginal) => ({
  ...(await importOriginal()),
  connectedBrands: async () => sweep.connected,
}));
vi.mock('../active-subscriptions.js', async (importOriginal) => ({
  ...(await importOriginal()),
  trackedBrandFilter: async (ids) => {
    sweep.asked.push(ids);
    return (id) => sweep.tracked.has(id);
  },
}));

const { HubspotError } = await import('../hubspot/client.js');
const { createDraftPage, isTemplatePath, listPageTemplates, pageOf, pageRemoved } =
  await import('./hubspot-pages.js');
const { sendToHubspot } = await import('./hubspot-delivery.js');
const { checkHubspotPublished } = await import('./hubspot-status.js');

/** A fake HubSpot: routes by `METHOD path`; an answer may be an error or a function of the body. */
function fakeHubspot(routes) {
  const calls = [];
  const request = vi.fn(async ({ method = 'GET', path, body }) => {
    calls.push({ method, path, body });
    const route = routes[`${method} ${path}`];
    if (route === undefined) throw new Error(`unexpected ${method} ${path}`);
    const answer = typeof route === 'function' ? route(body) : route;
    if (answer instanceof Error) throw answer;
    return { status: 200, headers: {}, data: answer };
  });
  return { request, calls };
}

const page = {
  draftId: 'd1',
  title: 'How AI assistants pick a CRM in 2026',
  slug: 'ai-assistants-pick-crm',
  metaTitle: 'How AI assistants pick a CRM',
  metaDescription: 'What ChatGPT and Perplexity look at.',
  featuredImage: { src: 'https://cdn.acme.test/crm.png', alt: 'A CRM' },
};
const HTML =
  '<h2>Why</h2><p>Answers <img src="https://cdn.acme.test/a.png" alt="a"></p><script type="application/ld+json">{"@type":"Article"}</script>';
const JSON_LD = [{ '@context': 'https://schema.org', '@type': 'Article', headline: '</script>' }];
const TEMPLATE = 'acme-theme/templates/page.html';
const CONNECTION = {
  accountId: 'acc-1',
  composioAccountId: 'ca_1',
  blogId: null,
  pagesAs: { kind: 'site_page', templatePath: TEMPLATE },
};

beforeEach(() => {
  db.last = null;
  db.updates = [];
  db.published = [];
  db.sends = [];
  db.org = { plan: 'growth', plan_overrides: null };
  conn.markSignInRefused.mockReset();
  conn.hubspotConnection.mockReset();
  vi.stubEnv('IS_CLOUD', 'true');
});

/** The rich text module the page's HTML lands in. */
const moduleOf = (fields) => fields.layoutSections.dnd_area.rows[0][0].rows[0][0];

describe('the site page a page makes', () => {
  it('is on the template, with the page’s title, slug, meta and image; its HTML in the drag-and-drop area', () => {
    const fields = pageOf({ page, html: HTML, jsonLd: JSON_LD, templatePath: TEMPLATE });
    expect(fields).toMatchObject({
      name: page.title,
      templatePath: TEMPLATE,
      slug: 'ai-assistants-pick-crm',
      htmlTitle: 'How AI assistants pick a CRM',
      metaDescription: 'What ChatGPT and Perplexity look at.',
      useFeaturedImage: true,
      featuredImage: 'https://cdn.acme.test/crm.png',
      featuredImageAltText: 'A CRM',
    });
    // Never asks to publish: the state is set on create only, as a draft.
    expect(fields).not.toHaveProperty('state');
    expect(fields).not.toHaveProperty('contentGroupId');
    const module = moduleOf(fields);
    expect(module.type).toBe('custom_widget');
    expect(module.params.path).toBe('@hubspot/rich_text');
    expect(module.params.html).toContain('<img src="https://cdn.acme.test/a.png"');
    expect(module.params.html).not.toContain('<script');
    expect(fields.headHtml).toContain('"\\u003c/script>"');
  });

  it('is made as a draft, of the kind asked', async () => {
    const { request, calls } = fakeHubspot({
      'POST /cms/v3/pages/landing-pages': fixture('site-page-draft'),
    });
    await createDraftPage(request, 'landing_page', { name: 'x', templatePath: TEMPLATE });
    expect(calls[0].body).toEqual({ name: 'x', templatePath: TEMPLATE, state: 'DRAFT' });
  });
});

describe('listPageTemplates', () => {
  it('lists the templates the account’s pages use, the most used first', async () => {
    const { request, calls } = fakeHubspot({
      'GET /cms/v3/pages/site-pages': fixture('site-pages-list'),
    });
    expect(await listPageTemplates(request, 'site_page')).toEqual([
      { path: 'acme-theme/templates/page.html', label: 'page', pages: 2 },
      { path: 'acme-theme/templates/pricing.html', label: 'pricing', pages: 1 },
    ]);
    expect(calls[0].path).toBe('/cms/v3/pages/site-pages');
  });

  it('takes only template paths as HubSpot gives them', () => {
    expect(isTemplatePath('@hubspot/growth/templates/landing.html')).toBe(true);
    expect(isTemplatePath('/abs.html')).toBe(false);
    expect(isTemplatePath('a/../b.html')).toBe(false);
    expect(isTemplatePath('a.html"><script>')).toBe(false);
    expect(isTemplatePath(42)).toBe(false);
  });
});

describe('pageRemoved', () => {
  it('is a page gone or archived, not one with HubSpot’s epoch archivedAt', () => {
    expect(pageRemoved(fixture('site-page-draft'))).toBe(false);
    expect(pageRemoved(null)).toBe(true);
    expect(pageRemoved({ archived: true })).toBe(true);
    expect(pageRemoved({ archivedInDashboard: true })).toBe(true);
  });
});

describe('sendToHubspot as a site page', () => {
  const send = (request, connection = CONNECTION) =>
    sendToHubspot({
      delivery: { id: 'del-2' },
      page,
      html: HTML,
      jsonLd: JSON_LD,
      connection,
      request,
    });

  it('makes a draft site page, kept under its kind', async () => {
    const { request, calls } = fakeHubspot({
      'POST /cms/v3/pages/site-pages': fixture('site-page-draft'),
    });
    expect(await send(request)).toEqual({
      taken: true,
      externalId: '184993428780',
      collectionId: 'site_page',
      updated: false,
      live: false,
      changed: {},
    });
    expect(calls[0].body).toMatchObject({ templatePath: TEMPLATE, state: 'DRAFT' });
  });

  it('makes a landing page when that is the kind picked', async () => {
    const { request } = fakeHubspot({
      'POST /cms/v3/pages/landing-pages': fixture('site-page-draft'),
    });
    const landing = { ...CONNECTION, pagesAs: { kind: 'landing_page', templatePath: TEMPLATE } };
    expect(await send(request, landing)).toMatchObject({
      taken: true,
      collectionId: 'landing_page',
    });
  });

  it('updates the draft of the page its last send made, a new one when it’s gone', async () => {
    db.last = { id: 'del-1', external_id: '184993428780' };
    const { request, calls } = fakeHubspot({
      'PATCH /cms/v3/pages/site-pages/184993428780/draft': fixture('site-page-draft'),
    });
    expect(await send(request)).toMatchObject({ taken: true, updated: true });
    expect(calls.map((c) => c.method)).toEqual(['PATCH']);
    expect(calls[0].body).not.toHaveProperty('state');

    const gone = fakeHubspot({
      'PATCH /cms/v3/pages/site-pages/184993428780/draft': new HubspotError('not_found', '404'),
      'POST /cms/v3/pages/site-pages': { ...fixture('site-page-draft'), id: '5' },
    });
    expect(await send(gone.request)).toMatchObject({
      taken: true,
      updated: false,
      externalId: '5',
    });
  });

  it('says why HubSpot refused a page, in page words', async () => {
    const scopes = fakeHubspot({
      'POST /cms/v3/pages/site-pages': new HubspotError('scopes', '403', { status: 403 }),
    });
    expect(await send(scopes.request)).toEqual({
      taken: false,
      failure:
        "HubSpot didn't give Ansvisor access to pages (the content scope). Connect HubSpot again in Settings › Integrations.",
      refused: true,
    });
    const invalid = fakeHubspot({
      'POST /cms/v3/pages/site-pages': new HubspotError('invalid', '400'),
    });
    expect((await send(invalid.request)).failure).toMatch(/drag-and-drop area/);
  });
});

describe('checkHubspotPublished for pages', () => {
  const connected = {
    accountId: 'acc-1',
    composioAccountId: 'ca_1',
    connected: true,
    settings: { blog: null, pagesAs: { kind: 'site_page', templatePath: TEMPLATE } },
  };

  it('reads each send with its own kind’s API: published, removed or still a draft', async () => {
    conn.hubspotConnection.mockResolvedValue(connected);
    db.sends = [
      { id: 's1', draft_id: 'd1', external_id: '184993428780', target_collection: 'site_page' },
      { id: 's2', draft_id: 'd2', external_id: '7', target_collection: 'landing_page' },
      { id: 's3', draft_id: 'd3', external_id: '8', target_collection: 'site_page' },
      // The same page sent as a site page before: an older send of the same item, not read.
      { id: 's0', draft_id: 'd1', external_id: '184993428780', target_collection: 'site_page' },
    ];
    const { request, calls } = fakeHubspot({
      'GET /cms/v3/pages/site-pages/184993428780': fixture('site-page-published'),
      'GET /cms/v3/pages/landing-pages/7': { ...fixture('site-page-draft'), archived: true },
      'GET /cms/v3/pages/site-pages/8': fixture('site-page-draft'),
    });
    expect(await checkHubspotPublished('b1', { request })).toEqual({
      checked: 3,
      published: [{ draftId: 'd1', url: 'https://www.acme.test/ai-assistants-pick-crm' }],
    });
    expect(calls).toHaveLength(3);
    expect(db.updates).toEqual([
      expect.objectContaining({ row: { status: 'failed', error: 'Removed in HubSpot' } }),
    ]);
  });
});
