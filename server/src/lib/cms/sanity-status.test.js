import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Pages sent to Sanity, published there since (Send to CMS #2160;
 * 00738): read from the documents the sends made, marked published at the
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
const readDocument = vi.fn();
vi.mock('./sanity.js', async (importOriginal) => ({
  ...(await importOriginal()),
  readDocument: (...args) => readDocument(...args),
}));
vi.mock('../logger.js', () => ({ logger: { warn: () => {}, error: () => {} } }));

const { checkSanityPublished, sweepSanityPublished } = await import('./sanity-status.js');
const { SanityError } = await import('./sanity.js');

const send = (id, draftId, slug = `page-${id}`) => ({
  id,
  draft_id: draftId,
  status: 'sent',
  published_url: null,
  external_id: `doc${id}`,
  target_collection: 'abc12345/production/post',
  slug,
  sent_at: '2026-12-24T10:00:00Z',
});

beforeEach(() => {
  configured.on = true;
  credentials = { token: 'a1b2c3d4'.repeat(32) };
  db.connection = {
    id: 'cn1',
    brand_id: 'b1',
    status: 'connected',
    site_id: 'abc12345',
    account: 'production',
    collection_id: 'post',
    field_map: { liveUrl: 'https://acme.example/blog/{slug}' },
    updated_at: '2026-12-24T09:00:00Z',
  };
  db.sends = [];
  db.brands = [];
  db.updates = [];
  markDeliveryPublished.mockReset().mockResolvedValue(undefined);
  readDocument.mockReset();
});

describe('checkSanityPublished', () => {
  it('marks a published document published at the live address, and leaves a draft', async () => {
    db.sends = [send('1', 'dr1', 'cold-brew'), send('2', 'dr2')];
    readDocument
      .mockResolvedValueOnce({ published: { _type: 'post' } })
      .mockResolvedValueOnce({ published: null });
    expect(await checkSanityPublished('b1')).toEqual({
      checked: 2,
      published: [{ draftId: 'dr1', url: 'https://acme.example/blog/cold-brew' }],
    });
    expect(markDeliveryPublished).toHaveBeenCalledWith(
      expect.objectContaining({ id: '1' }),
      'https://acme.example/blog/cold-brew',
    );
  });

  it('closes a send whose document is gone, and none when Sanity doesn’t answer for it', async () => {
    db.sends = [send('1', 'dr1'), send('2', 'dr2')];
    readDocument
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new SanityError('not_found', 'no such dataset', 404));
    await checkSanityPublished('b1');
    expect(db.updates).toHaveLength(1);
    expect(db.updates[0].update).toEqual({ status: 'failed', error: 'Removed in Sanity' });
  });

  it('marks the connection when the token is refused', async () => {
    db.sends = [send('1', 'dr1')];
    readDocument.mockRejectedValue(new SanityError('auth_failed', 'refused', 401));
    await checkSanityPublished('b1');
    expect(db.updates[0]).toMatchObject({
      table: 'brand_cms_connections',
      update: { status: 'auth_failed' },
    });
  });

  it('reads nothing without a live address, a ready connection, or a key to open tokens', async () => {
    db.sends = [send('1', 'dr1')];
    db.connection = { ...db.connection, field_map: { version: 5 } };
    expect(await checkSanityPublished('b1')).toEqual({ checked: 0, published: [] });
    configured.on = false;
    expect(await checkSanityPublished('b1')).toEqual({ checked: 0, published: [] });
    expect(readDocument).not.toHaveBeenCalled();
  });
});

describe('sweepSanityPublished', () => {
  it('reads each brand with Sanity connected', async () => {
    db.brands = [{ brand_id: 'b1' }, { brand_id: 'b2' }];
    db.sends = [send('1', 'dr1')];
    readDocument.mockResolvedValue({ published: { _type: 'post' } });
    expect(await sweepSanityPublished()).toEqual({ brands: 2, published: 2 });
  });
});
