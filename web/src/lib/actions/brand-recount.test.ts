import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * recountBrandMentions (00575): after a rename, asks the API server to count
 * the brand's stored answers again, once the plan check has passed.
 */

const order: string[] = [];
let session: { access_token: string } | null = { access_token: 'token-1' };

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/server', () => ({ after: vi.fn() }));
vi.mock('@/config/api', () => ({ API_BASE_URL: 'http://api.test' }));
const assertWritable = vi.hoisted(() => vi.fn());
vi.mock('@/lib/subscription-guard', () => ({ assertWritable }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getSession: async () => ({ data: { session } }) },
  })),
}));

const { recountBrandMentions } = await import('./brand');

const fetchMock = vi.fn();

beforeEach(() => {
  order.length = 0;
  session = { access_token: 'token-1' };
  assertWritable.mockReset().mockImplementation(async () => {
    order.push('plan');
  });
  fetchMock.mockReset().mockImplementation(async () => {
    order.push('fetch');
    return { ok: true, status: 202, json: async () => ({ started: true, queued: false }) };
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('recountBrandMentions', () => {
  it('checks the plan for the brand first, then asks the server with the session', async () => {
    expect(await recountBrandMentions('b1')).toEqual({ started: true });
    expect(assertWritable).toHaveBeenCalledWith({ brandId: 'b1' });
    expect(order).toEqual(['plan', 'fetch']);
    expect(fetchMock).toHaveBeenCalledWith('http://api.test/api/brands/b1/recount', {
      method: 'POST',
      headers: { Authorization: 'Bearer token-1' },
    });
  });

  it('counts a recount queued behind a running one as started', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 202,
      json: async () => ({ started: false, queued: true }),
    });
    expect(await recountBrandMentions('b1')).toEqual({ started: true });
  });

  it("returns the server's refusal, and asks nothing without a session", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({
        error: 'Only admins and managers can change a brand.',
        code: 'forbidden',
      }),
    });
    expect(await recountBrandMentions('b1')).toEqual({
      error: 'Only admins and managers can change a brand.',
      code: 'forbidden',
    });

    fetchMock.mockClear();
    session = null;
    expect(await recountBrandMentions('b1')).toEqual({ error: 'Not authenticated' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('starts nothing when the plan check refuses', async () => {
    assertWritable.mockRejectedValue(new Error('read_only'));
    await expect(recountBrandMentions('b1')).rejects.toThrow('read_only');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
