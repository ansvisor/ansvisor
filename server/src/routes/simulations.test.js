import express from 'express';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const [assertBrandAccess, assertRole, getOrgPlan, start, run, readScreen, save, results, detail] =
  Array.from({ length: 9 }, () => vi.fn());
const check = vi.fn();
const allowance = vi.fn();
const assertNotUsedUp = vi.fn();
const assertOpen = vi.fn();
vi.mock('../lib/simulation/access.js', () => ({ assertOpen }));
vi.mock('../lib/simulation/allowance.js', () => ({
  readAllowance: allowance,
  assertNotUsedUp,
}));
const P1 = '11111111-1111-4111-8111-111111111111';
vi.mock('../lib/access.js', () => ({
  MANAGER_ROLES: ['admin', 'manager'],
  assertBrandAccess,
  assertRole,
}));
vi.mock('../lib/plan-guard.js', () => ({ getOrgPlan }));
const [readReader, saveReader] = Array.from({ length: 2 }, () => vi.fn());
vi.mock('../lib/simulation/reader.js', () => ({
  PROVIDERS: ['anthropic', 'openai', 'google', 'azure', 'openrouter'],
  readReader,
  saveReader,
}));
vi.mock('../lib/simulation/run.js', () => ({ startSimulation: start, runSimulation: run }));
vi.mock('../lib/simulation/setup.js', () => ({
  CUSTOMER_COUNTS: [100],
  PROMPT_LIMIT: 50,
  checkChoice: check,
  readSetupScreen: readScreen,
  saveSetup: save,
}));
const [download, saveTry, deleteTry] = Array.from({ length: 3 }, () => vi.fn());
vi.mock('../lib/simulation/compare.js', () => ({ readComparison: comparison }));
vi.mock('../lib/simulation/results.js', () => ({
  readResults: results,
  readPrediction: detail,
  readDownload: download,
}));
vi.mock('../lib/simulation/tries.js', () => ({ saveTry, deleteTry }));
const history = vi.fn();
const tried = vi.fn();
const comparison = vi.fn();
vi.mock('../lib/simulation/history.js', () => ({
  HISTORY_PAGE: 25,
  HISTORY_MOST: 100,
  readHistory: history,
  readTriedPrompts: tried,
}));
const whatIf = vi.fn();
const journey = vi.fn();
vi.mock('../lib/simulation/journey.js', () => ({ JOURNEY_MOST: 12, readJourney: journey }));
vi.mock('../lib/simulation/what-if.js', () => ({ readWhatIf: whatIf }));
const [readCustomers, saveCustomers, forgetCustomers] = Array.from({ length: 3 }, () => vi.fn());
vi.mock('../lib/simulation/personas.js', async () => {
  const { z } = await import('zod');
  return {
    MAX_PERSONAS: 10,
    personaBody: z.object({ name: z.string().min(1) }),
    readCustomers,
    saveCustomers,
    forgetCustomers,
  };
});
const [readTargetPage, writePagePrompts, writePrompts] = Array.from({ length: 3 }, () => vi.fn());
vi.mock('../lib/simulation/target-page.js', () => ({
  MAX_ABOUT: 600,
  MAX_TITLE: 60,
  PAGE_KINDS: ['product', 'category', 'page'],
  readTargetPage,
}));
vi.mock('../lib/simulation/page-prompts.js', () => ({
  PAGE_PROMPT_COUNTS: [10, 25, 100],
  writePagePrompts,
}));
vi.mock('../lib/prompt-writing.js', () => ({ writePrompts }));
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

it('starts a run on choices of its own once they are checked, and saves none', async () => {
  const choice = {
    prompts: [`${P1}@TR`],
    platforms: ['chatgpt-web'],
    customers: 100,
    personasOff: [],
  };
  const url = `http://127.0.0.1:${server.address().port}/b1/runs`;
  const send = (body) =>
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  check.mockResolvedValue(choice);
  expect((await send(choice)).status).toBe(202);
  expect(check).toHaveBeenCalledWith({ id: 'b1' }, choice);
  expect(start).toHaveBeenCalledWith({ orgId: 'o1', brandId: 'b1', userId: 'u1', choice });
  expect(save).not.toHaveBeenCalled();
  expect((await send({ ...choice, customers: 1000 })).status).toBe(400);
  expect(start).toHaveBeenCalledTimes(1);
});

it('takes ids written by hand, as the seed has them, and nothing that is no id', async () => {
  const seeded = '88888888-8888-8888-8888-888888888801';
  const get = async (path) =>
    (await fetch(`http://127.0.0.1:${server.address().port}/b1/${path}`)).status;
  history.mockResolvedValue({ rows: [] });
  journey.mockResolvedValue({});
  tried.mockResolvedValue([]);
  expect(await get(`history?topic=${seeded}`)).toBe(200);
  expect(await get(`journey?text=Which&prompt=${seeded}`)).toBe(200);
  expect(await get('history?topic=no-id')).toBe(400);
  // The list of prompts opens on the brand's own country.
  expect(await get('history/prompts')).toBe(200);
  expect(assertBrandAccess).toHaveBeenLastCalledWith('b1', 'u1', { columns: 'region' });
});

it('starts a run and answers at once', async () => {
  run.mockReturnValue(new Promise(() => {}));
  expect(await post()).toEqual([202, { runId: 'r1' }]);
  expect(start).toHaveBeenCalledWith({ orgId: 'o1', brandId: 'b1', userId: 'u1', choice: null });
});

it.each([
  ["another organization's brand", assertBrandAccess, { status: 403 }, 403],
  ['a person who may not', assertRole, { status: 403 }, 403],
  ['a plan that ended', getOrgPlan, { statusCode: 402 }, 402],
  ['a brand with a run under way', start, { status: 409, code: 'running' }, 409],
  ['more prompts than are left this month', start, { status: 403, code: 'limit' }, 403],
])('refuses %s', async (_, guard, error, status) => {
  guard.mockRejectedValue(refused(error));
  expect((await post())[0]).toBe(status);
  expect(run).not.toHaveBeenCalled();
});

it('reads the journey of the questions asked about, for whoever may see the brand', async () => {
  journey.mockResolvedValue({ steps: ['learn'] });
  const get = async (query) =>
    (await fetch(`http://127.0.0.1:${server.address().port}/b1/journey?${query}`)).status;
  expect(await get(`text=a&prompt=${PROMPT}&region=TR`)).toBe(200);
  expect(journey).toHaveBeenLastCalledWith(
    { id: 'b1' },
    { texts: ['a'], prompts: [PROMPT], region: 'TR' },
  );
  expect(await get('')).toBe(200);
  expect(journey).toHaveBeenLastCalledWith({ id: 'b1' }, { texts: [], prompts: [], region: '' });
  expect(assertRole).not.toHaveBeenCalled();
  expect(await get('prompt=x')).toBe(400);
  expect(await get(Array.from({ length: 13 }, () => 'text=a').join('&'))).toBe(400);
  assertBrandAccess.mockRejectedValue(refused({ status: 403 }));
  expect(await get('text=a')).toBe(403);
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
const choice = { prompts: [`${PROMPT}@TR`], platforms: ['chatgpt-web'], customers: 100 };

it('reads and saves the set-up of a brand the person may work on', async () => {
  readScreen.mockResolvedValue({ limit: 50 });
  allowance.mockResolvedValue({ limit: 100, used: 12, left: 88 });
  expect(await setup()).toEqual([
    200,
    { limit: 50, allowance: { limit: 100, used: 12, left: 88 } },
  ]);
  expect(allowance).toHaveBeenCalledWith('o1');
  expect(await setup(choice)).toEqual([200, { ok: true }]);
  expect(save).toHaveBeenCalledWith({ id: 'b1' }, { ...choice, personasOff: [] });
});

it.each([
  ['no prompt', { ...choice, prompts: [] }],
  ['more prompts than the limit', { ...choice, prompts: Array(51).fill(`${PROMPT}@TR`) }],
  ['no platform', { ...choice, platforms: [] }],
  ['another number of customers', { ...choice, customers: 1000 }],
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

it('gives everyone who sees the brand its simulated prompts, a page at a time', async () => {
  history.mockResolvedValue({ total: 0, topics: [], rows: [], next: null });
  expect((await get('history?search=boots&from=25'))[0]).toBe(200);
  expect(history).toHaveBeenCalledWith(
    { id: 'b1' },
    { search: 'boots', from: 25, limit: 25, topicId: null },
  );
  expect(assertRole).not.toHaveBeenCalled();
  tried.mockResolvedValue([]);
  expect(await get('history/prompts')).toEqual([200, []]);
  expect(tried).toHaveBeenCalledWith({ id: 'b1' });
  expect((await get('history?limit=5000'))[0]).toBe(400);
  expect((await get('history?topic=other'))[0]).toBe(400);
});

it('shows the results to everyone who may see the brand, whatever their role', async () => {
  assertRole.mockRejectedValue(refused({ status: 403 }));
  results.mockResolvedValue({ run: null, rows: [] });
  detail.mockResolvedValue({ id: PROMPT });
  expect(await get('results')).toEqual([200, { run: null, rows: [] }]);
  comparison.mockResolvedValue(null);
  expect(await get('results/before')).toEqual([200, null]);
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
  expect((await get('results/before'))[0]).toBe(403);
  expect((await get(`predictions/${PROMPT}`))[0]).toBe(403);
  expect(results).not.toHaveBeenCalled();
  expect(comparison).not.toHaveBeenCalled();
});

const customers = async (method, id = '', body) => {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/b1/customers${id}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  return [res.status, await res.json()];
};
const change = { personas: [{ name: 'Careful' }], version: 'v1' };

it("reads, saves and forgets a brand's customers", async () => {
  readCustomers.mockResolvedValue([]);
  saveCustomers.mockResolvedValue({ id: PROMPT });
  expect(await customers('GET')).toEqual([200, { limit: 10, groups: [] }]);
  expect(await customers('PUT', `/${PROMPT}`, change)).toEqual([200, { id: PROMPT }]);
  expect(saveCustomers).toHaveBeenCalledWith(expect.objectContaining({ id: 'b1' }), PROMPT, change);
  expect(await customers('DELETE', `/${PROMPT}`)).toEqual([200, { ok: true }]);
  expect(forgetCustomers).toHaveBeenCalledWith('b1', PROMPT);
});

it('refuses customers it cannot take, and a person who may not change them', async () => {
  expect((await customers('PUT', `/${PROMPT}`, { ...change, personas: [] }))[0]).toBe(400);
  expect((await customers('PUT', '/nonsense', change))[0]).toBe(404);
  expect((await customers('DELETE', '/nonsense'))[0]).toBe(404);
  assertRole.mockRejectedValue(refused({ status: 403 }));
  expect((await customers('GET'))[0]).toBe(403);
  expect((await customers('PUT', `/${PROMPT}`, change))[0]).toBe(403);
  expect((await customers('DELETE', `/${PROMPT}`))[0]).toBe(403);
  expect(saveCustomers).not.toHaveBeenCalled();
  expect(forgetCustomers).not.toHaveBeenCalled();
});

it('tries changed answers for everyone who may see the brand', async () => {
  assertRole.mockRejectedValue(refused({ status: 403 }));
  whatIf.mockResolvedValue({ after: null });
  const path = `predictions/${PROMPT}/what-if`;
  expect(await get(path)).toEqual([200, { after: null }]);
  expect(whatIf).toHaveBeenLastCalledWith({ id: 'b1' }, PROMPT, { on: [] });
  await get(`${path}?on=first&on=need%3Afit&price=49.9`);
  expect(whatIf).toHaveBeenLastCalledWith({ id: 'b1' }, PROMPT, {
    on: ['first', 'need:fit'],
    price: 49.9,
  });
  whatIf.mockClear();
  expect((await get(`${path}?price=-1`))[0]).toBe(400);
  expect((await get('predictions/nonsense/what-if'))[0]).toBe(404);
  assertBrandAccess.mockRejectedValue(refused({ status: 403 }));
  expect((await get(path))[0]).toBe(403);
  expect(whatIf).not.toHaveBeenCalled();
});

const send = async (method, path, body) => {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/b1/${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  return [res.status, await res.json()];
};

it('keeps and takes away a try for who may work on the brand', async () => {
  const path = `predictions/${PROMPT}/tries`;
  const made = { on: ['first'], price: null };
  saveTry.mockResolvedValue({ id: 't1' });
  expect(await send('POST', path, made)).toEqual([201, { id: 't1' }]);
  expect(saveTry).toHaveBeenCalledWith({ id: 'b1' }, PROMPT, made, { userId: 'u1' });
  expect(await send('DELETE', `tries/${PROMPT}`)).toEqual([200, { ok: true }]);
  expect(deleteTry).toHaveBeenCalledWith('b1', PROMPT);
  vi.clearAllMocks();
  expect((await send('POST', path, { on: 'first' }))[0]).toBe(400);
  expect((await send('DELETE', 'tries/nonsense'))[0]).toBe(404);
  assertRole.mockRejectedValue(refused({ status: 403 }));
  expect((await send('POST', path, made))[0]).toBe(403);
  expect((await send('DELETE', `tries/${PROMPT}`))[0]).toBe(403);
  expect(saveTry).not.toHaveBeenCalled();
  expect(deleteTry).not.toHaveBeenCalled();
});

it('gives a download in parts to everyone who may see the brand', async () => {
  assertRole.mockRejectedValue(refused({ status: 403 }));
  download.mockResolvedValue({ rows: [], next: null });
  expect(await get(`runs/${PROMPT}/download`)).toEqual([200, { rows: [], next: null }]);
  await get(`runs/${PROMPT}/download?from=25`);
  expect(download.mock.calls.map((c) => c.slice(1))).toEqual([
    [PROMPT, 0],
    [PROMPT, 25],
  ]);
  expect((await get(`runs/${PROMPT}/download?from=-1`))[0]).toBe(400);
  assertBrandAccess.mockRejectedValue(refused({ status: 403 }));
  expect((await get(`runs/${PROMPT}/download`))[0]).toBe(403);
  expect(download).toHaveBeenCalledTimes(2);
});

it('lets Admins alone choose the reading model', async () => {
  const choice = { own: true, provider: 'openai', model: 'openai/gpt-6.1-sol', monthlyUsd: 50 };
  const put = async (body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/b1/reader`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return [res.status, await res.json()];
  };
  assertRole.mockResolvedValue('manager');
  expect((await put(choice))[0]).toBe(403);
  expect(saveReader).not.toHaveBeenCalled();
  assertRole.mockResolvedValue('admin');
  expect((await put(choice))[0]).toBe(200);
  expect(saveReader).toHaveBeenCalledWith(
    { orgId: 'o1', userId: 'u1' },
    { ...choice, deployment: null },
  );
  expect((await put({ ...choice, monthlyUsd: 0 }))[0]).toBe(400);
  expect((await put({ ...choice, provider: 'other' }))[0]).toBe(400);
  saveReader.mockRejectedValue(refused({ code: 'own_key', status: 409 }));
  expect(await put(choice)).toEqual([409, expect.objectContaining({ code: 'own_key' })]);
});

/** What each route takes to get as far as its workspace. */
const VALID = {
  'PUT /:brandId/setup': { prompts: [`${P1}@TR`], platforms: ['x'], customers: 100 },
  'PUT /:brandId/reader': {
    own: true,
    provider: 'openai',
    model: 'openai/gpt-6.1-sol',
    monthlyUsd: 50,
  },
  'POST /:brandId/page': { url: 'acme.example/boots' },
  'POST /:brandId/page/prompts': {
    page: { url: 'https://acme.example/boots', title: 'Boots', kind: 'page' },
    count: 10,
  },
  'PUT /:brandId/customers/:id': { personas: [{ name: 'A' }], version: '1' },
  'POST /:brandId/predictions/:id/tries': { on: [], price: null },
};
/** Every route with what it answers; read off the router, so that one added later is held to it too. */
async function askAll() {
  const routes = router.stack.flatMap(({ route }) =>
    route ? Object.keys(route.methods).map((m) => [m.toUpperCase(), route.path]) : [],
  );
  expect(routes.length).toBeGreaterThan(15);
  const answers = [];
  for (const [method, path] of routes) {
    const url = path.replace(':brandId', 'b1').replace(':id', P1);
    const body = VALID[`${method} ${path}`];
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      ...(body && { body: JSON.stringify(body) }),
    });
    answers.push([`${method} ${path}`, res.status, (await res.json().catch(() => ({}))).code]);
  }
  return answers;
}

it('refuses every route where the workspace may not use the simulation', async () => {
  assertOpen.mockRejectedValue(refused({ code: 'not_open', status: 403 }));
  for (const [route, ...answer] of await askAll())
    expect([route, ...answer]).toEqual([route, 403, 'not_open']);
  expect(assertOpen).toHaveBeenCalledWith('o1');
  for (const done of [
    start,
    run,
    save,
    results,
    detail,
    download,
    history,
    journey,
    whatIf,
    saveTry,
  ])
    expect(done).not.toHaveBeenCalled();
});

it('starts and saves nothing once the prompts to try it are used, and keeps the results open', async () => {
  assertNotUsedUp.mockRejectedValue(refused({ code: 'used_up', status: 403 }));
  const stopped = (await askAll()).filter(([, , code]) => code === 'used_up');
  expect(stopped.map(([route]) => route).sort()).toEqual([
    'DELETE /:brandId/customers/:id',
    'POST /:brandId/runs',
    'PUT /:brandId/customers/:id',
    'PUT /:brandId/reader',
    'PUT /:brandId/setup',
  ]);
  expect(assertNotUsedUp).toHaveBeenCalledWith('o1');
  for (const done of [start, run, save]) expect(done).not.toHaveBeenCalled();
  for (const done of [results, detail, download, history, journey, whatIf, saveTry])
    expect(done).toHaveBeenCalled();
});

it('reads a page and finds prompts for it, for who may work on the brand', async () => {
  const send = async (path, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/b1/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return [res.status, await res.json()];
  };
  readTargetPage.mockResolvedValue({ title: 'Boots' });
  expect(await send('page', { url: 'acme.example/boots' })).toEqual([200, { title: 'Boots' }]);
  expect(readTargetPage).toHaveBeenCalledWith('b1', { url: 'acme.example/boots' });
  for (const body of [{}, { url: 'a', path: '/a' }, { productId: 'x' }])
    expect((await send('page', body))[0]).toBe(400);
  readTargetPage.mockRejectedValue(refused({ status: 400, code: 'other_site' }));
  expect(await send('page', { url: 'x.example' })).toEqual([
    400,
    { error: 'No', code: 'other_site' },
  ]);

  const page = { url: 'https://acme.example/boots', title: 'Boots', kind: 'category' };
  writePrompts.mockImplementation(async (ask, write) => (await write(7)).value);
  writePagePrompts.mockResolvedValue([{ text: 'Warm boots?' }]);
  expect(await send('page/prompts', { page, count: 10 })).toEqual([
    200,
    { prompts: [{ text: 'Warm boots?' }] },
  ]);
  // What is left of the month's allowance is the most that is written; no simulation is used.
  expect(writePrompts.mock.calls[0][0]).toMatchObject({ orgId: 'o1', prompts: 10 });
  expect(writePagePrompts.mock.calls[0][0]).toMatchObject({ count: 7, page });
  expect(assertNotUsedUp).not.toHaveBeenCalled();
  expect((await send('page/prompts', { page, count: 50 }))[0]).toBe(400);
  assertRole.mockRejectedValue(refused({ status: 403 }));
  expect((await send('page/prompts', { page, count: 10 }))[0]).toBe(403);
  expect((await send('page', { url: 'acme.example' }))[0]).toBe(403);
});
