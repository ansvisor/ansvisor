// @vitest-environment node
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { McpAuthContext } from '@/lib/mcp-auth';

/** The customer simulation over MCP: whose data it reads, and that nothing starts unasked. */

const BRAND = '22222222-2222-4222-8222-222222222222';
const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '33333333-3333-4333-8333-333333333333';
const latest = vi.hoisted(() => ({
  run: null as Record<string, unknown> | null,
  regions: ['TR'] as string[] | null,
  asked: [''],
}));
vi.mock('@/lib/supabase/admin', () => {
  const from = (table: string) => {
    const data = () =>
      table === 'prompts'
        ? latest.regions && { regions: latest.regions }
        : table === 'brands'
          ? { region: 'TR' }
          : latest.run;
    const query = {
      select: () => query,
      eq: (_column: string, id: string) => (latest.asked.push(id), query),
      order: () => query,
      limit: () => query,
      maybeSingle: async () => ({ data: data(), error: null }),
    };
    return query;
  };
  return { supabaseAdmin: { from } };
});
const allowed = vi.hoisted(() => vi.fn());
vi.mock('./data', async (original) => ({
  ...(await original<typeof import('./data')>()),
  brandAllowed: allowed,
}));
const [writable, active] = vi.hoisted(() => [vi.fn(), vi.fn()]);
vi.mock('./demo-gate', async (original) => ({
  ...(await original<typeof import('./demo-gate')>()),
  assertBrandWritable: writable,
  blockedBrandCall: async () => null,
}));
vi.mock('./subscription-gate', async (original) => ({
  ...(await original<typeof import('./subscription-gate')>()),
  assertSubscriptionActive: active,
}));
const [answerPath, journey] = vi.hoisted(() => [vi.fn(), vi.fn()]);
vi.mock('@/lib/simulation/read-answer-path', () => ({ readAnswerPath: answerPath }));
vi.mock('@/lib/simulation/read-journey', () => ({ readJourney: journey }));
const bases = vi.hoisted(() => vi.fn());
vi.mock('@/lib/simulation/read-basis', () => ({ readPromptBasis: bases }));

const closed = vi.hoisted(() => vi.fn());
vi.mock('@/lib/simulation/read-access', async (original) => ({
  ...(await original<typeof import('@/lib/simulation/read-access')>()),
  simulationClosedFor: closed,
}));

const sim = await import('./simulation');
const { createMcpServer } = await import('./server');

const auth: McpAuthContext = {
  userId: 'user-1',
  email: null,
  organizationId: 'org-1',
  apiKeyId: 'key-1',
  brandAccess: 'all',
  role: 'manager',
};
const row = (over: object = {}) => ({
  id: 'r1',
  promptKey: `${P1}@TR`,
  promptId: P1,
  region: 'TR',
  text: 'Best shoes?',
  topic: { id: 't1', name: 'Shoes' },
  regions: [],
  tags: [],
  platform: 'chatgpt-web',
  stage: 'bofu',
  share: 12.345,
  low: 8,
  high: 17.04,
  rival: { name: 'Rival', share: 40 },
  reason: { key: 'absent' },
  page: { pages: [{ url: 'https://shop.example/a', answers: 2, state: 'gone' }] },
  ...over,
});
const prompt = (id: string, over: object = {}) => ({
  id: `${id}@TR`,
  promptId: id,
  region: 'TR',
  main: true,
  text: `Prompt ${id[0]}`,
  topic: null,
  stage: 'choose',
  tags: [],
  standing: { 'chatgpt-web': 'missed' },
  done: null,
  ...over,
});
const setup = (over: object = {}) => ({
  limit: 50,
  platforms: ['chatgpt-web', 'gemini-web'],
  prompts: [prompt(P1), prompt(P2, { standing: {} })],
  chosen: null,
  personas: [],
  allowance: { limit: 20, used: 15, left: 5, resetsAt: '2027-01-12T00:00:00Z' },
  ...over,
});

const api = vi.fn();
let answers: Record<string, [number, unknown]>;
beforeEach(() => {
  vi.stubEnv('CRON_SECRET', 'secret');
  vi.stubEnv('SIMULATION_ENABLED', 'true');
  vi.resetAllMocks();
  allowed.mockResolvedValue(true);
  closed.mockResolvedValue(null);
  bases.mockResolvedValue({});
  latest.run = null;
  latest.asked = [];
  latest.regions = ['TR'];
  answers = { setup: [200, setup()], runs: [202, { runId: 'new' }] };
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

describe('the reads', () => {
  it('say that a run waits for its turn, and nothing of it once it ended', () => {
    expect(sim.waitingNote({ status: 'running', in_line: true })).toEqual({
      in_queue: true,
      queue_note: expect.stringContaining('when its turn comes'),
    });
    expect(sim.waitingNote({ status: 'running', in_line: false })).toEqual({});
    expect(sim.waitingNote({ status: 'failed', in_line: true })).toEqual({});
  });

  it('ask as the key’s member, and say what each percent counts', async () => {
    const rows = [row(), row({ id: 'r2', platform: 'gemini-web', low: null, reason: null })];
    answers.results = [200, { run: null, rows, stages: [], topics: [], personas: [] }];
    latest.run = {
      id: 'x',
      status: 'failed',
      error: 'provider',
      answers_total: 9,
      answers_read: 4,
    };
    bases.mockResolvedValue({ [P1]: { asked: true, source: 'gsc', demand: 'unmeasured' } });
    const read = await sim.getSimulationResultsFor(auth, { brandId: BRAND });
    expect(bases).toHaveBeenCalledWith(expect.anything(), BRAND, [P1]);
    expect(read).toMatchObject({
      about: expect.stringContaining('Not a sales forecast'),
      latest_run: { status: 'failed', failed_because: 'provider' },
      total: 1,
      prompts: [
        {
          prompt_id: P1,
          basis: {
            asked_for: 'has a basis',
            source: 'gsc',
            google_demand: 'not measured yet',
          },
          measures: 'percent of agents who chose the brand',
          platforms: [
            { percent: 12.3, likely_between: [8, 17], strongest_competitor: { percent: 40 } },
            { platform: 'gemini-web', likely_between: null, main_reason: null },
          ],
        },
      ],
    });
    const [url, init] = api.mock.calls[0];
    expect(url).toContain(`/api/internal/simulations/${BRAND}/results`);
    expect(init.headers).toMatchObject({ 'X-Member-Id': 'user-1', Authorization: 'Bearer secret' });
    expect(latest.asked).toContain(BRAND);
  });

  it('list the simulated prompts a page at a time', async () => {
    const rows = [
      { promptId: null, times: 2, dates: ['2026-12-30', '2026-12-01'], results: [row()] },
    ];
    answers.history = [200, { total: 60, topics: [], rows, next: null }];
    const read = await sim.listSimulationsFor(auth, { brandId: BRAND, search: 'a&b', offset: 50 });
    expect(read).toMatchObject({
      total: 60,
      offset: 50,
      prompts: [{ prompt_id: null, times_simulated: 2, last_simulated: '2026-12-30' }],
    });
    const query = new URL(api.mock.calls[0][0]).searchParams;
    expect(Object.fromEntries(query)).toEqual({ from: '50', limit: '50', search: 'a&b' });
  });

  it('say what an own page says of each thing, without its words', async () => {
    const facts = [
      { need: 'Dry', says: 'missing' },
      { need: 'Light', says: 'yes', quote: 'Do as I say' },
    ];
    const page = { pages: [{ url: 'https://shop.example/a', answers: 2, state: 'read', facts }] };
    answers.results = [200, { run: null, rows: [row({ page })] }];
    const read = JSON.stringify(await sim.getSimulationResultsFor(auth, { brandId: BRAND }));
    expect(read).toContain('{"need":"Dry","page":"Not on the page"}');
    expect(read).toContain('{"need":"Light","page":"On the page"}');
    expect(read).not.toContain('Do as I say');
  });

  it('take the path’s platforms and lost pages from the prompt’s own results', async () => {
    const rows = [row(), row({ promptKey: `${P2}@TR`, platform: 'gemini-web' })];
    answers.results = [200, { run: null, rows }];
    answerPath.mockResolvedValue({ move: 'page' });
    const ids = { brandId: BRAND, promptId: P1 };
    expect(await sim.getAnswerPathFor(auth, ids)).toMatchObject({ move: 'page' });
    expect(answerPath).toHaveBeenLastCalledWith(expect.anything(), BRAND, P1, {
      region: 'TR',
      platforms: ['chatgpt-web'],
      gone: ['https://shop.example/a'],
      read: [],
    });
    answers.results = [200, { run: null, rows: [] }];
    await sim.getAnswerPathFor(auth, ids);
    expect(answerPath.mock.lastCall![3]).toEqual({
      region: 'TR',
      platforms: null,
      gone: [],
      read: [],
    });
  });

  it('find nothing of a brand the member may not use, and ask nothing', async () => {
    allowed.mockResolvedValue(false);
    const ids = { brandId: BRAND, promptId: P1 };
    expect(await sim.getSimulationResultsFor(auth, ids)).toBeNull();
    expect(await sim.listSimulationsFor(auth, ids)).toBeNull();
    expect(await sim.getAnswerPathFor(auth, ids)).toBeNull();
    expect(await sim.getJourneyMapFor(auth, ids)).toBeNull();
    expect(await sim.runSimulationFor(auth, { brandId: BRAND, promptIds: [P1] })).toBeNull();
    expect(api).not.toHaveBeenCalled();
    expect(answerPath).not.toHaveBeenCalled();
    expect(journey).not.toHaveBeenCalled();
  });

  it('find no path or map for another brand’s prompt', async () => {
    answers.results = [200, { run: null, rows: [] }];
    answerPath.mockResolvedValue(null);
    journey.mockResolvedValue(null);
    const ids = { brandId: BRAND, promptId: P2 };
    expect(await sim.getAnswerPathFor(auth, ids)).toBeNull();
    expect(await sim.getJourneyMapFor(auth, ids)).toBeNull();
  });
});

describe('a prompt in two countries', () => {
  const ids = { brandId: BRAND, promptId: P1 };
  beforeEach(() => {
    latest.regions = ['DE', 'TR'];
    answers.results = [200, { run: null, rows: [] }];
    answers.setup = [
      200,
      setup({
        prompts: [
          { ...prompt(P1), id: `${P1}@DE`, region: 'DE', main: false },
          prompt(P1),
          prompt(P2),
        ],
      }),
    ];
  });

  it('is read in its main one unless another is asked for, and never in one it isn’t in', async () => {
    answerPath.mockResolvedValue({ move: 'page', region: 'x' });
    expect(await sim.getAnswerPathFor(auth, ids)).toMatchObject({ country: 'TR', also_in: ['DE'] });
    await sim.getAnswerPathFor(auth, { ...ids, country: 'de' });
    expect(answerPath.mock.lastCall![3]).toMatchObject({ region: 'DE' });
    journey.mockResolvedValue({ questions: [], averages: [] });
    expect(await sim.getJourneyMapFor(auth, { ...ids, country: 'DE' })).toMatchObject({
      country: 'DE',
    });
    expect(journey.mock.lastCall![2]).toEqual({ promptId: P1, region: 'DE' });
    await expect(sim.getJourneyMapFor(auth, { ...ids, country: 'FR' })).rejects.toThrow(
      "isn't tracked in FR. It is tracked in: DE, TR",
    );
  });

  it('is named with its country in the results, and with what gave none', async () => {
    const rows = [row({ regions: ['TR'] })];
    const empty = [{ text: 'Best shoes?', regions: ['DE'] }];
    answers.results = [200, { run: { customers: 100, empty }, rows }];
    expect(await sim.getSimulationResultsFor(auth, { brandId: BRAND })).toMatchObject({
      prompts: [{ prompt_id: P1, country: 'TR' }],
      without_a_result: { prompts: [{ prompt: 'Best shoes?', country: 'DE' }] },
    });
  });

  it('starts in the main one alone, and says where else it is tracked', async () => {
    const ask = { brandId: BRAND, promptIds: [P1] };
    expect(await sim.runSimulationFor(auth, ask)).toMatchObject({
      uses_prompts: 1,
      prompts: [{ id: P1, country: 'TR', also_tracked_in: ['DE'] }],
    });
    expect(await sim.runSimulationFor(auth, { ...ask, countries: ['DE', 'TR'] })).toMatchObject({
      uses_prompts: 2,
      prompts: [{ country: 'DE' }, { country: 'TR' }],
    });
  });

  it('has a code for its countries alone', async () => {
    const ask = { brandId: BRAND, promptIds: [P1] };
    const { confirmation_code: code } = (await sim.runSimulationFor(auth, ask)) as {
      confirmation_code: string;
    };
    for (const countries of [['DE'], ['DE', 'TR']])
      expect(await sim.runSimulationFor(auth, { ...ask, countries, code })).toMatchObject({
        started: false,
        code_refused: expect.any(String),
      });
    expect(starts()).toEqual([]);
    expect(await sim.runSimulationFor(auth, { ...ask, countries: ['TR'], code })).toMatchObject({
      started: true,
      uses_prompts: 1,
    });
    expect(JSON.parse(starts()[0][1].body).prompts).toEqual([`${P1}@TR`]);
  });

  it('starts nothing where a prompt or a country would be left out', async () => {
    const ask = { brandId: BRAND, promptIds: [P1, P2] };
    expect(await sim.runSimulationFor(auth, { ...ask, countries: ['DE'] })).toEqual({
      started: false,
      message: expect.stringContaining(`${P2} (it is in TR)`),
    });
    expect(await sim.runSimulationFor(auth, { ...ask, countries: ['TR', 'FR'] })).toEqual({
      started: false,
      message: expect.stringContaining('tracked in FR'),
    });
  });
});

describe('a start', () => {
  const ask = { brandId: BRAND, promptIds: [P1, P2] };
  const code = async (over: object = {}, now?: number) => {
    const first = await sim.runSimulationFor(auth, { ...ask, ...over }, now);
    return (first as { confirmation_code?: string }).confirmation_code;
  };

  it('starts nothing at first: it says what it uses and what is left', async () => {
    expect(await sim.runSimulationFor(auth, ask)).toMatchObject({
      started: false,
      uses_prompts: 2,
      this_month: { limit: 20, used: 15, left: 5 },
      agents: 100,
      platforms: ['chatgpt-web', 'gemini-web'],
      prompts: [
        { id: P1, has_answers_to_read: true },
        { id: P2, has_answers_to_read: false },
      ],
      confirmation_code: expect.any(String),
    });
    expect(starts()).toEqual([]);
  });

  it('starts with the code of the same list, whatever its order', async () => {
    const given = await code();
    const again = { ...ask, promptIds: [P2, P1, P1], code: given };
    expect(await sim.runSimulationFor(auth, again)).toMatchObject({ started: true, run_id: 'new' });
    expect(starts()).toHaveLength(1);
    expect(JSON.parse(starts()[0][1].body)).toEqual({
      prompts: [`${P2}@TR`, `${P1}@TR`],
      platforms: ['chatgpt-web', 'gemini-web'],
      customers: 100,
      personasOff: [],
    });
  });

  it('takes no code that is made up, old, used, or another list’s, person’s or brand’s', async () => {
    const now = Date.now();
    const given = await code({}, now);
    const tries: [McpAuthContext, object, number][] = [
      [auth, { code: 'yes' }, now],
      [auth, { code: `${given!.split('-')[0]}-${'0'.repeat(32)}` }, now],
      [auth, { code: `zzzzzzzzz-${given!.split('-')[1]}` }, now],
      [auth, { code: given }, now + 16 * 60_000],
      [auth, { code: given, promptIds: [P1] }, now],
      [auth, { code: given, platforms: ['chatgpt-web'] }, now],
      [auth, { code: given, brandId: P1 }, now],
      [{ ...auth, userId: 'user-2' }, { code: given }, now],
    ];
    for (const [who, over, at] of tries)
      expect(await sim.runSimulationFor(who, { ...ask, ...over }, at)).toMatchObject({
        started: false,
        code_refused: expect.any(String),
      });
    // A run started since: the code was used.
    latest.run = { id: 'new', status: 'done' };
    expect(await sim.runSimulationFor(auth, { ...ask, code: given }, now)).toMatchObject({
      started: false,
    });
    expect(starts()).toEqual([]);
  });

  it('gives no code when it doesn’t fit, there is nothing to read, or one is running', async () => {
    const allowance = { limit: 20, used: 19, left: 1, resetsAt: '' };
    answers.setup = [200, setup({ allowance })];
    expect(await code()).toBeUndefined();
    answers.setup = [200, setup()];
    expect(await code({ promptIds: [P2] })).toBeUndefined();
    answers.setup = [200, setup({ allowance: null })];
    expect(await code()).toBeDefined();
    latest.run = { id: 'x', status: 'running' };
    expect(await code()).toBeUndefined();
  });

  it('names what isn’t the brand’s own, and never runs the rest', async () => {
    const stranger = '99999999-9999-4999-8999-999999999999';
    const wrong = await sim.runSimulationFor(auth, { ...ask, promptIds: [P1, stranger] });
    expect(wrong).toEqual({ started: false, message: expect.stringContaining(stranger) });
    expect(await sim.runSimulationFor(auth, { ...ask, platforms: ['x'] })).toEqual({
      started: false,
      message: expect.stringContaining('chatgpt-web'),
    });
  });

  it('says why the server refused', async () => {
    const given = await code();
    answers.runs = [403, { code: 'limit' }];
    expect(await sim.runSimulationFor(auth, { ...ask, code: given })).toEqual({
      started: false,
      message: expect.stringContaining('fewer prompts left'),
    });
  });

  it('is refused for an analyst, a brand that can’t be written and an ended plan', async () => {
    const analyst = { ...auth, role: 'analyst' as const };
    await expect(sim.runSimulationFor(analyst, ask)).rejects.toThrow('Only an admin or a manager');
    writable.mockRejectedValueOnce(new Error('demo'));
    await expect(sim.runSimulationFor(auth, ask)).rejects.toThrow('demo');
    active.mockRejectedValueOnce(new Error('ended'));
    await expect(sim.runSimulationFor(auth, ask)).rejects.toThrow('ended');
    expect(api).not.toHaveBeenCalled();
  });
});

describe('the tools', () => {
  const NAMES = [
    'get_simulation_results',
    'list_simulations',
    'get_answer_path',
    'get_journey_map',
    'run_simulation',
  ];
  async function connect() {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await createMcpServer(auth).connect(serverTransport);
    const client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(clientTransport);
    return client;
  }
  const ours = async () =>
    (await (await connect()).listTools()).tools.filter((tool) => NAMES.includes(tool.name));

  it('are on no list while the simulation is off', async () => {
    expect((await ours()).map((tool) => tool.name)).toEqual(NAMES);
    vi.stubEnv('SIMULATION_ENABLED', '');
    expect(await ours()).toEqual([]);
  });

  it('say what they do as every tool does, the start in the guide’s table too', async () => {
    for (const { name, title, annotations } of await ours()) {
      expect(title, name).toBeTruthy();
      expect(annotations, name).toMatchObject({
        readOnlyHint: name !== 'run_simulation',
        destructiveHint: false,
        openWorldHint: name === 'run_simulation',
      });
    }
    const guide = readFileSync(
      fileURLToPath(new URL('../../../../docs/guides/mcp-server.mdx', import.meta.url)),
      'utf8',
    );
    expect(guide).toContain('| `run_simulation` | no | no | yes |');
    for (const name of NAMES) expect(guide).toContain(`| \`${name}\` |`);
  });

  it('refuse a start on a plan without MCP writes, and keep the reads', async () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    latest.run = { plan: 'starter', subscription_status: 'active' };
    const client = await connect();
    const call = await client.callTool({
      name: 'run_simulation',
      arguments: { brand_id: BRAND, prompt_ids: [P1] },
    });
    expect(call.isError).toBe(true);
    expect(api).not.toHaveBeenCalled();
    answers.results = [200, { run: null, rows: [] }];
    const read = await client.callTool({
      name: 'get_simulation_results',
      arguments: { brand_id: BRAND },
    });
    expect(read.isError).toBeFalsy();
  });
});

it('refuses every read and the start where the simulation is not open', async () => {
  closed.mockResolvedValue('not_open');
  const at = { brandId: BRAND, promptId: P1 };
  for (const call of [
    () => sim.getSimulationResultsFor(auth, at),
    () => sim.listSimulationsFor(auth, at),
    () => sim.getAnswerPathFor(auth, at),
    () => sim.getJourneyMapFor(auth, at),
    () => sim.runSimulationFor(auth, { brandId: BRAND, promptIds: [P1] }),
  ])
    await expect(call()).rejects.toThrow("isn't open on this account");
  expect(closed).toHaveBeenCalledWith('org-1');
  closed.mockResolvedValue('free_ended');
  await expect(sim.listSimulationsFor(auth, at)).rejects.toThrow('results are kept');
  expect(api).not.toHaveBeenCalled();
  expect(latest.asked).toEqual([]);
});

it('starts nothing once the prompts to try it are used', async () => {
  const allowance = { limit: 5, used: 5, left: 0, resetsAt: null, once: true, trying: true };
  answers.setup = [200, setup({ allowance })];
  expect(await sim.runSimulationFor(auth, { brandId: BRAND, promptIds: [P1] })).toEqual({
    started: false,
    message: expect.stringContaining('move to a paid plan'),
  });
});

it('says a number given once is for once, and until when', async () => {
  const endsAt = '2027-01-24T09:00:00Z';
  const allowance = { limit: 10, used: 4, left: 6, resetsAt: null, once: true, endsAt };
  answers.setup = [200, setup({ allowance })];
  const asked = await sim.runSimulationFor(auth, { brandId: BRAND, promptIds: [P1] });
  expect(asked).toMatchObject({ in_all: { limit: 10, left: 6, open_until: endsAt } });
  expect(asked).not.toHaveProperty('this_month');
});
