import { beforeEach, describe, expect, it, vi } from 'vitest';

/** POST /api/menu-state: the menu's dots, read beside the page's own reads. */

const BRAND = '33333333-3333-3333-3333-333333333333';
const { getMenuState } = vi.hoisted(() => ({ getMenuState: vi.fn() }));
vi.mock('@/lib/actions/menu-state', () => ({ getMenuState }));

const { POST } = await import('./route');
const post = (body: unknown) =>
  POST(
    new Request('http://localhost/api/menu-state', { method: 'POST', body: JSON.stringify(body) }),
  );

beforeEach(() => getMenuState.mockReset().mockResolvedValue({ nightlyRunAt: null }));

describe('POST /api/menu-state', () => {
  it('reads the areas asked for, leaving out one the menu has no dot for', async () => {
    const res = await post({ brandId: BRAND, areas: ['content', 'nowhere'], red: true });
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await res.json()).toEqual({ state: { nightlyRunAt: null } });
    expect(getMenuState).toHaveBeenCalledWith(BRAND, {
      areas: ['content'],
      waiting: undefined,
      red: true,
    });
  });

  it('answers no state when there is none to read, as signed out', async () => {
    getMenuState.mockResolvedValue(null);
    expect(await (await post({ brandId: BRAND, areas: [] })).json()).toEqual({ state: null });
  });

  it('refuses a body without a brand', async () => {
    expect((await post({ areas: ['content'] })).status).toBe(400);
    expect((await post({ brandId: 'x', areas: [] })).status).toBe(400);
    expect(getMenuState).not.toHaveBeenCalled();
  });
});
