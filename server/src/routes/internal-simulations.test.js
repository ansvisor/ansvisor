import express from 'express';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const demo = vi.hoisted(() => vi.fn());
vi.mock('../middleware/demo-brand.js', () => ({
  DEMO_BRAND: { code: 'demo_brand' },
  isDemoBrand: demo,
}));
// The simulation's own routes answer whom they were asked as.
const echo = vi.hoisted(() => async () => {
  const { Router } = await import('express');
  const router = Router();
  router.use((req, res) => res.json({ as: req.user.id, at: `${req.method} ${req.path}` }));
  return { default: router };
});
vi.mock('./simulations.js', echo);
vi.mock('./simulation-agents.js', echo);
const { default: router, internalSimulationAgents } = await import('./internal-simulations.js');

const MEMBER = '11111111-1111-4111-8111-111111111111';
const OWN = { authorization: 'Bearer secret', 'x-member-id': MEMBER };
let server;
beforeAll(async () => {
  const app = express();
  app.use((req, _res, next) => ((req.log = { error: vi.fn() }), next()));
  app.use('/api/internal/simulations', router);
  app.use('/api/internal/simulation-agents', internalSimulationAgents);
  server = await new Promise((ok) => {
    const listening = app.listen(0, () => ok(listening));
  });
});
afterAll(() => server.close());
beforeEach(() => {
  vi.stubEnv('CRON_SECRET', 'secret');
  demo.mockReset().mockResolvedValue(false);
});

const call = async (path, { method = 'GET', headers = OWN, side = 'simulations' } = {}) => {
  const url = `http://127.0.0.1:${server.address().port}/api/internal/${side}/${path}`;
  const res = await fetch(url, { method, headers });
  return [res.status, await res.json()];
};

it('reads and starts as the member, through the simulation’s own route', async () => {
  for (const what of ['setup', 'results', 'history?search=x', 'journey?text=a'])
    expect(await call(`b1/${what}`)).toEqual([
      200,
      { as: MEMBER, at: `GET /b1/${what.split('?')[0]}` },
    ]);
  expect(await call('b1/runs', { method: 'POST' })).toEqual([
    200,
    { as: MEMBER, at: 'POST /b1/runs' },
  ]);
});

it('takes no one without the secret or a member', async () => {
  for (const authorization of ['Bearer wrong', '', undefined]) {
    const headers = { 'x-member-id': MEMBER, ...(authorization && { authorization }) };
    expect((await call('b1/results', { headers }))[0]).toBe(401);
  }
  const headers = { authorization: 'Bearer secret', 'x-member-id': 'admin' };
  expect((await call('b1/results', { headers }))[0]).toBe(400);
  vi.stubEnv('CRON_SECRET', '');
  expect((await call('b1/results'))[0]).toBe(401);
});

it('opens nothing else, and starts nothing on a demo brand', async () => {
  for (const [method, path] of [
    ['PUT', 'b1/setup'],
    ['GET', 'b1/customers'],
    ['DELETE', 'b1/customers/c1'],
    ['GET', 'b1/runs/r1/download'],
    ['POST', 'b1/runs/r1'],
    ['POST', 'b1/predictions/p1/tries'],
    ['GET', 'b1/results/before'],
  ])
    expect((await call(path, { method }))[0], `${method} ${path}`).toBe(404);
  demo.mockResolvedValue(true);
  expect(await call('b1/runs', { method: 'POST' })).toEqual([402, { code: 'demo_brand' }]);
  expect((await call('b1/results'))[0]).toBe(200);
});

it('opens the AI agents’ reads and start alike, and none of their set-up', async () => {
  const side = 'simulation-agents';
  for (const path of ['setup', 'run', 'results', 'results/t1', 'results/t1/what-if'])
    expect(await call(`b1/${path}?on=price`, { side })).toEqual([
      200,
      { as: MEMBER, at: `GET /b1/${path}` },
    ]);
  for (const [method, path] of [
    ['POST', 'b1/tasks'],
    ['PUT', 'b1/behaviours'],
    ['POST', 'b1/behaviours'],
    ['DELETE', 'b1/behaviours/o1'],
    ['POST', 'b1/results/t1'],
    ['GET', 'b1/results/t1/other'],
  ])
    expect((await call(path, { method, side }))[0], `${method} ${path}`).toBe(404);
  expect((await call('b1/results', { side, headers: {} }))[0]).toBe(401);
  expect((await call('b1/runs', { side, method: 'POST' }))[0]).toBe(200);
  demo.mockResolvedValue(true);
  expect((await call('b1/runs', { side, method: 'POST' }))[0]).toBe(402);
});
