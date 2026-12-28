import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * /auth/callback, where GitHub and Google sign-in come back: on to the page
 * the visitor asked for (`?next=` or the OAuth buttons' cookie), only one of
 * ours, and the cookie is cleared.
 */

const exchange = vi.fn();
const signOut = vi.fn();
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { exchangeCodeForSession: exchange, signOut } }),
}));
const join = vi.fn();
vi.mock('@/lib/sso-join', () => ({ joinSsoWorkspace: join }));

const { GET } = await import('./route');

const callback = (query: string, cookie?: string) =>
  GET(
    new NextRequest(`https://app.example.com/auth/callback?${query}`, {
      headers: cookie ? { cookie } : {},
    }),
  );

beforeEach(() => {
  exchange.mockReset().mockResolvedValue({ error: null });
  signOut.mockReset();
  join.mockReset();
});

const PROVIDER = '3f6c7e3a-1b2c-4d5e-8f90-123456789abc';
const ssoUser = { id: 'user-1', app_metadata: { provider: `sso:${PROVIDER}` } };

describe('GET /auth/callback', () => {
  it('goes on to ?next=, or the page the OAuth buttons kept, and clears the cookie', async () => {
    let res = await callback('code=c1&next=%2Fdashboard%2Ftraffic%3Ftab%3Dpages');
    expect(res.headers.get('location')).toBe('/dashboard/traffic?tab=pages');

    res = await callback(
      'code=c1',
      `auth_next=${encodeURIComponent('/dashboard/settings?tab=notifications')}`,
    );
    expect(res.headers.get('location')).toBe('/dashboard/settings?tab=notifications');
    expect(res.headers.get('set-cookie')).toMatch(
      /^auth_next=;.*Max-Age=0|Expires=Thu, 01 Jan 1970/,
    );
  });

  it('never leaves the site, and goes to the dashboard without a page', async () => {
    for (const next of ['@evil.example', '//evil.example', 'https://evil.example']) {
      const res = await callback(`code=c1&next=${encodeURIComponent(next)}`);
      expect(res.headers.get('location'), next).toBe('/dashboard');
    }
    // No page asked for: the landing the person chose (Settings › Appearance).
    const res = await callback('code=c1');
    expect(res.headers.get('location')).toBe('/dashboard?start=1');
  });

  it('keeps the visitor on the address they used, not the one the server listens on', async () => {
    // In Docker request.url names the container, and a Host header can be forged.
    const inDocker = (query: string) =>
      GET(
        new NextRequest(`http://3f2a9c1b7d4e:3000/auth/callback?${query}`, {
          headers: { host: 'evil.example', 'x-forwarded-host': 'evil.example' },
        }),
      );
    let res = await inDocker('code=c1&next=%2Fdashboard%2Ftraffic');
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('/dashboard/traffic');

    res = await inDocker('error=access_denied');
    expect(res.headers.get('location')).toBe('/sign-in?error=auth');
  });

  it('sends a failed sign-in back to the sign-in page', async () => {
    exchange.mockResolvedValue({ error: { message: 'bad code' } });
    const res = await callback('code=c1&next=%2Fdashboard%2Ftraffic');
    expect(res.headers.get('location')).toBe('/sign-in?error=auth');
  });

  it('puts a company (SSO) sign-in in its workspace, then goes on', async () => {
    exchange.mockResolvedValue({ data: { user: ssoUser }, error: null });
    join.mockResolvedValue('joined');
    const res = await callback('code=c1&next=%2Fdashboard%2Fprompts');
    expect(join).toHaveBeenCalledWith('user-1', PROVIDER);
    expect(res.headers.get('location')).toBe('/dashboard/prompts');
    expect(signOut).not.toHaveBeenCalled();
  });

  it('never runs the join for Google or GitHub', async () => {
    exchange.mockResolvedValue({
      data: { user: { id: 'user-2', app_metadata: { provider: 'google' } } },
      error: null,
    });
    await callback('code=c1');
    expect(join).not.toHaveBeenCalled();
  });

  it('signs out and says why when there is no seat or no connection', async () => {
    exchange.mockResolvedValue({ data: { user: ssoUser }, error: null });
    join.mockResolvedValue('seats');
    let res = await callback('code=c1');
    expect(res.headers.get('location')).toBe('/sign-in?error=sso_seats');
    expect(signOut).toHaveBeenCalledTimes(1);

    join.mockRejectedValue(new Error('db down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    res = await callback('code=c1');
    expect(res.headers.get('location')).toBe('/sign-in?error=sso');
    expect(signOut).toHaveBeenCalledTimes(2);
  });

  it('signs out someone their company turned off by SCIM, and says so', async () => {
    exchange.mockResolvedValue({ data: { user: ssoUser }, error: null });
    join.mockResolvedValue('deactivated');
    const res = await callback('code=c1');
    expect(res.headers.get('location')).toBe('/sign-in?error=sso_removed');
    expect(signOut).toHaveBeenCalledTimes(1);
  });
});
