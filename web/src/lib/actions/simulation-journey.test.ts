// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';

type Call = [string, ...unknown[]];
const db = vi.hoisted(() => ({
  tables: {} as Record<string, unknown[]>,
  reads: [] as { table: string; calls: Call[] }[],
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) => {
      const calls: Call[] = [];
      db.reads.push({ table, calls });
      const answer = () => {
        const next = db.tables[table]?.shift() as unknown;
        return next instanceof Error
          ? { data: null, error: { message: next.message } }
          : { data: next === undefined ? [] : next, error: null };
      };
      const query: unknown = new Proxy(
        {},
        {
          get: (_, key: string) =>
            key === 'then'
              ? (ok: (v: unknown) => void) => ok(answer())
              : (...args: unknown[]) => (calls.push([key, ...args]), query),
        },
      );
      return query;
    },
  }),
}));
const enabled = vi.hoisted(() => vi.fn());
vi.mock('@/lib/simulation/flag', () => ({ simulationEnabled: enabled }));
const side = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/simulation', () => ({ getSimulationJourney: side }));
const open = vi.hoisted(() => vi.fn(async () => true));
vi.mock('@/lib/simulation/read-access', () => ({
  NOT_OPEN: { code: 'not_open', message: 'not open' },
  simulationOpen: open,
}));
const { getJourney, getJourneyPrompts } = await import('./simulation-journey');

const BRAND = '22222222-2222-4222-8222-222222222222';
const PROMPT = '11111111-1111-4111-8111-111111111111';
const answer = (prompt_id: string, mention_count: number) => ({
  prompt_id,
  platform: 'chatgpt-web',
  mention_count,
  citation_count: 0,
  competitor_mentions: [],
  citations: [],
});
beforeEach(() => {
  vi.resetAllMocks();
  enabled.mockReturnValue(true);
  open.mockResolvedValue(true);
  side.mockResolvedValue({
    steps: ['learn'],
    results: { q1: { stage: 'bofu', share: 40, rival: null } },
    averages: [],
  });
  db.reads = [];
  db.tables = {
    prompts: [
      { id: PROMPT, text: 'Best shoes?', topics: { id: 't1', name: 'Shoes' } },
      [{ id: 'q1', text: 'which last longest', is_active: true, funnel_stage: 'choose' }],
    ],
    prompt_demand: [{ paa: { questions: [{ question: 'Are they vegan?' }] } }],
    prompt_results: [
      [{ ...answer(PROMPT, 0), follow_up_questions: ['Which last longest?'] }],
      [answer(PROMPT, 1), answer('q1', 0)],
    ],
  };
});

it('puts tracked questions in their own stage and asks for the step of the others', async () => {
  const journey = await getJourney(BRAND, `${PROMPT}@TR`);
  expect(side).toHaveBeenCalledWith(BRAND, ['Are they vegan?'], ['q1'], 'TR');
  expect(journey).toMatchObject({
    topic: { id: 't1', name: 'Shoes' },
    standing: { answers: 1, present: 1 },
    questions: [
      { text: 'Are they vegan?', step: 'learn', prompt: null, standing: null, result: null },
      {
        text: 'Which last longest?',
        step: 'choose',
        prompt: { id: 'q1', active: true },
        standing: { answers: 1, present: 0 },
        result: { share: 40 },
      },
    ],
    behind: null,
    tooFew: true,
  });
  for (const { table, calls } of db.reads) {
    const key = table === 'prompts' ? 'prompt_sets.brand_id' : 'brand_id';
    expect(calls, table).toContainEqual(['eq', key, BRAND]);
    if (table === 'prompt_results') expect(calls).toContainEqual(['or', 'region.eq."TR"']);
  }
});

it('has no questions where neither source has one, and asks nothing more', async () => {
  db.tables.prompt_demand = [null as never];
  db.tables.prompt_results = [[], []];
  expect((await getJourney(BRAND, `${PROMPT}@TR`))?.questions).toEqual([]);
  expect(side).not.toHaveBeenCalled();
});

it('reads nothing when it is off, and tells a failed read', async () => {
  enabled.mockReturnValue(false);
  expect(await getJourney(BRAND, `${PROMPT}@TR`)).toBeNull();
  expect(await getJourneyPrompts(BRAND)).toEqual([]);
  expect(db.reads).toEqual([]);
  enabled.mockReturnValue(true);
  open.mockResolvedValue(true);
  side.mockRejectedValue(new Error('down'));
  await expect(getJourney(BRAND, `${PROMPT}@TR`)).rejects.toThrow('down');
  db.tables.prompts = [null as never];
  expect(await getJourney(BRAND, `${PROMPT}@TR`)).toBeNull();
});

it('lists the tracked prompts by topic, those without one last', async () => {
  db.tables.prompts = [
    [
      { id: 'a', text: 'A', regions: null, topics: null },
      { id: 'c', text: 'C', regions: ['US'], topics: { id: 't1', name: 'Shoes' } },
      { id: 'b', text: 'B', regions: [], topics: { id: 't1', name: 'Shoes' } },
    ],
  ];
  expect((await getJourneyPrompts(BRAND)).map((p) => p.id)).toEqual(['b@', 'c@US', 'a@']);
  const read = db.reads.find((r) => r.table === 'prompts')!;
  expect(read.calls).toContainEqual(['eq', 'prompt_sets.brand_id', BRAND]);
});

it('has a prompt once for each country, the brand’s own first', async () => {
  db.tables.brands = [{ region: 'TR' }];
  db.tables.prompts = [
    [
      { id: 'a', text: 'A', regions: ['DE', 'TR'], topics: null },
      { id: 'b', text: 'B', regions: null, topics: null },
    ],
  ];
  expect((await getJourneyPrompts(BRAND)).map((p) => [p.id, p.regions])).toEqual([
    ['a@TR', ['TR']],
    ['a@DE', ['DE']],
    ['b@', []],
  ]);
});

it('reads a brand and a prompt whose ids were written by hand', async () => {
  const seeded = (digit: string) => `${digit.repeat(8)}-3333-3333-3333-333333333333`;
  const journey = await getJourney(seeded('3'), `${seeded('8')}@TR`);
  expect(journey?.topic).toEqual({ id: 't1', name: 'Shoes' });
  db.tables.prompts = [[{ id: 'a', text: 'A', regions: null, topics: null }]];
  expect(await getJourneyPrompts(seeded('3'))).toHaveLength(1);
});

it('reads nothing where the simulation is not open', async () => {
  open.mockResolvedValue(false);
  expect(await getJourneyPrompts(BRAND)).toEqual([]);
  expect(await getJourney(BRAND, `${PROMPT}@TR`)).toBeNull();
  expect(db.reads).toEqual([]);
  expect(side).not.toHaveBeenCalled();
});
