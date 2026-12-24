import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Send to CMS to Ghost (#2157; 00698): a page goes to the brand's site as a
 * draft post, updates the post its last send made there while it's still a
 * draft, and never writes over a live post.
 */

let previous;
const queries = [];
const updates = [];
vi.mock('../../config/supabase.js', () => ({
  default: {
    from: (table) => {
      const q = { table, filters: [] };
      const chain = {
        select: () => chain,
        eq: (col, value) => (q.filters.push(['eq', col, value]), chain),
        neq: (col, value) => (q.filters.push(['neq', col, value]), chain),
        not: (col, op, value) => (q.filters.push(['not', col, op, value]), chain),
        order: () => chain,
        limit: () => chain,
        update: (row) => (updates.push({ table, row, filters: q.filters }), chain),
        maybeSingle: async () => {
          queries.push(q);
          return { data: previous ? { id: 'old', external_id: previous } : null, error: null };
        },
        then: (resolve) => resolve({ data: null, error: null }),
      };
      return chain;
    },
  },
}));
const logged = [];
vi.mock('../logger.js', () => ({
  logger: { warn: (...args) => logged.push(JSON.stringify(args)) },
}));
let credentials;
vi.mock('./credentials.js', () => ({ readCmsCredentials: async () => credentials }));
const markDeliveryPublished = vi.fn();
vi.mock('../content-published.js', () => ({
  markDeliveryPublished: (...args) => markDeliveryPublished(...args),
}));
const ghost = { createPost: vi.fn(), readPost: vi.fn(), updatePost: vi.fn() };
vi.mock('./ghost.js', async (importOriginal) => ({
  ...(await importOriginal()),
  createPost: (...args) => ghost.createPost(...args),
  readPost: (...args) => ghost.readPost(...args),
  updatePost: (...args) => ghost.updatePost(...args),
}));

const { sendToGhost, ghostPost, toGhostHtml } = await import('./ghost-delivery.js');
const { GhostError } = await import('./ghost.js');

const SITE = 'https://acme.ghost.io';
const ID = '6489a1b2c3d4e5f6a7b8c9d0';
const SECRET = 'ab'.repeat(32);
const KEY = { id: ID, secret: SECRET };
const OLD = '676a1b2c3d4e5f6a7b8c9d01';
const NEW = '676a1b2c3d4e5f6a7b8c9d02';
const connection = {
  id: 'cn1',
  brand_id: 'b1',
  site_url: SITE,
  updated_at: '2026-12-24T09:00:00Z',
};
const JSON_LD = '<script type="application/ld+json">{"@type":"Article"}</script>';
const HTML = `<h2>Why</h2><p>Smooth.</p>${JSON_LD}`;
const PAGE = {
  draftId: 'dr1',
  title: 'Cold brew at home',
  slug: 'cold-brew-at-home',
  metaTitle: 'Cold brew, the easy way',
  metaDescription: 'How to make it.',
  featuredImage: { src: 'https://cdn.acme.example/brew.jpg', alt: 'A glass' },
};
const send = (over = {}) =>
  sendToGhost({
    delivery: { id: 'd2345678-0000-0000-0000-000000000000' },
    page: { ...PAGE, ...over },
    html: HTML,
    connection,
  });
const POST = {
  title: 'Cold brew at home',
  html: '<h2>Why</h2><p>Smooth.</p>',
  slug: 'cold-brew-at-home',
  custom_excerpt: 'How to make it.',
  meta_description: 'How to make it.',
  meta_title: 'Cold brew, the easy way',
  feature_image: 'https://cdn.acme.example/brew.jpg',
  feature_image_alt: 'A glass',
  codeinjection_head: JSON_LD,
};

beforeEach(() => {
  previous = null;
  credentials = { adminKey: `${ID}:${SECRET}` };
  queries.length = 0;
  updates.length = 0;
  logged.length = 0;
  markDeliveryPublished.mockReset().mockResolvedValue(undefined);
  ghost.createPost.mockReset().mockResolvedValue({ id: NEW, status: 'draft' });
  ghost.readPost
    .mockReset()
    .mockResolvedValue({ id: OLD, status: 'draft', url: null, updatedAt: '2026-12-24T10:00:00Z' });
  ghost.updatePost.mockReset().mockResolvedValue({ id: OLD, status: 'draft' });
});

describe('ghostPost', () => {
  it('moves the JSON-LD to the head and keeps Ghost’s limits', () => {
    expect(toGhostHtml('<p>x</p>')).toEqual({ html: '<p>x</p>', head: '', jsonLd: 0 });
    const long = ghostPost(
      { title: 'T'.repeat(300), slug: '', metaTitle: '', metaDescription: 'd'.repeat(500) },
      '<p>x</p>',
    );
    expect(long.title).toHaveLength(255);
    expect(long.custom_excerpt).toHaveLength(300);
    expect(long.meta_description).toHaveLength(500);
    expect(long).not.toHaveProperty('slug');
    expect(long).not.toHaveProperty('meta_title');
    expect(long).not.toHaveProperty('codeinjection_head');
    expect(long).not.toHaveProperty('feature_image');
  });
});

describe('sendToGhost', () => {
  it('makes a draft post of a page never sent to the site', async () => {
    expect(await send()).toEqual({
      taken: true,
      externalId: NEW,
      collectionId: SITE,
      updated: false,
      live: false,
    });
    expect(ghost.createPost).toHaveBeenCalledWith(SITE, KEY, POST, { request: undefined });
    expect(ghost.readPost).not.toHaveBeenCalled();
    expect(queries[0].filters).toEqual(
      expect.arrayContaining([
        ['eq', 'draft_id', 'dr1'],
        ['eq', 'target', 'ghost'],
        ['eq', 'target_collection', SITE],
      ]),
    );
  });

  it('updates the draft its last send made, against the post’s own updated_at', async () => {
    previous = OLD;
    expect(await send()).toMatchObject({ taken: true, externalId: OLD, updated: true });
    expect(ghost.updatePost).toHaveBeenCalledWith(SITE, KEY, OLD, '2026-12-24T10:00:00Z', POST, {
      request: undefined,
    });
    expect(ghost.createPost).not.toHaveBeenCalled();
  });

  it('makes a new draft beside a live post, and keeps that send published', async () => {
    previous = OLD;
    ghost.readPost.mockResolvedValue({
      id: OLD,
      status: 'published',
      url: 'https://journal.acme.example/cold-brew/',
      updatedAt: 'x',
    });
    expect(await send()).toMatchObject({ externalId: NEW, updated: false, live: true });
    expect(ghost.updatePost).not.toHaveBeenCalled();
    expect(markDeliveryPublished).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'old' }),
      'https://journal.acme.example/cold-brew/',
    );
  });

  it('makes a new draft when the last post is gone', async () => {
    previous = OLD;
    ghost.readPost.mockResolvedValue(null);
    expect(await send()).toMatchObject({ externalId: NEW, updated: false, live: false });
  });

  it('marks the connection when the key is refused, or can’t be read', async () => {
    ghost.createPost.mockRejectedValue(
      new GhostError('auth_failed', 'Ghost refused the Admin API key.', 401),
    );
    expect(await send()).toEqual({
      taken: false,
      failure: 'Ghost refused the Admin API key.',
      refused: true,
    });
    expect(updates[0]).toMatchObject({
      table: 'brand_cms_connections',
      row: { status: 'auth_failed' },
    });
    credentials = { adminKey: 'broken' };
    expect(await send()).toMatchObject({ taken: false, refused: true });
  });

  it('says a conflict in our words, and anything else without its details', async () => {
    previous = OLD;
    ghost.updatePost.mockRejectedValue(new GhostError('conflict', 'Changed in Ghost.', 409));
    expect(await send()).toEqual({ taken: false, failure: 'Changed in Ghost.' });
    ghost.updatePost.mockRejectedValue(new Error(`secret ${SECRET}`));
    expect(await send()).toEqual({ taken: false, failure: 'Ghost could not be reached' });
    expect(logged.join()).not.toContain(SECRET);
  });
});
