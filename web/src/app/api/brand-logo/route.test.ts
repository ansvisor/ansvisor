import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A site's icon for a card's picture (#3892): one fixed host, members only, small images only. */

const user = vi.hoisted(() => ({ current: { id: 'u1' } as { id: string } | null }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: user.current } }) },
  }),
}));

const { GET } = await import('./route');

const fetchMock = vi.fn();
const get = (domain: string) =>
  GET(new Request(`https://app.test/api/brand-logo?domain=${encodeURIComponent(domain)}`));
const icon = (body: BodyInit = 'png', type = 'image/png', status = 200) =>
  new Response(body, { status, headers: { 'Content-Type': type } });

beforeEach(() => {
  user.current = { id: 'u1' };
  fetchMock.mockReset().mockImplementation(async () => icon());
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('GET /api/brand-logo', () => {
  it('returns the site’s icon from the favicon service, following no redirect', async () => {
    const res = await get('Acme.com');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    const [address, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(address.hostname).toBe('t1.gstatic.com');
    expect(address.searchParams.get('url')).toBe('https://acme.com');
    expect(init.redirect).toBe('error');
  });

  it('takes a name in another alphabet', async () => {
    await get('bücher.com');
    const [address] = fetchMock.mock.calls[0] as [URL];
    expect(address.searchParams.get('url')).toBe('https://xn--bcher-kva.com');
  });

  it.each([
    '',
    'localhost',
    '127.0.0.1',
    '2130706433',
    '[::1]',
    'acme.com:8080',
    'acme.com/admin',
    'https://acme.com',
    'user@acme.com',
    'acme.com?x=1',
    'acme.com#x',
    'acme com',
  ])('asks nothing for %j', async (domain) => {
    expect((await get(domain)).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is for signed-in members only', async () => {
    user.current = null;
    expect((await get('acme.com')).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('has nothing for an unknown site, another type or a huge file', async () => {
    fetchMock.mockResolvedValueOnce(icon('globe', 'image/png', 404));
    expect((await get('acme.com')).status).toBe(404);
    fetchMock.mockResolvedValueOnce(icon('<svg/>', 'image/svg+xml'));
    expect((await get('acme.com')).status).toBe(404);
    fetchMock.mockResolvedValueOnce(icon(new Uint8Array(600 * 1024)));
    expect((await get('acme.com')).status).toBe(404);
  });

  it('answers 502 when the service can’t be reached', async () => {
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    expect((await get('acme.com')).status).toBe(502);
  });
});
