import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Where AI bots get stuck (#3834): ai_bot_errors (00704) over the range's days, with each row's open action. */

const rpc = vi.fn();
let actions: unknown[];
const query: Record<string, unknown> = {
  then: (resolve: (v: unknown) => unknown) => resolve({ data: actions, error: null }),
};
const filters: unknown[][] = [];
for (const name of ['select', 'eq', 'in', 'is', 'limit']) {
  query[name] = (...args: unknown[]) => (filters.push([name, ...args]), query);
}
const getSession = vi.fn();
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ rpc, from: () => query, auth: { getSession } }),
}));
vi.mock('@/config/api', () => ({ API_BASE_URL: 'http://api.test' }));

import { getTrafficBotErrors, sendBotErrorToActionCenter } from './traffic';

const ROW = { page: '/pricing', type: 'user', kind: 'blocked' } as const;

beforeEach(() => {
  rpc.mockReset();
  actions = [];
  filters.length = 0;
});

describe('getTrafficBotErrors', () => {
  it('reads the range, and the open action of the same page, type and error only', async () => {
    const raw = { status: 403, hits: '38', last_at: 't1', last_ok_at: null, bots: ['gptbot'] };
    rpc.mockResolvedValue({
      data: {
        since: '2026-10-12',
        until: '2026-10-19',
        requests: '900',
        no_status: 30,
        unkept_days: 1,
        pages: 1,
        hits: 40,
        user_hits: 38,
        counts: { blocked: 1, missing: 0, server: 1 },
        rows: [
          { ...ROW, ...raw },
          { ...ROW, ...raw, kind: 'server', status: 503, hits: 2 },
        ],
      },
      error: null,
    });
    actions = [
      {
        id: 'a1',
        action_no: 42,
        brand_no: 5,
        payload: { page: '/pricing', botType: 'user', errorKind: 'blocked' },
      },
    ];
    const result = await getTrafficBotErrors('b1', {
      dateFrom: '2026-10-12T09:00:00.000Z',
      dateTo: '2026-10-19',
    });
    expect(rpc).toHaveBeenCalledWith('ai_bot_errors', {
      p_brand_id: 'b1',
      p_since: '2026-10-12',
      p_until: '2026-10-19',
      p_limit: 100,
    });
    expect(filters).toContainEqual(['eq', 'brand_id', 'b1']);
    expect(result).toMatchObject({ requests: 900, noStatus: 30, unkeptDays: 1, userHits: 38 });
    expect(result?.rows.map((r) => [r.kind, r.hits, r.action])).toEqual([
      ['blocked', 38, { id: 'a1', actionNo: 42, brandNo: 5 }],
      ['server', 2, null],
    ]);
  });

  it('is null for a brand the person can’t access, and throws when the read fails', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    expect(await getTrafficBotErrors('b2', undefined)).toBeNull();
    rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    await expect(getTrafficBotErrors('b1', undefined)).rejects.toThrow('boom');
  });
});

describe('sendBotErrorToActionCenter', () => {
  it('asks the server with the person’s session, and returns its refusal', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    getSession.mockResolvedValue({ data: { session: null } });
    expect(await sendBotErrorToActionCenter('b1', ROW)).toEqual({ error: 'Not authenticated' });
    expect(fetch).not.toHaveBeenCalled();

    getSession.mockResolvedValue({ data: { session: { access_token: 'tok' } } });
    fetch.mockResolvedValue(new Response(JSON.stringify({ details: 'left' }), { status: 404 }));
    expect(await sendBotErrorToActionCenter('b1', ROW)).toEqual({ error: 'left', status: 404 });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('http://api.test/api/action-center/bot-errors');
    expect(JSON.parse(init.body)).toEqual({ brandId: 'b1', ...ROW });
    vi.unstubAllGlobals();
  });
});
