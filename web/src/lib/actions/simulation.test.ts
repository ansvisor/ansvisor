// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';

const session = vi.hoisted(() => ({ value: { access_token: 'jwt' } as object | null }));
const assertWritable = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getSession: async () => ({ data: { session: session.value } }) },
  }),
}));
vi.mock('@/config/api', () => ({ API_BASE_URL: 'http://api.test' }));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable }));
const { getSimulationSetup, startSimulation } = await import('./simulation');

const CHOICE = { prompts: ['p1'], platforms: ['chatgpt-web'], customers: 100 };
const api = vi.fn();
const answers = (...list: [number, object][]) => {
  for (const [status, body] of list)
    api.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', api);
  session.value = { access_token: 'jwt' };
});

it('saves the choices first, then starts the run', async () => {
  answers([200, { ok: true }], [202, { runId: 'r1' }]);
  expect(await startSimulation('b1', CHOICE)).toEqual({ ok: true, runId: 'r1' });
  expect(assertWritable).toHaveBeenCalledWith({ brandId: 'b1' });
  expect(api.mock.calls.map(([url, init]) => [init.method, url])).toEqual([
    ['PUT', 'http://api.test/api/simulations/b1/setup'],
    ['POST', 'http://api.test/api/simulations/b1/runs'],
  ]);
  expect(JSON.parse(api.mock.calls[0][1].body)).toEqual(CHOICE);
});

it('starts nothing when the choices are refused, or the workspace is read-only', async () => {
  answers([400, { code: 'invalid' }]);
  expect(await startSimulation('b1', CHOICE)).toEqual({ ok: false, failure: 'invalid' });
  expect(api).toHaveBeenCalledTimes(1);
  assertWritable.mockRejectedValue(new Error('read-only'));
  await expect(startSimulation('b1', CHOICE)).rejects.toThrow('read-only');
  expect(api).toHaveBeenCalledTimes(1);
});

it('says a run is under way, or that the API did not answer', async () => {
  answers([200, {}], [409, { code: 'running' }]);
  expect(await startSimulation('b1', CHOICE)).toEqual({ ok: false, failure: 'running' });
  api.mockRejectedValueOnce(new Error('down'));
  expect(await getSimulationSetup('b1')).toEqual({ ok: false, failure: 'failed' });
  session.value = null;
  expect(await getSimulationSetup('b1')).toEqual({ ok: false, failure: 'session' });
});
