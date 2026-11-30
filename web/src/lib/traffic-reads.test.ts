import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getBotConnections,
  getTrafficConversions,
  getTrafficPageCounts,
  getTrafficPages,
  getTrafficSummary,
  getUntrackedGoogleQueries,
  getUntrackedQueryCount,
} from './traffic-reads';
import { TRAFFIC_READ_KEEP_MS, forgetTrafficReads, peekTrafficRead } from './traffic-read-cache';

/** The AI Traffic page's reads from the browser: one POST each, run side by side. */

const BRAND = '33333333-3333-3333-3333-333333333333';
const WEEK = { dateFrom: '2026-10-12T00:00:00.000Z', dateTo: '2026-10-19T00:00:00.000Z' };
const fetchMock = vi.fn();
const answer = (status: number, body: unknown) => ({ ok: status < 300, json: async () => body });

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  forgetTrafficReads();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('traffic reads', () => {
  it('posts the read and its arguments, and returns its data', async () => {
    fetchMock.mockResolvedValue(answer(200, { data: { counts: { all: 3 }, rows: [] } }));
    expect(await getTrafficPages(BRAND, WEEK, { tab: 'all', limit: 10 })).toEqual({
      counts: { all: 3 },
      rows: [],
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/traffic/read', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ read: 'pages', args: [BRAND, WEEK, { tab: 'all', limit: 10 }] }),
    });
  });

  it("doesn't wait for one read before sending the next", async () => {
    let release = () => {};
    fetchMock.mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve(answer(200, { data: 1 })))),
    );
    fetchMock.mockResolvedValueOnce(answer(200, { data: { connections: [] } }));
    const first = getTrafficPages(BRAND, WEEK, { tab: 'all' });
    const second = getBotConnections(BRAND);
    expect(await second).toEqual({ connections: [] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    release();
    expect(await first).toBe(1);
  });

  it('throws when the read failed', async () => {
    fetchMock.mockResolvedValue(answer(500, { error: 'Failed to load' }));
    await expect(getTrafficPages(BRAND, WEEK, { tab: 'all' })).rejects.toThrow('Failed to load');
  });
});

// gkhngyk on #1216: the summary line's counts repeated the Pages card's and
// the Google section's reads on every range change.
describe('counts another read carries', () => {
  const pages = { counts: { noAiTraffic: 1, citedNotClicked: 4, trafficNoPrompt: 0, all: 5 } };
  const MONTH = { dateFrom: '2026-09-19T00:00:00.000Z', dateTo: '2026-10-19T00:00:00.000Z' };

  it("takes the Pages card's read for the same range, sent in the same turn", async () => {
    fetchMock.mockResolvedValue(answer(200, { data: { ...pages, rows: [] } }));
    const count = getTrafficPageCounts(BRAND, MONTH);
    void getTrafficPages(BRAND, MONTH, { tab: 'all', limit: 10 });
    expect(await count).toEqual(pages.counts);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reads the count on its own when no section read the range', async () => {
    fetchMock.mockResolvedValue(answer(200, { data: { ...pages, rows: [] } }));
    const range = { dateFrom: '2026-08-01T00:00:00.000Z', dateTo: '2026-08-08T00:00:00.000Z' };
    expect(await getTrafficPageCounts(BRAND, range)).toEqual(pages.counts);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/traffic/read',
      expect.objectContaining({
        body: JSON.stringify({
          read: 'pages',
          args: [BRAND, range, { tab: 'citedNotClicked', limit: 0 }],
        }),
      }),
    );
  });

  it("takes the untracked total from the Google section's list, not a failed one", async () => {
    const range = { dateFrom: '2026-07-01T00:00:00.000Z', dateTo: '2026-07-08T00:00:00.000Z' };
    fetchMock.mockResolvedValueOnce(answer(500, { error: 'boom' }));
    await getUntrackedGoogleQueries(BRAND, range).catch(() => null);
    fetchMock.mockResolvedValue(answer(200, { data: { count: 7, capped: true, rows: [] } }));
    // The failed list isn't shared: the count reads on its own.
    expect(await getUntrackedQueryCount(BRAND, range)).toEqual({ count: 7, capped: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fetchMock.mockClear();
    const count = getUntrackedQueryCount(BRAND, MONTH);
    void getUntrackedGoogleQueries(BRAND, MONTH);
    expect(await count).toEqual({ count: 7, capped: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

// Owner (30 Nov 2026): leaving an AI Traffic tab and coming back read its data again.
describe('reads kept while the page is open', () => {
  const DAY = { dateFrom: '2026-11-29T00:00:00.000Z', dateTo: '2026-11-30T00:00:00.000Z' };

  it("answers a tab's read again from what it brought back, per brand, range and options", async () => {
    fetchMock.mockResolvedValue(answer(200, { data: { pages: [1] } }));
    expect(await getTrafficConversions(BRAND, DAY)).toEqual({ pages: [1] });
    expect(await getTrafficConversions(BRAND, DAY)).toEqual({ pages: [1] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(peekTrafficRead('conversions', [BRAND, DAY])).toEqual({ pages: [1] });

    await getTrafficConversions(BRAND, WEEK);
    await getTrafficConversions('44444444-4444-4444-4444-444444444444', DAY);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("doesn't keep the page's own reads, a failed read or an error answer", async () => {
    fetchMock.mockResolvedValue(answer(200, { data: { totalVisits: 1 } }));
    await getTrafficSummary(BRAND, DAY);
    await getTrafficSummary(BRAND, DAY);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fetchMock.mockResolvedValueOnce(answer(500, { error: 'boom' }));
    await getTrafficConversions(BRAND, DAY).catch(() => null);
    fetchMock.mockResolvedValueOnce(answer(200, { data: { error: 'failed' } }));
    await getBotConnections(BRAND);
    expect(peekTrafficRead('conversions', [BRAND, DAY])).toBeUndefined();
    expect(peekTrafficRead('botConnections', [BRAND])).toBeUndefined();
  });

  it('forgets everything on a change, and a read sent before it keeps nothing', async () => {
    fetchMock.mockResolvedValue(answer(200, { data: { pages: [1] } }));
    await getTrafficConversions(BRAND, DAY);
    forgetTrafficReads();
    expect(peekTrafficRead('conversions', [BRAND, DAY])).toBeUndefined();

    let release = () => {};
    fetchMock.mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve(answer(200, { data: 'old' })))),
    );
    const pending = getTrafficConversions(BRAND, WEEK);
    forgetTrafficReads();
    release();
    expect(await pending).toBe('old');
    expect(peekTrafficRead('conversions', [BRAND, WEEK])).toBeUndefined();
  });

  it('reads again once a kept read is a few minutes old', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-30T12:00:00.000Z'));
    fetchMock.mockResolvedValue(answer(200, { data: { pages: [1] } }));
    await getTrafficConversions(BRAND, DAY);
    vi.setSystemTime(Date.now() + TRAFFIC_READ_KEEP_MS + 1);
    await getTrafficConversions(BRAND, DAY);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps the summary line's counts for it to start on", async () => {
    fetchMock.mockResolvedValue(
      answer(200, { data: { counts: { citedNotClicked: 2 }, count: 3, capped: false, rows: [] } }),
    );
    await getTrafficPageCounts(BRAND, DAY);
    await getUntrackedQueryCount(BRAND, DAY);
    expect(peekTrafficRead('pageCounts', [BRAND, DAY])).toEqual({ citedNotClicked: 2 });
    expect(peekTrafficRead('untrackedCount', [BRAND, DAY])).toEqual({ count: 3, capped: false });
  });
});
