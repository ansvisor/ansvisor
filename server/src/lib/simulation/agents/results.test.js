import { beforeEach, expect, it, vi } from 'vitest';
import { memoryDb } from '../memory-db.test-util.js';

vi.mock('../../../config/supabase.js', () => ({ default: {} }));
const { readAgentResult, readAgentResults, whatIfAgents } = await import('./results.js');
const { RULES_VERSION } = await import('./assumptions.js');
const { asResearch, makeTries, sumUp } = await import('./rules.js');
const { CHOOSE_BEHAVIOURS, INFORM_BEHAVIOURS } = await import('./behaviours.js');

const OWN = {
  id: 'b1',
  own: true,
  name: 'Us',
  type: 'own',
  url: 'https://us.example/boots',
  places: [2],
  facts: { fits: true, price: 20, speed: null, rating: 4 },
};
const RIVAL = {
  id: 'r1',
  name: 'Rival',
  type: 'rival',
  url: 'https://rival.example',
  places: [1, 1],
  facts: { fits: true, price: 30, speed: 2, rating: 4.5 },
};
const BEHAVIOURS = {
  choose: [
    ...CHOOSE_BEHAVIOURS.slice(0, 2),
    {
      id: 'o1',
      name: 'Gift',
      priorities: ['rating'],
      decides: 'compare',
      wish: true,
      wishText: 'Local',
    },
  ],
  inform: INFORM_BEHAVIOURS,
};
const TASK = {
  kind: 'choose',
  text: 'Find boots.',
  goal: 'buy',
  conditions: { budget: 50, days: 3 },
  place: '',
  country: 'DE',
};

const result = (id, over = {}) => {
  const { task = TASK, candidates = [OWN, RIVAL], run_id = 'run2', version = RULES_VERSION } = over;
  const seed = 7;
  const behaviours = BEHAVIOURS[task.kind];
  return {
    id,
    brand_id: 'b1',
    run_id,
    position: 0,
    prompt_id: 'p1',
    kind: task.kind,
    task,
    found: true,
    reason: null,
    research: { searches: [{ query: 'boots', results: [] }], candidates },
    outcome: sumUp(makeTries(asResearch({ task, candidates, behaviours, seed })), candidates),
    seed,
    simulation_agent_runs: {
      status: 'done',
      setup: { behaviours: BEHAVIOURS },
      rules_version: version,
      finished_at: '2027-01-02',
    },
    ...over.row,
  };
};
const run = (id, day, over) => ({
  id,
  brand_id: 'b1',
  status: 'done',
  tasks_total: 1,
  created_at: `2027-01-0${day}`,
  finished_at: `2027-01-0${day}`,
  ...over,
});
let db;
beforeEach(() => {
  db = memoryDb({
    simulation_agent_runs: [
      run('run1', 1),
      run('run2', 2),
      run('run3', 3, { status: 'failed' }),
      run('runx', 4, { brand_id: 'other' }),
    ],
    simulation_agent_results: [
      result('a'),
      result('none', {
        row: { position: 1, found: false, reason: 'no_offer', outcome: {}, research: {} },
      }),
      result('old', { run_id: 'run1', version: RULES_VERSION - 1 }),
      result('theirs', { row: { brand_id: 'other' } }),
    ],
  });
});

it('lists the tasks of the latest finished run, or of the one asked for', async () => {
  const { runs, run: shown, tasks } = await readAgentResults('b1', { db });
  expect(runs.map((r) => r.id)).toEqual(['run2', 'run1']);
  expect(shown.id).toBe('run2');
  expect(tasks.map((t) => [t.id, t.found, t.reason])).toEqual([
    ['a', true, null],
    ['none', false, 'no_offer'],
  ]);
  const [{ chosen, rival, tries, named }] = tasks;
  expect(tries).toBe(100);
  expect(chosen + rival.chosen).toBeLessThanOrEqual(100);
  expect(rival).toMatchObject({ name: 'Rival', type: 'rival' });
  expect(named).toBeNull();
  const old = await readAgentResults('b1', { db, runId: 'run1' });
  expect(old.tasks.map((t) => t.id)).toEqual(['old']);
});

it('has nothing before the first, and not another brand’s', async () => {
  expect(await readAgentResults('b2', { db })).toBeNull();
  for (const runId of ['runx', 'run3'])
    await expect(readAgentResults('b1', { db, runId })).rejects.toMatchObject({ status: 404 });
  await expect(readAgentResult('b1', 'theirs', { db })).rejects.toMatchObject({ status: 404 });
  await expect(whatIfAgents('b1', 'theirs', [], { db })).rejects.toMatchObject({ status: 404 });
});

it('shows one task: the companies, an example of each behaviour, what to change', async () => {
  const shown = await readAgentResult('b1', 'a', { db });
  expect(shown.task).toEqual({
    text: 'Find boots.',
    goal: 'buy',
    budget: 50,
    days: 3,
    place: null,
    country: 'DE',
    currency: 'EUR',
  });
  expect(shown.queries).toEqual(['boots']);
  expect(shown.companies[0]).toMatchObject({ id: 'b1', own: true, seen: true, state: null });
  expect(shown.behaviours[2]).toMatchObject({ name: 'Gift', wish: 'Local' });
  expect(Object.keys(shown.examples)).toEqual(['cheapest', 'fastest', 'o1']);
  // One that wants it fast drops a page that doesn't say how long it takes.
  expect(shown.outcome.steps.fastest.reached.b1[3]).toBe(0);
  const changes = shown.changes.map((c) => c.change);
  expect(changes).toContain('speed');
  expect(changes).not.toContain('price');
  // Its tries are the ones that were counted.
  expect((await whatIfAgents('b1', 'a', [], { db })).before.sums).toEqual(shown.outcome.chosen);
});

it('makes the tries again with what the brand would change, and with nothing else', async () => {
  // The competitor is too slow for the task: who checks the time has nobody yet.
  const slow = { ...RIVAL, facts: { ...RIVAL.facts, speed: 9 } };
  db.tables.simulation_agent_results = [result('a', { candidates: [OWN, slow] })];
  const tried = await whatIfAgents('b1', 'a', ['speed', 'price', 'luck'], { db });
  expect(tried.on).toEqual(['speed']);
  expect(tried.after.chosen).toBeGreaterThan(tried.before.chosen);
});

it('tries a price over the budget at it, and never suggests that', async () => {
  const dear = { ...OWN, facts: { ...OWN.facts, price: 60, speed: 2 } };
  db.tables.simulation_agent_results = [
    result('a', { candidates: [dear, RIVAL] }),
    result('fits', { row: { position: 1 } }),
  ];
  const shown = await readAgentResult('b1', 'a', { db });
  expect(shown.overBudget).toEqual({ price: 60, budget: 50 });
  expect(shown.changes.map((c) => c.change)).not.toContain('budget');
  const tried = await whatIfAgents('b1', 'a', ['budget'], { db });
  expect(tried.on).toEqual(['budget']);
  expect(tried.before.chosen).toBe(0);
  expect(tried.after.chosen).toBeGreaterThan(0);
  // A price within it has nothing to try.
  expect((await readAgentResult('b1', 'fits', { db })).overBudget).toBeNull();
  expect((await whatIfAgents('b1', 'fits', ['budget'], { db })).on).toEqual([]);
});

it('keeps the sums of older rules, without tries of today’s', async () => {
  const shown = await readAgentResult('b1', 'old', { db });
  expect(shown.outcome.tries).toBe(100);
  expect(shown).toMatchObject({ examples: null, changes: null });
  await expect(whatIfAgents('b1', 'old', [], { db })).rejects.toMatchObject({
    code: 'older',
    status: 409,
  });
});

it('says why a task has no result', async () => {
  expect(await readAgentResult('b1', 'none', { db })).toMatchObject({
    found: false,
    reason: 'no_offer',
    outcome: null,
    companies: [],
    changes: null,
  });
});

it('counts how often a question’s answer names the brand', async () => {
  const facts = { fits: true, short: true, name: 'part' };
  const candidates = [
    { ...OWN, facts },
    { ...RIVAL, facts },
  ];
  db.tables.simulation_agent_results = [
    result('q', { task: { kind: 'inform', text: 'How?', country: 'DE' }, candidates }),
  ];
  const { tasks } = await readAgentResults('b1', { db });
  expect(tasks[0].named).toBeGreaterThan(0);
  expect((await whatIfAgents('b1', 'q', ['name'], { db })).on).toEqual([]);
});
