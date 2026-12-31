import { beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  role: 'admin',
  org: { plan: 'enterprise', contract_plan: null as string | null },
  key: null as { settings: object; active: boolean } | null,
  upsert: vi.fn(),
  rpc: vi.fn(),
  test: vi.fn(),
  keep: vi.fn(),
  refused: null as Response | null,
}));
vi.mock('../_admin', async () => {
  const { NextResponse } = await import('next/server');
  return {
    getAdmin: async () =>
      state.role === 'admin'
        ? { profile: { id: 'u1', organization_id: 'o1' } }
        : NextResponse.json({}, { status: 403 }),
  };
});
const closed = vi.hoisted(() => vi.fn());
vi.mock('@/lib/simulation/read-access', () => ({
  CLOSED_MESSAGE: { not_open: 'not open' },
  simulationStoppedFor: closed,
}));
vi.mock('@/lib/subscription-guard', () => ({ writeRefusal: async () => state.refused }));
vi.mock('@/lib/agent/key-encryption', () => ({
  encryptApiKey: () => 'sealed',
  last4: (key: string) => key.slice(-4),
}));
vi.mock('@/lib/chat/key-health', () => ({ resolveOwnKeyNotices: vi.fn() }));
vi.mock('@/lib/chat/key', () => ({
  ownKeyInPlan: (org: { plan: string; contract_plan: string | null }) =>
    org.plan === 'enterprise' && !org.contract_plan,
}));
vi.mock('@/lib/chat/key-test', () => ({
  testOwnKey: state.test,
  keepKeyCheck: state.keep,
  keyCheckOf: ({ outcome, class: cls }: { outcome: string; class?: string }) =>
    outcome === 'failing' ? (cls === 'no_credit' ? 'no_credit' : 'refused') : outcome,
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    rpc: state.rpc,
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({
          data: table === 'organizations' ? state.org : state.key,
          error: null,
        }),
        upsert: async (row: object) => {
          state.upsert(row);
          return { error: null };
        },
      };
      return query;
    },
  },
}));
const { PUT } = await import('./route');

const KEY = 'sk-test-0123456789abcdef';
const put = (body: object) =>
  PUT(new Request('http://localhost', { method: 'PUT', body: JSON.stringify(body) }));

beforeEach(() => {
  vi.clearAllMocks();
  closed.mockResolvedValue(null);
  Object.assign(state, { role: 'admin', key: null, refused: null });
  state.org = { plan: 'enterprise', contract_plan: null };
  state.test.mockResolvedValue({ outcome: 'working' });
});

it('saves a new key without making it Chat’s', async () => {
  const res = await put({ provider: 'openai', apiKey: KEY });
  expect(await res.json()).toEqual({ ok: true, check: 'working' });
  const [row] = state.upsert.mock.lastCall!;
  expect(row).toMatchObject({ organization_id: 'o1', key_encrypted: 'sealed', key_last4: 'cdef' });
  expect(row).not.toHaveProperty('active');
  // set_active_ai_provider would hand it to Chat.
  expect(state.rpc).not.toHaveBeenCalled();
});

it('keeps what Chat has set on a key it replaces', async () => {
  state.key = { settings: { model: 'gpt-5.5', useFor: ['chat'] }, active: true };
  await put({ provider: 'openai', apiKey: KEY, settings: { model: 'other' } });
  expect(state.upsert.mock.lastCall![0].settings).toEqual(state.key.settings);
  expect(state.keep).toHaveBeenCalledWith('o1', 'openai', { outcome: 'working' }, { active: true });
});

it('saves none that is turned down, malformed, or not the plan’s or the person’s to add', async () => {
  state.test.mockResolvedValue({ outcome: 'failing', class: 'invalid' });
  const turned = await put({ provider: 'openai', apiKey: KEY });
  expect([turned.status, (await turned.json()).code]).toEqual([400, 'key_invalid']);
  expect((await put({ provider: 'openai', apiKey: 'short' })).status).toBe(400);
  expect((await put({ provider: 'azure', apiKey: KEY, settings: {} })).status).toBe(400);
  state.org.contract_plan = 'agency_10';
  expect((await put({ provider: 'openai', apiKey: KEY })).status).toBe(403);
  state.role = 'manager';
  expect((await put({ provider: 'openai', apiKey: KEY })).status).toBe(403);
  state.role = 'admin';
  state.refused = new Response(null, { status: 402 });
  expect((await put({ provider: 'openai', apiKey: KEY })).status).toBe(402);
  expect(state.upsert).not.toHaveBeenCalled();
});

it('saves none where the simulation is not open, and tests none', async () => {
  closed.mockResolvedValue('not_open');
  const res = await put({ provider: 'openai', apiKey: KEY });
  expect([res.status, (await res.json()).code]).toEqual([403, 'not_open']);
  expect(closed).toHaveBeenCalledWith('o1');
  expect(state.test).not.toHaveBeenCalled();
  expect(state.upsert).not.toHaveBeenCalled();
});
