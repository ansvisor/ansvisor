import { beforeEach, expect, it, vi } from 'vitest';
import { memoryDb } from '../memory-db.test-util.js';

vi.mock('../../../config/supabase.js', () => ({ default: {} }));
const { pagesOfTasks, readAgentPage } = await import('./page-results.js');
const { RULES_VERSION } = await import('./assumptions.js');
const { asResearch, makeTries, sumUp } = await import('./rules.js');
const { CHOOSE_BEHAVIOURS, INFORM_BEHAVIOURS } = await import('./behaviours.js');

const PAGE = 'https://us.example/boots';
const BEHAVIOURS = { choose: CHOOSE_BEHAVIOURS, inform: INFORM_BEHAVIOURS };
const own = (over) => ({
  id: 'b1',
  own: true,
  name: 'Us',
  type: 'own',
  url: PAGE,
  places: [3],
  facts: { fits: true, price: 30, speed: null, rating: null },
  ...over,
});
const rival = (name, over) => ({
  id: name,
  name,
  type: 'rival',
  url: `https://${name}.example`,
  places: [1, 1],
  facts: { fits: true, price: 20, speed: 2, rating: 4.5 },
  ...over,
});
const result = (
  id,
  prompt,
  candidates,
  { kind = 'choose', run = 'new', version, ...over } = {},
) => {
  const task = { kind, text: `Task ${id}`, goal: 'buy', conditions: { days: 3 }, place: '' };
  const research = { task, candidates, behaviours: BEHAVIOURS[kind], seed: 7 };
  return {
    id,
    brand_id: 'b1',
    run_id: run,
    prompt_id: prompt,
    kind,
    task,
    found: true,
    reason: null,
    research: { searches: [{ query: `search ${id}` }], candidates },
    outcome: sumUp(makeTries(asResearch(research)), candidates),
    seed: 7,
    simulation_agent_runs: {
      setup: { behaviours: BEHAVIOURS },
      rules_version: version ?? RULES_VERSION,
    },
    ...over,
  };
};
const run = (id, day, over) => ({
  id,
  brand_id: 'b1',
  status: 'done',
  created_at: `2027-01-0${day}`,
  ...over,
});
const target = (prompt_id, url = PAGE) => ({ prompt_id, url, created_at: '2027-01-01' });
let tables;
beforeEach(() => {
  tables = {
    simulation_agent_runs: [run('old', 1), run('new', 2), run('bad', 3, { status: 'failed' })],
    simulation_agent_results: [
      result('a', 'p1', [own(), rival('North')]),
      result('b', 'p2', [own(), rival('North'), rival('South', { places: [5] })]),
      result('q', 'p3', [own(), rival('Wiki', { type: 'guide' })], { kind: 'inform' }),
      result('else', 'p4', [own(), rival('North')]),
      result('hand', null, [own(), rival('North')]),
      result('a-old', 'p1', [own(), rival('East')], { run: 'old' }),
      result('only-old', 'p5', [own(), rival('East')], { run: 'old' }),
      result('failed', 'p6', [own(), rival('East')], { run: 'bad' }),
    ],
    prompt_target_urls: [
      target('p1'),
      target('p2', 'https://www.us.example/Boots/?utm=x'),
      target('p3'),
      target('p4', 'https://us.example/coats'),
      target('p5'),
      target('p6'),
    ],
  };
});
const read = (url = PAGE) => readAgentPage('b1', url, { db: memoryDb(tables) });

it('finds the pages a run was for, however their address is written', async () => {
  const tasks = ['p1', 'p2', 'p4', null].map((promptId) => ({ promptId }));
  expect(await pagesOfTasks(tasks, { db: memoryDb(tables) })).toEqual([{ url: PAGE, tasks: 2 }]);
  expect(await pagesOfTasks([{ promptId: null }], { db: memoryDb(tables) })).toEqual([]);
});

it('takes the latest result of each prompt of the page, and keeps questions out of the average', async () => {
  const page = await read();
  expect(page.tasks.map((t) => [t.id, t.runId]).sort()).toEqual([
    ['a', 'new'],
    ['b', 'new'],
    ['only-old', 'old'],
    ['q', 'new'],
  ]);
  expect(page.tasks[0]).not.toHaveProperty('goal');
  const buying = page.tasks.filter((t) => t.kind === 'choose');
  expect(page.buying).toBe(3);
  expect(page.average).toBe(Math.round(buying.reduce((s, t) => s + t.chosen, 0) / 3));
  expect(page.winner).toEqual({ name: 'North', tasks: 2 });
});

it('makes one suggestion of the same change, and says what all of them would come to', async () => {
  const { changes, rise, average } = await read();
  expect(rise.from).toBe(average);
  expect(rise.to).toBeGreaterThan(average);
  const returns = changes.find((c) => c.change === 'returns');
  expect(returns).toMatchObject({ url: PAGE, book: false, tasks: 3 });
  expect([...returns.promptIds].sort()).toEqual(['p1', 'p2', 'p5']);
  expect(new Set(changes.map((c) => `${c.change}${c.kind}`)).size).toBe(changes.length);
  expect(changes.find((c) => c.change === 'found')?.query ?? 'search').toMatch(/^search/);
});

it('names what a page lacks though writing it brings nothing, and which page that is', async () => {
  const other = 'https://www.us.example/p/boot';
  // Out for its speed, whatever its page says besides.
  const slow = own({ url: other, facts: { fits: true, price: 30, speed: 9, rating: null } });
  tables.simulation_agent_results = [result('a', 'p1', [slow, rival('North')])];
  const { changes, missing } = await read();
  expect(changes).toEqual([]);
  expect(missing.find((m) => m.change === 'rating')).toMatchObject({
    url: other,
    elsewhere: true,
    tasks: 1,
    promptIds: ['p1'],
  });
  expect(missing.some((m) => ['found', 'open', 'name'].includes(m.change))).toBe(false);
  expect(missing[0]).not.toHaveProperty('effect');
  const page = own({ url: `${PAGE}/?a=1` });
  tables.simulation_agent_results = [result('a', 'p1', [page, rival('North')])];
  const own1 = await read();
  expect([...own1.changes, ...own1.missing].some((m) => m.elsewhere)).toBe(false);
});

it('has no rise once a result is of older rules, and no average without a choice to make', async () => {
  tables.simulation_agent_results[0] = result('a', 'p1', [own(), rival('North')], {
    version: RULES_VERSION - 1,
  });
  expect((await read()).rise).toBeNull();
  tables.simulation_agent_results = [
    result('q', 'p3', [own(), rival('Wiki')], { kind: 'inform' }),
    result('none', 'p1', [], { found: false, reason: 'no_offer', outcome: {}, research: {} }),
  ];
  expect(await read()).toMatchObject({ buying: 0, average: null, rise: null, winner: null });
});

it('knows no page that is another brand’s or that no result is for', async () => {
  await expect(read('https://us.example/hats')).rejects.toMatchObject({ status: 404 });
  await expect(readAgentPage('b2', PAGE, { db: memoryDb(tables) })).rejects.toMatchObject({
    status: 404,
  });
});
