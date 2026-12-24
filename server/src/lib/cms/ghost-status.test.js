import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Pages sent to Ghost, published there since (Send to CMS #2157; 00698):
 * read from the posts the sends made, marked published at the post's url.
 */

const db = { connection: null, sends: [], brands: [], updates: [] };
vi.mock('../../config/supabase.js', () => ({
  default: {
    from: (table) => {
      const q = { table, filters: [] };
      const result = () => {
        if (q.update) {
          db.updates.push({ table, update: q.update, filters: q.filters });
          return { data: null, error: null };
        }
        if (table === 'brand_cms_connections') {
          return { data: q.single ? db.connection : db.brands, error: null };
        }
        return { data: db.sends, error: null };
      };
      const chain = {
        select: () => chain,
        eq: (col, value) => (q.filters.push(['eq', col, value]), chain),
        in: (col, values) => (q.filters.push(['in', col, values]), chain),
        not: () => chain,
        gte: () => chain,
        order: () => chain,
        limit: () => chain,
        update: (row) => ((q.update = row), chain),
        maybeSingle: async () => ((q.single = true), result()),
        then: (resolve) => resolve(result()),
      };
      return chain;
    },
  },
}));
const configured = vi.hoisted(() => ({ on: true }));
vi.mock('../catalog/credentials.js', () => ({ credentialsConfigured: () => configured.on }));
let credentials;
vi.mock('./credentials.js', () => ({ readCmsCredentials: async () => credentials }));
const markDeliveryPublished = vi.fn();
vi.mock('../content-published.js', () => ({
  markDeliveryPublished: (...args) => markDeliveryPublished(...args),
}));
const readPost = vi.fn();
const answersAsGhost = vi.fn();
vi.mock('./ghost.js', async (importOriginal) => ({
  ...(await importOriginal()),
  readPost: (...args) => readPost(...args),
  answersAsGhost: (...args) => answersAsGhost(...args),
}));
vi.mock('../logger.js', () => ({ logger: { warn: () => {}, error: () => {} } }));

const { checkGhostPublished, sweepGhostPublished } = await import('./ghost-status.js');
const { GhostError } = await import('./ghost.js');

const SITE = 'https://acme.ghost.io';
const KEY = `${'6489a1b2c3d4e5f6a7b8c9d0'}:${'ab'.repeat(32)}`;
const send = (id, draftId) => ({
  id,
  draft_id: draftId,
  status: 'sent',
  published_url: null,
  external_id: `676a1b2c3d4e5f6a7b8c9d0${id}`,
  target_collection: SITE,
  sent_at: '2026-12-24T10:00:00Z',
});

beforeEach(() => {
  configured.on = true;
  credentials = { adminKey: KEY };
  db.connection = {
    id: 'cn1',
    brand_id: 'b1',
    status: 'connected',
    site_url: SITE,
    updated_at: '2026-12-24T09:00:00Z',
  };
  db.sends = [];
  db.brands = [];
  db.updates = [];
  markDeliveryPublished.mockReset().mockResolvedValue(undefined);
  readPost.mockReset();
  answersAsGhost.mockReset().mockResolvedValue(true);
});

describe('checkGhostPublished', () => {
  it('marks a post put live published at its url, and leaves a draft as it is', async () => {
    db.sends = [send('1', 'dr1'), send('2', 'dr2'), send('3', 'dr1')];
    readPost
      .mockResolvedValueOnce({ status: 'published', url: 'https://journal.acme.example/brew/' })
      .mockResolvedValueOnce({ status: 'draft', url: 'https://journal.acme.example/p/x/' });
    expect(await checkGhostPublished('b1')).toEqual({
      checked: 2,
      published: [{ draftId: 'dr1', url: 'https://journal.acme.example/brew/' }],
    });
    // A page's latest send only.
    expect(readPost).toHaveBeenCalledTimes(2);
    expect(markDeliveryPublished).toHaveBeenCalledWith(
      expect.objectContaining({ id: '1' }),
      'https://journal.acme.example/brew/',
    );
  });

  it('closes a send whose post is gone while the site answers as Ghost, and none when it doesn’t', async () => {
    db.sends = [send('1', 'dr1')];
    readPost.mockResolvedValue(null);
    await checkGhostPublished('b1');
    expect(db.updates).toEqual([
      expect.objectContaining({
        table: 'content_draft_deliveries',
        update: { status: 'failed', error: 'Removed in Ghost' },
      }),
    ]);
    db.updates = [];
    answersAsGhost.mockResolvedValue(false);
    expect(await checkGhostPublished('b1')).toEqual({ checked: 0, published: [] });
    expect(db.updates).toEqual([]);
  });

  it('marks the connection when the key is refused', async () => {
    db.sends = [send('1', 'dr1')];
    readPost.mockRejectedValue(new GhostError('auth_failed', 'refused', 401));
    await checkGhostPublished('b1');
    expect(db.updates[0]).toMatchObject({
      table: 'brand_cms_connections',
      update: { status: 'auth_failed' },
    });
  });

  it('reads nothing without a connection ready, or on a server that can’t keep a key', async () => {
    db.connection = { ...db.connection, status: 'auth_failed' };
    expect(await checkGhostPublished('b1')).toEqual({ checked: 0, published: [] });
    configured.on = false;
    expect(await checkGhostPublished('b1')).toEqual({ checked: 0, published: [] });
    expect(readPost).not.toHaveBeenCalled();
  });
});

describe('sweepGhostPublished', () => {
  it('reads each brand with Ghost connected', async () => {
    db.brands = [{ brand_id: 'b1' }, { brand_id: 'b2' }];
    db.sends = [send('1', 'dr1')];
    readPost.mockResolvedValue({ status: 'published', url: 'https://journal.acme.example/brew/' });
    expect(await sweepGhostPublished()).toEqual({ brands: 2, published: 2 });
  });
});
