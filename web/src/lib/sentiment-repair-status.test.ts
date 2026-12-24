// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The staff Sentiment page's read of the API server's memory, behind CRON_SECRET. */

vi.mock('@/config/api', () => ({ API_BASE_URL: 'http://api.test' }));

const { fetchSentimentRepairStatus } = await import('./sentiment-repair-status');

const STATUS = {
  serverStartedAt: '2026-12-14T06:00:00.000Z',
  tally: { analysed: 10, failed: 10, hours: 24, lastError: 'x', lastErrorAt: null, lastSteps: [] },
  jobs: [],
};
const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubEnv('CRON_SECRET', 'cron-secret');
  fetchMock.mockReset().mockImplementation(async () => Response.json({ success: true, ...STATUS }));
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('fetchSentimentRepairStatus', () => {
  it('reads the status with the secret', async () => {
    expect(await fetchSentimentRepairStatus()).toEqual(STATUS);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/api/internal/sentiment-repair/status');
    expect(init.headers.Authorization).toBe('Bearer cron-secret');
  });

  it('is null when the API is down, not on this release, answers oddly or there is no secret', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect(await fetchSentimentRepairStatus()).toBeNull();

    fetchMock.mockResolvedValueOnce(new Response('Not found', { status: 404 }));
    expect(await fetchSentimentRepairStatus()).toBeNull();

    fetchMock.mockResolvedValueOnce(Response.json({ success: true }));
    expect(await fetchSentimentRepairStatus()).toBeNull();

    vi.stubEnv('CRON_SECRET', '');
    expect(await fetchSentimentRepairStatus()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
