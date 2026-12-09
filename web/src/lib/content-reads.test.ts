import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getContentUsage, getOpportunities, getOpportunityTopics } from './content-reads';

/** Content › Opportunities' reads from the browser: one POST each, run side by side. */

const BRAND = '33333333-3333-3333-3333-333333333333';
const fetchMock = vi.fn();
const answer = (status: number, body: unknown) => ({ ok: status < 300, json: async () => body });

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('content reads', () => {
  it('posts the read and its arguments, and returns its data', async () => {
    fetchMock.mockResolvedValue(answer(200, { data: { opportunities: [], total: 0 } }));
    expect(await getOpportunities(BRAND, { status: 'new', limit: 50 })).toEqual({
      opportunities: [],
      total: 0,
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/content/read', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ read: 'opportunities', args: [BRAND, { status: 'new', limit: 50 }] }),
    });
  });

  it("doesn't wait for one read before sending the next (owner, 10 Dec 2026)", async () => {
    let release = () => {};
    fetchMock.mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve(answer(200, { data: 1 })))),
    );
    fetchMock.mockResolvedValueOnce(answer(200, { data: [] }));
    const list = getOpportunities(BRAND);
    const topics = getOpportunityTopics(BRAND);
    expect(await topics).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    release();
    expect(await list).toBe(1);
  });

  it('names the open brand for the workspace’s usage, as every read does', async () => {
    fetchMock.mockResolvedValue(answer(200, { data: { used: 3 } }));
    expect(await getContentUsage(BRAND)).toEqual({ used: 3 });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/content/read',
      expect.objectContaining({ body: JSON.stringify({ read: 'contentUsage', args: [BRAND] }) }),
    );
  });

  it('throws when the read failed', async () => {
    fetchMock.mockResolvedValue(answer(500, { error: 'Failed to load' }));
    await expect(getOpportunities(BRAND)).rejects.toThrow('Failed to load');
  });
});
