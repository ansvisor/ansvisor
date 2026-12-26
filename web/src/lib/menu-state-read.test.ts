import { afterEach, expect, it, vi } from 'vitest';
import { getMenuState } from './menu-state-read';

afterEach(() => vi.unstubAllGlobals());

it('reads the menu state with a fetch, and no dots when the read is refused', async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ state: { nightlyRunAt: 'x' } }))
    .mockResolvedValueOnce(Response.json({ error: 'invalid' }, { status: 400 }));
  vi.stubGlobal('fetch', fetchMock);
  const ask = { areas: ['content' as const], waiting: true, red: false };
  expect(await getMenuState('b1', ask)).toEqual({ nightlyRunAt: 'x' });
  expect(fetchMock.mock.calls[0][0]).toBe('/api/menu-state');
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ brandId: 'b1', ...ask });
  expect(await getMenuState('b1', ask)).toBeNull();
});
