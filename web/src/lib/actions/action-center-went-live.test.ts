import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * markActionLive (Proof Engine PR 2): the subscription guard first, then
 * the server's went-live route with the person's session; its answer, or
 * why it didn't go through, as a value.
 */

const assertWritable = vi.hoisted(() => vi.fn());
vi.mock('@/lib/subscription-guard', () => ({ assertWritable }));
let session: { access_token: string } | null = { access_token: 'tok' };
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getSession: async () => ({ data: { session } }) },
  })),
}));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: {} }));
vi.mock('@/config/api', () => ({ API_BASE_URL: 'http://api.test' }));

const { markActionLive } = await import('./action-center');

const INPUT = { day: '2026-12-08', changeType: 'technical' as const, url: null };
const answer = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status }));

beforeEach(() => {
  session = { access_token: 'tok' };
  assertWritable.mockReset();
  assertWritable.mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllGlobals());

describe('markActionLive', () => {
  it('posts the day, kind and page with the session, after the guard', async () => {
    const fetch = answer(200, {
      id: 's1',
      created: true,
      shippedAt: '2026-12-08T12:00:00.000Z',
      targetPrompts: 5,
    });
    vi.stubGlobal('fetch', fetch);
    expect(await markActionLive('b1', 'a1', INPUT)).toEqual({
      ok: true,
      created: true,
      shippedAt: '2026-12-08T12:00:00.000Z',
      targetPrompts: 5,
    });
    expect(assertWritable).toHaveBeenCalledWith({ brandId: 'b1' });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://api.test/api/action-center/actions/a1/went-live');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    expect(JSON.parse(init.body as string)).toEqual(INPUT);
  });

  it('answers the server’s refusal by its code, and anything else as failed', async () => {
    vi.stubGlobal('fetch', answer(409, { error: 'A demo brand never ships.', code: 'demo' }));
    expect(await markActionLive('b1', 'a1', INPUT)).toEqual({ ok: false, failure: 'demo' });
    vi.stubGlobal('fetch', answer(404, { error: 'Action not found' }));
    expect(await markActionLive('b1', 'a1', INPUT)).toEqual({ ok: false, failure: 'not_found' });
    vi.stubGlobal('fetch', answer(500, { error: 'Failed', code: null }));
    expect(await markActionLive('b1', 'a1', INPUT)).toEqual({ ok: false, failure: 'failed' });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new Error('offline'))),
    );
    expect(await markActionLive('b1', 'a1', INPUT)).toEqual({ ok: false, failure: 'failed' });
    logged.mockRestore();
  });

  it('asks nothing without a session, and lets a read-only workspace’s refusal through', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    session = null;
    expect(await markActionLive('b1', 'a1', INPUT)).toEqual({ ok: false, failure: 'session' });
    assertWritable.mockRejectedValueOnce(new Error('read only'));
    await expect(markActionLive('b1', 'a1', INPUT)).rejects.toThrow('read only');
    expect(fetch).not.toHaveBeenCalled();
  });
});
