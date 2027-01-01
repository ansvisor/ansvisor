// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { McpAuthContext } from '@/lib/mcp-auth';
import type { AgentTask } from '@/lib/simulation/agents';

/** The AI agents over MCP: asked as the person, in words, and nothing starts unasked. */

vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: {} }));
const allowed = vi.hoisted(() => vi.fn());
vi.mock('./data', async (original) => ({
  ...(await original<typeof import('./data')>()),
  brandAllowed: allowed,
}));
const [writable, active, closed] = vi.hoisted(() => [vi.fn(), vi.fn(), vi.fn()]);
vi.mock('./demo-gate', async (original) => ({
  ...(await original<typeof import('./demo-gate')>()),
  assertBrandWritable: writable,
  blockedBrandCall: async () => null,
}));
vi.mock('./subscription-gate', async (original) => ({
  ...(await original<typeof import('./subscription-gate')>()),
  assertSubscriptionActive: active,
}));
vi.mock('@/lib/simulation/read-access', async (original) => ({
  ...(await original<typeof import('@/lib/simulation/read-access')>()),
  simulationClosedFor: closed,
}));
const bases = vi.hoisted(() => vi.fn());
vi.mock('@/lib/simulation/read-basis', () => ({ readPromptBasis: bases }));
const sim = await import('./simulation-agents');
const { createMcpServer } = await import('./server');

const BRAND = '22222222-2222-4222-8222-222222222222';
const P1 = '11111111-1111-4111-8111-111111111111';
const TASK = '33333333-3333-4333-8333-333333333333';
const auth: McpAuthContext = {
  userId: 'user-1',
  email: null,
  organizationId: 'org-1',
  apiKeyId: 'key-1',
  brandAccess: 'all',
  role: 'manager',
};
const company = (id: string, over: object) => ({
  id,
  own: false,
  name: id,
  type: 'company',
  url: `https://${id}.example`,
  seen: true,
  state: null,
  facts: {},
  ...over,
});
const result = {
  id: TASK,
  runId: 'r',
  promptId: P1,
  finishedAt: '2027-01-02T10:00:00Z',
  kind: 'choose',
  task: {
    text: 'Order boots',
    goal: 'buy',
    budget: 3000,
    days: null,
    place: null,
    country: 'DE',
    currency: 'EUR',
  },
  found: true,
  reason: null,
  queries: ['winter boots'],
  companies: [
    company('us', { own: true, type: 'own', facts: { fits: true, price: null } }),
    company('rival', { type: 'rival', facts: { fits: true, price: 2900 } }),
  ],
  own: 'us',
  behaviours: [
    { id: 'cheapest', name: null, priorities: ['price'], decides: 'compare', wish: null },
  ],
  outcome: {
    tries: 100,
    chosen: { us: 20, rival: 60 },
    nobody: 20,
    steps: {
      '*': { tries: 100, reached: { us: [90, 70, 30, 20], rival: [95, 90, 80, 60] }, loss: null },
      cheapest: { tries: 100, reached: { us: [90, 70, 30, 20] }, loss: null },
    },
    names: null,
  },
  examples: null,
  changes: [
    { change: 'price', more: 30, together: 30, effect: 'high' },
    { change: 'rating', more: 0, together: 0, effect: 'low' },
  ],
  overBudget: null,
};
const setup = (over: object = {}) => ({
  limit: 20,
  countries: [{ code: 'DE', currency: 'EUR' }],
  prompts: [{ id: P1, text: 'Best boots?' }],
  behaviours: { choose: ['cheapest'], inform: ['short'], own: [], most: 10 },
  run: null,
  allowance: { limit: 20, used: 15, left: 5, resetsAt: '2027-01-12T00:00:00Z' },
  pausedUntil: null,
  ...over,
});
const api = vi.fn();
let answers: Record<string, [number, unknown]>;
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('CRON_SECRET', 'secret');
  vi.stubEnv('SIMULATION_ENABLED', 'true');
  vi.stubEnv('SIMULATION_AGENTS_ENABLED', 'true');
  allowed.mockResolvedValue(true);
  closed.mockResolvedValue(null);
  bases.mockResolvedValue({ [P1]: { asked: false, source: 'agents', demand: 'none' } });
  answers = {
    setup: [200, setup()],
    run: [200, { run: null }],
    results: [200, { results: null }],
    [TASK]: [200, result],
    runs: [202, { runId: 'new' }],
  };
  api.mockImplementation(async (url: string) => {
    const [status, body] = answers[new URL(url).pathname.split('/').at(-1)!];
    return new Response(JSON.stringify(body), { status });
  });
  vi.stubGlobal('fetch', api);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const starts = () => api.mock.calls.filter(([, init]) => init.method === 'POST');

it('lists the tasks, asked through the agents’ own route as the person', async () => {
  const run = { id: 'r', finished_at: '2027-01-02', tasks_total: 2 };
  const row = { promptId: P1, kind: 'choose', tries: 100, chosen: 20, named: null, reason: null };
  answers.results = [
    200,
    {
      results: {
        runs: [run, { id: 'old', finished_at: '2027-01-01', tasks_total: 1 }],
        run,
        tasks: [
          { ...row, id: 'a', text: 'A', found: true, rival: null },
          {
            ...row,
            id: 'b',
            text: 'B',
            promptId: null,
            found: false,
            reason: 'no_offer',
            rival: null,
          },
        ],
      },
    },
  ];
  expect(await sim.getAgentResultsFor(auth, { brandId: BRAND })).toMatchObject({
    latest_run: null,
    results_of: { run_id: 'r' },
    other_runs: [{ run_id: 'old' }],
    tasks: [
      {
        task_id: 'a',
        chose_you: 20,
        basis: { asked_for: 'guess', source: 'agents', google_demand: 'no searches seen' },
      },
      // Written by hand: it came from no prompt.
      { task_id: 'b', basis: null, no_result: expect.stringContaining("wasn't counted") },
    ],
  });
  const [url, init] = api.mock.calls[0];
  expect(url).toContain(`/api/internal/simulation-agents/${BRAND}/run`);
  expect(init.headers).toMatchObject({ 'X-Member-Id': 'user-1', Authorization: 'Bearer secret' });
});

it('says that a run waits for its turn', async () => {
  const run = { id: 'n', status: 'running', error: null, tasks_total: 4, tasks_done: 1 };
  answers.run = [200, { run: { ...run, in_line: true, finished_at: null } }];
  const { latest_run } = (await sim.getAgentResultsFor(auth, { brandId: BRAND }))!;
  expect(latest_run).toMatchObject({ status: 'running', in_queue: true, tasks_done: 1 });
});

it('tells one task in words, what isn’t found apart from what is', async () => {
  const read = await sim.getAgentTaskFor(auth, { brandId: BRAND, taskId: TASK });
  expect(read).toMatchObject({
    basis: { asked_for: 'guess' },
    chosen: { you: 20, nobody: 20, others: [{ name: 'rival', tries: 60 }] },
    your_way: [{ lost_here: 10 }, { lost_here: 20 }, { lost_here: 40 }, { lost_here: 10 }],
    by_agent: [{ tries: 100, chose_you: 20 }],
    pages: [
      { name: 'You', not_found: expect.arrayContaining(['Price']) },
      { name: 'rival', says: { Price: '2900 EUR' } },
    ],
    suggestions: [{ change: 'price', do: 'Add: The price', likely_effect: 'high' }],
    also_missing_on_the_page: { what: [expect.any(String)] },
  });
  expect(read).not.toHaveProperty('what_if');
  expect(api).toHaveBeenCalledTimes(1);
});

it('says what no words on the page would change, and keeps the price apart from the advice', async () => {
  const [own, ...others] = result.companies;
  answers[TASK] = [
    200,
    {
      ...result,
      task: { ...result.task, budget: 22 },
      companies: [{ ...own, facts: { fits: true, price: 24 } }, ...others],
      changes: [],
      overBudget: { price: 24, budget: 22 },
    },
  ];
  const read = await sim.getAgentTaskFor(auth, { brandId: BRAND, taskId: TASK });
  expect(read).toMatchObject({
    conditions_not_met: ['Your price is 24 EUR, the budget is 22 EUR.'],
    suggestions: [],
    no_suggestions: 'Nothing you could write on your page would change this result.',
    price_over_budget: { price: 24, budget: 22, currency: 'EUR' },
  });
});

it('tries changes without starting anything, and says which were not open', async () => {
  const sums = { chosen: 20, named: null, sums: {}, nobody: 20 };
  answers['what-if'] = [200, { on: ['price'], before: sums, after: { ...sums, chosen: 50 } }];
  expect(
    await sim.getAgentTaskFor(auth, {
      brandId: BRAND,
      taskId: TASK,
      changes: ['price', 'rating'],
    }),
  ).toMatchObject({
    what_if: { changed: ['price'], not_open: ['rating'], now: { you: 20 }, then: { you: 50 } },
  });
  expect(starts()).toEqual([]);
});

it('finds nothing of a brand the person may not use, nor a task that isn’t there', async () => {
  answers[TASK] = [404, { code: 'not_found' }];
  expect(await sim.getAgentTaskFor(auth, { brandId: BRAND, taskId: TASK })).toBeNull();
  api.mockClear();
  allowed.mockResolvedValue(false);
  expect(await sim.getAgentResultsFor(auth, { brandId: BRAND })).toBeNull();
  expect(await sim.getAgentTaskFor(auth, { brandId: BRAND, taskId: TASK })).toBeNull();
  expect(await sim.runAgentsFor(auth, { brandId: BRAND, tasks: [] })).toBeNull();
  expect(api).not.toHaveBeenCalled();
});

const tasks: AgentTask[] = [{ promptId: P1, kind: 'choose', text: 'Order boots', budget: 3000 }];
const ask = { brandId: BRAND, tasks };
const code = async (now?: number) =>
  ((await sim.runAgentsFor(auth, ask, now)) as { confirmation_code: string }).confirmation_code;

it('starts nothing at first, then exactly the tasks the code is for', async () => {
  expect(await sim.runAgentsFor(auth, ask)).toMatchObject({
    started: false,
    uses: 1,
    this_month: { left: 5 },
    // Where it would search, though nobody named a country.
    tasks: [{ text: 'Order boots', country: 'DE' }],
    confirmation_code: expect.any(String),
  });
  const given = await code();
  for (const other of [
    { ...ask, tasks: [{ ...tasks[0], budget: 5000 }] },
    { ...ask, tasks: [...tasks, ...tasks] },
  ])
    expect(await sim.runAgentsFor(auth, { ...other, code: given })).toMatchObject({
      started: false,
      code_refused: expect.any(String),
    });
  expect(await sim.runAgentsFor({ ...auth, userId: 'u2' }, { ...ask, code: given })).toMatchObject({
    started: false,
  });
  expect(
    await sim.runAgentsFor(auth, { ...ask, code: given }, Date.now() + 16 * 60_000),
  ).toMatchObject({ started: false });
  expect(starts()).toEqual([]);
  expect(await sim.runAgentsFor(auth, { ...ask, code: given })).toMatchObject({
    started: true,
    run_id: 'new',
  });
  expect(JSON.parse(starts()[0][1].body)).toEqual({ tasks: [{ ...tasks[0], country: 'DE' }] });
});

it('gives no code for what could not start', async () => {
  const no = async (over: object, on: object = {}) => {
    answers.setup = [200, setup(on)];
    const said = await sim.runAgentsFor(auth, { ...ask, ...over });
    expect(said).not.toHaveProperty('confirmation_code');
    return said;
  };
  expect(await no({ tasks: [{ ...tasks[0], promptId: TASK }] })).toMatchObject({
    message: expect.stringContaining(TASK),
  });
  expect(await no({ tasks: [{ ...tasks[0], country: 'FR' }] })).toMatchObject({
    message: expect.stringContaining('It has: DE'),
  });
  await no({}, { limit: 0 });
  await no({}, { allowance: { limit: 20, used: 20, left: 0, resetsAt: '' } });
  await no({}, { run: { id: 'x', status: 'running' } });
  await expect(sim.runAgentsFor({ ...auth, role: 'analyst' }, ask)).rejects.toThrow();
});

it('says why a start was refused', async () => {
  const given = await code();
  answers.runs = [409, { code: 'search' }];
  expect(await sim.runAgentsFor(auth, { ...ask, code: given })).toEqual({
    started: false,
    message: expect.stringContaining('No web search'),
  });
});

const NAMES = ['get_ai_agent_results', 'get_ai_agent_task', 'run_ai_agents'];
async function listed() {
  const [client, server] = [new Client({ name: 't', version: '1' }), createMcpServer(auth)];
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(b), client.connect(a)]);
  return (await client.listTools()).tools.filter((tool) => NAMES.includes(tool.name));
}

it('are on the list only with both switches on, and in the guide', async () => {
  const tools = await listed();
  expect(tools.map((tool) => tool.name)).toEqual(NAMES);
  expect(tools.map((tool) => tool.annotations?.readOnlyHint)).toEqual([true, true, false]);
  for (const flag of ['SIMULATION_AGENTS_ENABLED', 'SIMULATION_ENABLED']) {
    vi.stubEnv('SIMULATION_ENABLED', 'true');
    vi.stubEnv('SIMULATION_AGENTS_ENABLED', 'true');
    vi.stubEnv(flag, '');
    expect(await listed(), flag).toEqual([]);
  }
  const guide = readFileSync(
    fileURLToPath(new URL('../../../../docs/guides/mcp-server.mdx', import.meta.url)),
    'utf8',
  );
  for (const name of NAMES) expect(guide).toContain(`| \`${name}\` |`);
  expect(guide).toContain('| `run_ai_agents` | no | no | yes |');
});

it('gives no code while too many tasks without a result keep new ones back', async () => {
  answers.setup = [200, setup({ pausedUntil: '2027-01-12T10:00:00Z' })];
  const asked = await sim.runAgentsFor(auth, {
    brandId: BRAND,
    tasks: [{ promptId: P1, kind: 'choose', text: 'Order boots' }],
  });
  expect(asked).toMatchObject({ started: false, message: expect.stringContaining('2027-01-12') });
  expect(asked).not.toHaveProperty('confirmation_code');
});
