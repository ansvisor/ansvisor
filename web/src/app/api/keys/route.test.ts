// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** A key made or revoked is logged by its label (#3891), and never its value. */

const logApiKey = vi.hoisted(() => vi.fn());
vi.mock('@/lib/activity-log/connections', () => ({ logApiKey }));
vi.mock('@/lib/mcp-auth', () => ({
  generateApiKey: () => ({ token: 'the-value', hash: 'h', prefix: 'p' }),
}));

let user: { id: string } | null;
let answer: { data: unknown; error: { message: string } | null };
const filters: unknown[][] = [];
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user } }) },
    from: () => {
      const query = {
        insert: () => query,
        update: () => query,
        select: () => query,
        eq: (...args: unknown[]) => (filters.push(args), query),
        is: (...args: unknown[]) => (filters.push(args), query),
        single: async () => answer,
        maybeSingle: async () => answer,
      };
      return query;
    },
  }),
}));

const { POST } = await import('./route');
const { DELETE } = await import('./[id]/route');

const create = () =>
  POST(new Request('https://x.test', { method: 'POST', body: '{"name":"Script"}' }));
const revoke = () =>
  DELETE(new Request('https://x.test'), { params: Promise.resolve({ id: 'k1' }) });

beforeEach(() => {
  vi.clearAllMocks();
  filters.length = 0;
  user = { id: 'u1' };
  answer = { data: { id: 'k1', name: 'Script' }, error: null };
});

describe('/api/keys', () => {
  it('logs a new key by its label', async () => {
    const res = await create();
    expect((await res.json()).key.token).toBe('the-value');
    expect(logApiKey).toHaveBeenCalledExactlyOnceWith('created', {
      id: 'k1',
      name: 'Script',
      userId: 'u1',
    });
  });

  it('logs a live key revoked, of the person’s own', async () => {
    expect((await revoke()).status).toBe(200);
    expect(filters).toEqual([
      ['id', 'k1'],
      ['user_id', 'u1'],
      ['revoked_at', null],
    ]);
    expect(logApiKey).toHaveBeenCalledExactlyOnceWith('revoked', {
      id: 'k1',
      name: 'Script',
      userId: 'u1',
    });
  });

  it('logs nothing for a key revoked before, a failure or nobody', async () => {
    answer = { data: null, error: null };
    expect((await revoke()).status).toBe(200);
    answer = { data: null, error: { message: 'no' } };
    expect((await create()).status).toBe(500);
    expect((await revoke()).status).toBe(500);
    user = null;
    expect((await create()).status).toBe(401);
    expect((await revoke()).status).toBe(401);
    expect(logApiKey).not.toHaveBeenCalled();
  });
});
