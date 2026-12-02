import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The web's ask for a brand's shopping cards to be matched again (00577). */

const later = vi.hoisted(() => ({ tasks: [] as (() => Promise<void>)[] }));
vi.mock('next/server', () => ({
  after: (task: () => Promise<void>) => {
    later.tasks.push(task);
  },
}));
vi.mock('@/config/api', () => ({ API_BASE_URL: 'http://api.test' }));

const { scheduleShoppingCardRematch } = await import('./shopping-card-rematch');

const fetchMock = vi.fn(async () => new Response('{}', { status: 202 }));

beforeEach(() => {
  later.tasks = [];
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('CRON_SECRET', 'secret');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('scheduleShoppingCardRematch', () => {
  it('asks the API once the answer has gone, with the internal secret', async () => {
    scheduleShoppingCardRematch('b1');
    expect(fetchMock).not.toHaveBeenCalled();
    await Promise.all(later.tasks.map((task) => task()));
    expect(fetchMock).toHaveBeenCalledWith('http://api.test/api/internal/rematch-shopping-cards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer secret' },
      body: JSON.stringify({ brandId: 'b1' }),
    });
  });

  it('asks nothing without a secret or a brand, and never throws', async () => {
    scheduleShoppingCardRematch(undefined);
    vi.stubEnv('CRON_SECRET', '');
    scheduleShoppingCardRematch('b1');
    expect(later.tasks).toHaveLength(0);

    vi.stubEnv('CRON_SECRET', 'secret');
    fetchMock.mockRejectedValueOnce(new Error('down'));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    scheduleShoppingCardRematch('b1');
    await expect(later.tasks[0]()).resolves.toBeUndefined();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
