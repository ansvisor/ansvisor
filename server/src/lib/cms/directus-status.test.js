import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Pages sent to Directus, published there since (Send to CMS #2163;
 * 00736): read from the items the sends made, marked published at the
 * brand's live address.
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
        in: () => chain,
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
const readItem = vi.fn();
vi.mock('./directus.js', async (importOriginal) => ({
  ...(await importOriginal()),
  readItem: (...args) => readItem(...args),
}));
vi.mock('../logger.js', () => ({ logger: { warn: () => {}, error: () => {} } }));

const { checkDirectusPublished, sweepDirectusPublished } = await import('./directus-status.js');
const { DirectusError } = await import('./directus.js');

const FIELD_MAP = {
  key: 'id',
  fields: { title: { id: 'title', type: 'string' }, body: { id: 'body', type: 'html' } },
  status: { field: 'status', draft: 'draft', published: 'published' },
  liveUrl: 'https://acme.example/blog/{slug}',
};
const send = (id, draftId, slug = `page-${id}`) => ({
  id,
  draft_id: draftId,
  status: 'sent',
  published_url: null,
  external_id: `item${id}`,
  target_collection: 'https://cms.acme.example/items/articles',
  slug,
  sent_at: '2026-12-24T10:00:00Z',
});

beforeEach(() => {
  configured.on = true;
  credentials = { token: 'Ab3dEf6hIj9kLm2nOp5qRs8tUv1wXy4z' };
  db.connection = {
    id: 'cn1',
    brand_id: 'b1',
    status: 'connected',
    site_url: 'https://cms.acme.example',
    collection_id: 'articles',
    field_map: FIELD_MAP,
    updated_at: '2026-12-24T09:00:00Z',
  };
  db.sends = [];
  db.brands = [];
  db.updates = [];
  markDeliveryPublished.mockReset().mockResolvedValue(undefined);
  readItem.mockReset();
});

describe('checkDirectusPublished', () => {
  it('marks an item with the published status published at the live address, and leaves any other', async () => {
    db.sends = [send('1', 'dr1', 'cold-brew'), send('2', 'dr2'), send('3', 'dr3')];
    readItem
      .mockResolvedValueOnce({ status: 'published' })
      .mockResolvedValueOnce({ status: 'draft' })
      .mockResolvedValueOnce({ status: 'archived' });
    expect(await checkDirectusPublished('b1')).toEqual({
      checked: 3,
      published: [{ draftId: 'dr1', url: 'https://acme.example/blog/cold-brew' }],
    });
    expect(markDeliveryPublished).toHaveBeenCalledWith(
      expect.objectContaining({ id: '1' }),
      'https://acme.example/blog/cold-brew',
    );
  });

  it('closes a send whose item is gone, and none when Directus doesn’t answer for it', async () => {
    db.sends = [send('1', 'dr1'), send('2', 'dr2')];
    readItem
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new DirectusError('no_access', 'not allowed', 403));
    await checkDirectusPublished('b1');
    expect(db.updates).toHaveLength(1);
    expect(db.updates[0].update).toEqual({ status: 'failed', error: 'Removed in Directus' });
  });

  it('asks for the item by the key and status field picked', async () => {
    db.sends = [send('1', 'dr1')];
    readItem.mockResolvedValue({ status: 'draft' });
    await checkDirectusPublished('b1');
    expect(readItem.mock.calls[0].slice(2, 4)).toEqual([
      'articles',
      { key: 'id', field: 'status', id: 'item1' },
    ]);
  });

  it('marks the connection when the token is refused', async () => {
    db.sends = [send('1', 'dr1')];
    readItem.mockRejectedValue(new DirectusError('auth_failed', 'refused', 401));
    await checkDirectusPublished('b1');
    expect(db.updates[0]).toMatchObject({
      table: 'brand_cms_connections',
      update: { status: 'auth_failed' },
    });
  });

  it('reads nothing without a live address, a ready connection, or a key to open tokens', async () => {
    db.sends = [send('1', 'dr1')];
    db.connection = { ...db.connection, field_map: { ...FIELD_MAP, liveUrl: null } };
    expect(await checkDirectusPublished('b1')).toEqual({ checked: 0, published: [] });
    configured.on = false;
    expect(await checkDirectusPublished('b1')).toEqual({ checked: 0, published: [] });
    expect(readItem).not.toHaveBeenCalled();
  });
});

describe('sweepDirectusPublished', () => {
  it('reads each brand with Directus connected', async () => {
    db.brands = [{ brand_id: 'b1' }, { brand_id: 'b2' }];
    db.sends = [send('1', 'dr1')];
    readItem.mockResolvedValue({ status: 'published' });
    expect(await sweepDirectusPublished()).toEqual({ brands: 2, published: 2 });
  });
});
