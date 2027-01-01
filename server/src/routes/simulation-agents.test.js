import express from 'express';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const [seeBrand, openBrand, changeBrand, start, run, standing, screen, word, chosen, add, drop] =
  Array.from({ length: 11 }, () => vi.fn());
const [allowance, paused, list, one, whatIf] = Array.from({ length: 5 }, () => vi.fn());
vi.mock('../lib/simulation/gate.js', async () => {
  const { z } = await import('zod');
  return {
    seeBrand,
    openBrand,
    changeBrand,
    rowId: (req) => z.guid().parse(req.params.id),
    fail: (_req, res, error) => res.status(error.status ?? 500).json({ code: error.code }),
  };
});
vi.mock('../lib/simulation/allowance.js', () => ({ readAllowance: allowance }));
vi.mock('../lib/simulation/agents/behaviour-store.js', () => ({
  saveChosen: chosen,
  addBehaviour: add,
  deleteBehaviour: drop,
}));
vi.mock('../lib/simulation/agents/run.js', () => ({
  GOALS: ['find', 'buy', 'book', 'offer'],
  pausedUntil: paused,
  readAgentRun: standing,
  runAgents: run,
  startAgents: start,
}));
vi.mock('../lib/simulation/agents/results.js', () => ({
  readAgentResults: list,
  readAgentResult: one,
  whatIfAgents: whatIf,
}));
const page = vi.hoisted(() => ({ pagesOfTasks: vi.fn(), readAgentPage: vi.fn() }));
vi.mock('../lib/simulation/agents/page-results.js', () => page);
vi.mock('../lib/simulation/agents/setup.js', () => ({ readAgentSetup: screen }));
vi.mock('../lib/simulation/agents/tasks.js', () => ({
  MAX_TASK: 500,
  MOST_TASKS: 20,
  guessKind: ({ text }) => (text.startsWith('How') ? 'inform' : 'choose'),
  wordTasks: word,
}));
const { default: router } = await import('./simulation-agents.js');

const P1 = '11111111-1111-4111-8111-111111111111';
const BRAND = { id: 'b1' };
let server;
beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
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
  vi.stubEnv('SIMULATION_AGENTS_ENABLED', 'true');
  const open = async (req) => {
    req.orgId = 'o1';
    return BRAND;
  };
  openBrand.mockImplementation(open);
  changeBrand.mockImplementation(open);
  seeBrand.mockResolvedValue({ brand: BRAND });
  run.mockResolvedValue({});
});
const ask = async (method, path, body) => {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/b1/${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body && { body: JSON.stringify(body) }),
  });
  return [res.status, await res.json()];
};
const TASK = { kind: 'choose', text: 'Find boots.' };

it.each(['SIMULATION_ENABLED', 'SIMULATION_AGENTS_ENABLED'])(
  'is not there while %s is off',
  async (name) => {
    vi.stubEnv(name, '');
    expect((await ask('GET', 'setup'))[0]).toBe(404);
    expect(openBrand).not.toHaveBeenCalled();
  },
);

it('starts a run in the background', async () => {
  start.mockResolvedValue({ id: 'r1' });
  expect(await ask('POST', 'runs', { tasks: [{ ...TASK, promptId: P1, budget: 3000 }] })).toEqual([
    202,
    { runId: 'r1' },
  ]);
  expect(start).toHaveBeenCalledWith({
    orgId: 'o1',
    brand: BRAND,
    userId: 'u1',
    tasks: [{ ...TASK, promptId: P1, budget: 3000 }],
  });
  expect(run).toHaveBeenCalledWith({ id: 'r1' });
});

it.each([
  ['no task', []],
  ['too long a task', [{ ...TASK, text: 'x'.repeat(501) }]],
  ['too many', Array(21).fill(TASK)],
  ['an unknown kind', [{ ...TASK, kind: 'buy' }]],
  ['a country that is none', [{ ...TASK, country: 'Turkey' }]],
  ['no money', [{ ...TASK, budget: -1 }]],
])('refuses %s before anything is looked up', async (_what, tasks) => {
  expect(await ask('POST', 'runs', { tasks })).toMatchObject([400, { code: 'invalid' }]);
  expect(changeBrand).not.toHaveBeenCalled();
});

it('says why a run can’t start', async () => {
  start.mockRejectedValue(Object.assign(new Error('no'), { code: 'daily_limit', status: 429 }));
  expect(await ask('POST', 'runs', { tasks: [TASK] })).toEqual([429, { code: 'daily_limit' }]);
  expect(run).not.toHaveBeenCalled();
});

it('shows the set-up with what is left, and words prompts as tasks', async () => {
  screen.mockResolvedValue({ prompts: [] });
  allowance.mockResolvedValue({ left: 3 });
  paused.mockResolvedValue('2027-01-12');
  expect((await ask('GET', 'setup'))[1]).toEqual({
    prompts: [],
    allowance: { left: 3 },
    pausedUntil: '2027-01-12',
  });
  word.mockResolvedValue([{ promptId: P1 }]);
  expect((await ask('POST', 'tasks', { prompts: [P1] }))[1]).toEqual({ tasks: [{ promptId: P1 }] });
  expect(word).toHaveBeenCalledWith({ orgId: 'o1', brand: BRAND }, [P1]);
  expect((await ask('POST', 'tasks', { prompts: ['no-id'] }))[0]).toBe(400);
});

it('keeps the behaviours', async () => {
  add.mockResolvedValue({ id: 'n1' });
  const own = { name: 'Local', priorities: ['price'], decides: 'strict' };
  expect(await ask('POST', 'behaviours', own)).toEqual([201, { id: 'n1' }]);
  expect(add).toHaveBeenCalledWith({ brandId: 'b1', userId: 'u1' }, { ...own, wish: '' });
  expect((await ask('POST', 'behaviours', { ...own, priorities: ['luck'] }))[0]).toBe(400);
  expect((await ask('PUT', 'behaviours', { choose: ['first'], inform: ['short'] }))[0]).toBe(200);
  expect((await ask('DELETE', `behaviours/${P1}`))[0]).toBe(200);
  expect(drop).toHaveBeenCalledWith('b1', P1);
});

it('lets everyone who sees the brand follow the run', async () => {
  standing.mockResolvedValue(null);
  expect(await ask('GET', 'run')).toEqual([200, { run: null }]);
  expect(changeBrand).not.toHaveBeenCalled();
});

it('lets everyone who sees the brand read the results and try changes', async () => {
  list.mockResolvedValue(null);
  expect(await ask('GET', 'results')).toEqual([200, { results: null }]);
  await ask('GET', `results?run=${P1}`);
  expect(list).toHaveBeenLastCalledWith('b1', { runId: P1 });
  expect((await ask('GET', 'results?run=no-id'))[0]).toBe(400);
  one.mockResolvedValue({ id: P1 });
  expect(await ask('GET', `results/${P1}`)).toEqual([200, { id: P1 }]);
  whatIf.mockResolvedValue({ on: [] });
  await ask('GET', `results/${P1}/what-if?on=speed,found`);
  expect(whatIf).toHaveBeenCalledWith('b1', P1, ['speed', 'found']);
  await ask('GET', `results/${P1}/what-if`);
  expect(whatIf).toHaveBeenLastCalledWith('b1', P1, []);
  expect(changeBrand).not.toHaveBeenCalled();
});

it('says which pages a run was for, and reads one of them', async () => {
  const url = 'https://us.example/boots';
  list.mockResolvedValue({ runs: [], tasks: [{ id: P1 }] });
  page.pagesOfTasks.mockResolvedValue([{ url, tasks: 2 }]);
  expect((await ask('GET', 'results'))[1].results.pages).toEqual([{ url, tasks: 2 }]);
  page.readAgentPage.mockResolvedValue({ url });
  expect(await ask('GET', `page?url=${encodeURIComponent(url)}`)).toEqual([200, { url }]);
  expect(page.readAgentPage).toHaveBeenCalledWith('b1', url);
  expect((await ask('GET', 'page?url=boots'))[0]).toBe(400);
  expect((await ask('GET', 'page'))[0]).toBe(400);
});

it('guesses the kind of a task by its words', async () => {
  expect(await ask('GET', 'kind?text=How%20so')).toEqual([200, { kind: 'inform' }]);
  expect((await ask('GET', 'kind?text=%20'))[0]).toBe(400);
  expect((await ask('GET', 'kind'))[0]).toBe(400);
});
