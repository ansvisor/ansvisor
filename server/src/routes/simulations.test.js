import express from 'express';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const [assertBrandAccess, assertRole, getOrgPlan, start, run] = Array.from({ length: 5 }, () =>
  vi.fn(),
);
vi.mock('../lib/access.js', () => ({
  MANAGER_ROLES: ['admin', 'manager'],
  assertBrandAccess,
  assertRole,
}));
vi.mock('../lib/plan-guard.js', () => ({ getOrgPlan }));
vi.mock('../lib/simulation/run.js', () => ({ startSimulation: start, runSimulation: run }));
const { default: router } = await import('./simulations.js');

let server;
beforeAll(async () => {
  const app = express();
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
