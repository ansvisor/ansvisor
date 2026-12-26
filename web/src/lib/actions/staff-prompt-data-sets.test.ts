// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The staff's Prompt data sets actions (00740): staff only, the list checked, then the API asked. */

const state = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  rpc: vi.fn(),
  from: vi.fn(),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/config/api', () => ({ API_BASE_URL: 'http://api.test' }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
  }),
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: { rpc: state.rpc, from: state.from },
}));

const { deletePromptDataSet, publishPromptDataSet, startPromptDataSet } =
  await import('./staff-prompt-data-sets');

const STAFF = { email: 'staff@ansvisor.example', email_confirmed_at: '2026-01-01T00:00:00Z' };
const input = { industry: 'Education', language: 'en', keywords: ['online courses'] };
const fetchMock = vi.fn();

beforeEach(() => {
  state.user = STAFF;
  state.rpc.mockReset().mockResolvedValue({ data: true, error: null });
  state.from.mockReset();
  vi.stubEnv('STAFF_EMAILS', 'staff@ansvisor.example');
  vi.stubEnv('CRON_SECRET', 'cron-secret');
  fetchMock.mockReset().mockResolvedValue(Response.json({ success: true }, { status: 202 }));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('refuses anyone who is not staff', async () => {
  state.user = { ...STAFF, email: 'admin@customer.example' };
  await expect(startPromptDataSet(input)).rejects.toThrow('Not found');
  await expect(publishPromptDataSet('id')).rejects.toThrow('Not found');
  await expect(deletePromptDataSet('id')).rejects.toThrow('Not found');
  expect(fetchMock).not.toHaveBeenCalled();
  expect(state.rpc).not.toHaveBeenCalled();
  expect(state.from).not.toHaveBeenCalled();
});

describe('startPromptDataSet', () => {
  it('asks the API to write the set', async () => {
    expect(await startPromptDataSet(input)).toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/api/internal/prompt-data-sets');
    expect(init.headers.Authorization).toBe('Bearer cron-secret');
    expect(JSON.parse(init.body)).toEqual(input);
  });

  it('refuses an unknown industry or an empty list', async () => {
    expect(await startPromptDataSet({ ...input, industry: 'Pirates' })).toMatchObject({
      reason: 'invalid',
    });
    expect(await startPromptDataSet({ ...input, keywords: [] })).toMatchObject({
      reason: 'invalid',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [409, 'running'],
    [400, 'invalid'],
    [500, 'unavailable'],
  ])('reads a %i as %s', async (status, reason) => {
    fetchMock.mockResolvedValue(new Response(null, { status }));
    expect(await startPromptDataSet(input)).toEqual({ ok: false, reason });
  });
});

it('publishes a draft in one step', async () => {
  expect(await publishPromptDataSet('set-1')).toEqual({ ok: true });
  expect(state.rpc).toHaveBeenCalledWith('publish_prompt_data_set', { p_set_id: 'set-1' });
});
