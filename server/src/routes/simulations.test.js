import express from 'express';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const [assertBrandAccess, assertRole, getOrgPlan, start, run, readScreen, save, results, detail] =
  Array.from({ length: 9 }, () => vi.fn());
vi.mock('../lib/access.js', () => ({
  MANAGER_ROLES: ['admin', 'manager'],
  assertBrandAccess,
  assertRole,
}));
vi.mock('../lib/plan-guard.js', () => ({ getOrgPlan }));
vi.mock('../lib/simulation/run.js', () => ({ startSimulation: start, runSimulation: run }));
vi.mock('../lib/simulation/setup.js', () => ({
  CUSTOMER_COUNTS: [10, 100, 1000],
  PROMPT_LIMIT: 50,
  readSetupScreen: readScreen,
  saveSetup: save,
}));
vi.mock('../lib/simulation/results.js', () => ({ readResults: results, readPrediction: detail }));
const { default: router } = await import('./simulations.js');

let server;
beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.user = { id: 'u1' };
    req.log = { error: vi.fn() };
    next();
  });
  app.use(router);
  server = await new Promise((done) => {
    const s = app.listen(0, '127.0.0.1', () => done(s));
  });
});
afterAll(() => server.close());
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('SIMULATION_ENABLED', 'true');
  assertBrandAccess.mockResolvedValue({ brand: { id: 'b1' }, orgId: 'o1' });
  start.mockResolvedValue({ id: 'r1' });
  run.mockResolvedValue({});
});
const post = async () => {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/b1/runs`, { method: 'POST' });
  return [res.status, await res.json()];
};
const refused = (over) => Object.assign(new Error('No'), over);

it('is not there while the feature is off', async () => {
  vi.stubEnv('SIMULATION_ENABLED', '');
  expect((await post())[0]).toBe(404);
  expect(assertBrandAccess).not.toHaveBeenCalled();
});

it('starts a run and answers at once', async () => {
  run.mockReturnValue(new Promise(() => {}));
  expect(await post()).toEqual([202, { runId: 'r1' }]);
  expect(start).toHaveBeenCalledWith({ brandId: 'b1', userId: 'u1' });
});

it.each([
  ["another organization's brand", assertBrandAccess, { status: 403 }, 403],
  ['a person who may not', assertRole, { status: 403 }, 403],
  ['a plan that ended', getOrgPlan, { statusCode: 402 }, 402],
  ['a brand with a run under way', start, { status: 409, code: 'running' }, 409],
])('refuses %s', async (_, guard, error, status) => {
  guard.mockRejectedValue(refused(error));
  expect((await post())[0]).toBe(status);
  expect(run).not.toHaveBeenCalled();
});

const PROMPT = '11111111-1111-4111-8111-111111111111';
const setup = async (body) => {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/b1/setup`, {
    method: body ? 'PUT' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  return [res.status, await res.json()];
};
const choice = { prompts: [PROMPT], platforms: ['chatgpt-web'], customers: 100 };

it('reads and saves the set-up of a brand the person may work on', async () => {
  readScreen.mockResolvedValue({ limit: 50 });
  expect(await setup()).toEqual([200, { limit: 50 }]);
  expect(await setup(choice)).toEqual([200, { ok: true }]);
  expect(save).toHaveBeenCalledWith({ id: 'b1' }, choice);
});

it.each([
  ['no prompt', { ...choice, prompts: [] }],
  ['more prompts than the limit', { ...choice, prompts: Array(51).fill(PROMPT) }],
  ['no platform', { ...choice, platforms: [] }],
  ['another number of customers', { ...choice, customers: 5000 }],
])('saves nothing with %s', async (_, body) => {
  expect(await setup(body)).toEqual([400, expect.objectContaining({ code: 'invalid' })]);
  expect(save).not.toHaveBeenCalled();
});

it("neither reads nor saves another organization's brand", async () => {
  assertBrandAccess.mockRejectedValue(refused({ status: 404 }));
  expect((await setup())[0]).toBe(404);
  expect((await setup(choice))[0]).toBe(404);
  expect(readScreen).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
});

const get = async (path) => {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/b1/${path}`);
  return [res.status, await res.json()];
};

it('shows the results to everyone who may see the brand, whatever their role', async () => {
  assertRole.mockRejectedValue(refused({ status: 403 }));
  results.mockResolvedValue({ run: null, rows: [] });
  detail.mockResolvedValue({ id: PROMPT });
  expect(await get('results')).toEqual([200, { run: null, rows: [] }]);
  expect(await get(`predictions/${PROMPT}`)).toEqual([200, { id: PROMPT }]);
  expect(detail).toHaveBeenCalledWith({ id: 'b1' }, PROMPT);
});

it("shows neither another organization's results nor a prediction that isn't the brand's", async () => {
  detail.mockResolvedValue(null);
  expect((await get(`predictions/${PROMPT}`))[0]).toBe(404);
  expect((await get('predictions/nonsense'))[0]).toBe(404);
  expect(detail).toHaveBeenCalledTimes(1);
  assertBrandAccess.mockRejectedValue(refused({ status: 403 }));
  expect((await get('results'))[0]).toBe(403);
  expect((await get(`predictions/${PROMPT}`))[0]).toBe(403);
  expect(results).not.toHaveBeenCalled();
});
