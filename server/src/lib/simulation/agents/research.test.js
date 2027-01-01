import { describe, expect, it, vi } from 'vitest';
import { memoryDb } from '../memory-db.test-util.js';

vi.mock('../../../config/supabase.js', () => ({ default: {} }));
vi.mock('../../logger.js', () => {
  const logger = { warn: vi.fn(), error: vi.fn(), info: vi.fn() };
  return { logger, default: logger };
});
const { MOST_PAGES, researchTasks } = await import('./research.js');
const { makeTries, sumUp } = await import('./rules.js');
const { CHOOSE_BEHAVIOURS } = await import('./behaviours.js');
const { AgentStop } = await import('./stop.js');
const { ReaderStop } = await import('../reader-stop.js');

const BRAND = { id: 'us', brandName: 'Us', domains: ['us.example'] };
const RIVAL = { id: 'r1', name: 'Rival', domain: 'rival.example' };
const TASK = { kind: 'choose', text: 'Find boots.', country: 'TR', language: 'tr' };
const hit = (url) => ({ title: 'T', url });
const SHOP = { fits: true, price: 2000, rating: 4 };
const reading = (asks, { kind = 'offer', company = 'A Shop', facts = SHOP } = {}) => ({
  reading: { kind, company, tasks: asks.map(() => ({ facts, quotes: {} })) },
  usage: { inputTokens: 1 },
  modelId: 'm',
});

/** One research: `results` by search, `pages` and `kinds` by address where not the usual. */
function setUp({ results, states = {}, readings = {}, db = memoryDb({}) }) {
  const deps = {
    db,
    write: vi.fn(async () => results.map((_, i) => `q${i}`)),
    search: vi.fn(async (queries) =>
      queries.map((query, i) => ({ query, results: results[i]?.map(hit) ?? null })),
    ),
    open: vi.fn(
      async (urls) =>
        new Map(urls.map((url) => [url, { state: states[url] ?? 'read', text: url }])),
    ),
    read: vi.fn(async (page, asks) => reading(asks, readings[page.text])),
    onUsage: vi.fn(),
    now: Date.parse('2027-01-01T10:00:00Z'),
  };
  const run = (tasks = [TASK]) =>
    researchTasks({ brand: BRAND, competitors: [RIVAL], tasks }, deps);
  return { deps, run, db };
}
const A = 'https://a.example/boot';
const US = 'https://www.us.example/boot';

describe('researchTasks', () => {
  it('finds the own brand and its competitors by their sites, with their places', async () => {
    const { run } = setUp({
      results: [
        [A, US, 'https://shop.rival.example/x'],
        [US, A],
      ],
    });
    const [{ found, research }] = await run();
    expect(found).toBe(true);
    expect(research.candidates.map((c) => [c.id, c.type, c.name, c.places])).toEqual([
      ['us', 'own', 'Us', [2, 1]],
      ['a.example', 'company', 'A Shop', [1, 2]],
      ['r1', 'rival', 'Rival', [3]],
    ]);
  });

  it('opens one page a site, the highest, and ten at most', async () => {
    const many = Array.from({ length: 14 }, (_, i) => `https://s${i}.example/`);
    const { run, deps } = setUp({
      results: [
        ['https://a.example/low', ...many],
        [A, US],
      ],
    });
    await run();
    const [urls] = deps.open.mock.calls[0];
    expect(urls).toHaveLength(MOST_PAGES);
    expect(urls[0]).toBe(US);
    expect(urls.filter((url) => url.includes('a.example'))).toHaveLength(1);
  });

  it('says the own brand was not found when no search has it', async () => {
    const [{ research }] = await setUp({ results: [[A]] }).run();
    const own = research.candidates.find((c) => c.own);
    expect(own).toMatchObject({ id: 'us', places: [], facts: {} });
    const tries = makeTries({
      ...research,
      kind: 'choose',
      behaviours: CHOOSE_BEHAVIOURS,
      seed: 1,
    });
    expect(sumUp(tries, research.candidates).chosen.us).toBe(0);
  });

  it('lets nobody choose a blog or a list, and gives no result with nothing else', async () => {
    const blog = 'https://blog.example/best-boots';
    const { run } = setUp({ results: [[blog]], readings: { [blog]: { kind: 'guide' } } });
    expect(await run()).toMatchObject([{ found: false, reason: 'no_offer' }]);
    const [{ found, research }] = await run([{ ...TASK, kind: 'inform' }]);
    expect(found).toBe(true);
    expect(research.candidates.find((c) => c.id === 'blog.example').type).toBe('guide');
  });

  it('says why there is no result', async () => {
    expect(await setUp({ results: [null, null] }).run()).toMatchObject([
      { found: false, reason: 'no_results' },
    ]);
    const facts = { fits: false };
    const { run } = setUp({ results: [[A]], readings: { [A]: { facts } } });
    expect(await run([{ ...TASK, kind: 'inform' }])).toMatchObject([{ reason: 'no_answer' }]);
  });

  it('keeps a page that couldn’t be opened only for the own brand and its competitors', async () => {
    const rival = 'https://rival.example/';
    const { run } = setUp({
      results: [[A, US, rival, 'https://b.example/']],
      states: { [A]: 'unread', [US]: 'closed', [rival]: 'unread' },
    });
    const [{ research }] = await run();
    expect(research.candidates.map((c) => [c.id, c.closed, c.state])).toEqual([
      ['us', true, 'closed'],
      ['r1', true, 'unread'],
      ['b.example', undefined, undefined],
    ]);
  });

  it('reads a page once for all its tasks, and not again that day for the same ones', async () => {
    const { run, deps, db } = setUp({ results: [[A, US]] });
    const other = { ...TASK, text: 'Find sandals.' };
    await run([TASK, other, { ...TASK }]);
    expect(deps.read).toHaveBeenCalledTimes(2);
    expect(deps.read.mock.calls[0][1].map((a) => a.text)).toEqual(['Find boots.', 'Find sandals.']);
    expect(db.tables.simulation_agent_pages[0]).toMatchObject({
      brand_id: 'us',
      day: '2027-01-01',
      kind: 'offer',
    });
    expect(JSON.stringify(db.tables.simulation_agent_pages)).not.toContain('"text"');

    const [again] = await run([TASK]);
    expect(deps.read).toHaveBeenCalledTimes(2);
    expect(deps.open.mock.lastCall[0]).toEqual([]);
    expect(again.found).toBe(true);
  });

  it('reads it again the next day', async () => {
    const { run, deps } = setUp({ results: [[A]] });
    await run();
    deps.now += 24 * 60 * 60_000;
    await run();
    expect(deps.read).toHaveBeenCalledTimes(2);
  });

  it('asks for the price in the country’s money, and for nothing to choose by in a question', async () => {
    const { run, deps } = setUp({ results: [[A]] });
    await run([{ ...TASK, place: 'Izmir', wishes: [{ id: 'b', text: 'w' }] }]);
    expect(deps.read.mock.lastCall[1][0]).toEqual({
      kind: 'choose',
      text: 'Find boots.',
      currency: 'TRY',
      place: 'Izmir',
      wishes: [{ id: 'b', text: 'w' }],
    });
    await run([{ ...TASK, kind: 'inform' }]);
    expect(deps.read.mock.lastCall[1][0]).toEqual({
      kind: 'inform',
      text: 'Find boots.',
      brands: [
        { id: 'us', names: ['Us'] },
        { id: 'r1', names: ['Rival'] },
      ],
    });
  });

  it('keeps a competitor that is only named on another’s page', async () => {
    const facts = { fits: true, brands: { r1: 'recommended' } };
    const { run } = setUp({ results: [[A]], readings: { [A]: { kind: 'guide', facts } } });
    const [{ research }] = await run([{ ...TASK, kind: 'inform' }]);
    expect(research.candidates.map((c) => [c.id, c.type, c.places.length])).toEqual([
      ['us', 'own', 0],
      ['a.example', 'guide', 1],
      ['r1', 'rival', 0],
    ]);
  });

  it('goes on without one page, and stops when the model doesn’t answer at all', async () => {
    const urls = Array.from({ length: 8 }, (_, i) => `https://s${i}.example/`);
    const one = setUp({ results: [urls] });
    one.deps.read.mockRejectedValueOnce(new Error('down'));
    expect((await one.run())[0].found).toBe(true);
    const all = setUp({ results: [urls] });
    all.deps.read.mockRejectedValue(new Error('down'));
    await expect(all.run()).rejects.toThrow(AgentStop);
  });

  it('stops when the model fails on the few pages there are, instead of finding no offer', async () => {
    const { run, deps } = setUp({ results: [[A, US]] });
    deps.read.mockRejectedValue(new Error('down'));
    await expect(run()).rejects.toMatchObject({ code: 'provider' });
  });

  it('stops when the workspace’s own key fails', async () => {
    const { run, deps } = setUp({ results: [[A]] });
    deps.read.mockRejectedValue(new ReaderStop('spending_limit'));
    await expect(run()).rejects.toMatchObject({ code: 'spending_limit' });
    deps.write.mockRejectedValue(new ReaderStop('own_key'));
    await expect(run()).rejects.toMatchObject({ code: 'own_key' });
  });
});
