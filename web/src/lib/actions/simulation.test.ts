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
const readBasis = vi.hoisted(() => vi.fn());
vi.mock('@/lib/simulation/read-basis', () => ({ readPromptBasis: readBasis }));
const open = vi.hoisted(() => vi.fn());
vi.mock('@/lib/simulation/read-access', () => ({ simulationOpen: open }));
const {
  forgetSimulationCustomers,
  getSimulationCustomers,
  saveSimulationCustomers,
  getSimulationPrediction,
  getSimulationResults,
  getSimulationRun,
  getSimulationSetup,
  startQuickSimulation,
  startSimulation,
} = await import('./simulation');

const CHOICE = { prompts: ['p1'], platforms: ['chatgpt-web'], customers: 100, personasOff: [] };
const api = vi.fn();
const answers = (...list: [number, object][]) => {
  for (const [status, body] of list)
    api.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', api);
  session.value = { access_token: 'jwt' };
  readBasis.mockResolvedValue({});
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

it('starts a quick run on its own choices and saves none', async () => {
  answers([202, { runId: 'r2' }], [409, { code: 'running' }]);
  expect(await startQuickSimulation('b1', CHOICE)).toEqual({ ok: true, runId: 'r2' });
  expect(api.mock.calls.map(([url, init]) => [init.method, url])).toEqual([
    ['POST', 'http://api.test/api/simulations/b1/runs'],
  ]);
  expect(JSON.parse(api.mock.calls[0][1].body)).toEqual(CHOICE);
  expect(await startQuickSimulation('b1', CHOICE)).toEqual({ ok: false, failure: 'running' });
  assertWritable.mockRejectedValue(new Error('read-only'));
  await expect(startQuickSimulation('b1', CHOICE)).rejects.toThrow('read-only');
  expect(api).toHaveBeenCalledTimes(2);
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

it('reads the results and one of them from the API', async () => {
  answers([200, { run: null, rows: [] }], [200, { id: 'x1' }], [404, {}], [500, {}]);
  expect(await getSimulationResults('b1')).toEqual({ run: null, rows: [], bases: {} });
  expect(await getSimulationPrediction('b1', 'x1')).toEqual({ ok: true, prediction: { id: 'x1' } });
  expect(api.mock.calls[1][0]).toBe('http://api.test/api/simulations/b1/predictions/x1');
  expect(await getSimulationPrediction('b1', 'x2')).toEqual({ ok: false });
  await expect(getSimulationResults('b1')).rejects.toThrow('simulation results');
});

it('reads, saves and forgets customers through the API', async () => {
  const change = { personas: [], version: 'v1' };
  answers(
    [200, { limit: 10, groups: [] }],
    [200, { id: 'g1' }],
    [409, { code: 'changed' }],
    [200, {}],
  );
  expect(await getSimulationCustomers('b1')).toEqual({ limit: 10, groups: [] });
  expect(await saveSimulationCustomers('b1', 'g1', change)).toEqual({
    ok: true,
    group: { id: 'g1' },
  });
  expect(await saveSimulationCustomers('b1', 'g1', change)).toEqual({
    ok: false,
    failure: 'changed',
  });
  expect(await forgetSimulationCustomers('b1', 'g1')).toEqual({ ok: true });
  expect(api.mock.calls.slice(1).map(([url, init]) => [init.method, url])).toEqual([
    ['PUT', 'http://api.test/api/simulations/b1/customers/g1'],
    ['PUT', 'http://api.test/api/simulations/b1/customers/g1'],
    ['DELETE', 'http://api.test/api/simulations/b1/customers/g1'],
  ]);
});

it('changes no customers of a read-only workspace', async () => {
  assertWritable.mockRejectedValue(new Error('read-only'));
  await expect(
    saveSimulationCustomers('b1', 'g1', { personas: [], version: 'v' }),
  ).rejects.toThrow();
  await expect(forgetSimulationCustomers('b1', 'g1')).rejects.toThrow();
  expect(api).not.toHaveBeenCalled();
});

it('adds what each prompt is based on to the set-up, and shows it without when that fails', async () => {
  const body = {
    limit: 50,
    prompts: [
      { id: 'p1@TR', promptId: 'p1' },
      { id: 'p1@DE', promptId: 'p1' },
      { id: 'p2@', promptId: 'p2' },
    ],
  };
  answers([200, body], [200, body]);
  const basis = { asked: true, source: 'gsc', demand: { level: 'high', bars: 5 } };
  readBasis.mockResolvedValueOnce({ p1: basis });
  const read = await getSimulationSetup('b1');
  expect(read.ok && read.setup.prompts.map((p) => p.demand)).toEqual(['high', 'high', undefined]);
  expect(read.ok && read.setup.prompts.map((p) => p.basis)).toEqual([basis, basis, undefined]);
  readBasis.mockRejectedValueOnce(new Error('down'));
  expect(await getSimulationSetup('b1')).toMatchObject({ ok: true, setup: { limit: 50 } });
});

it('says the simulation is not open, whatever is asked, and reads no run', async () => {
  const closed = [403, { code: 'not_open', error: 'no' }] as [number, object];
  answers(closed, closed, closed, closed);
  const failure = { ok: false, failure: 'not_open' };
  expect(await getSimulationSetup('b1')).toEqual(failure);
  expect(await startSimulation('b1', CHOICE)).toEqual(failure);
  expect(await startQuickSimulation('b1', CHOICE)).toEqual(failure);
  await expect(getSimulationResults('b1')).rejects.toThrow('not_open');
  // createClient here has no `from`: a read would throw.
  open.mockResolvedValue(false);
  expect(await getSimulationRun('b1')).toBeNull();
});
