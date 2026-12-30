import { expect, it, vi } from 'vitest';
import { memoryDb } from './memory-db.test-util.js';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
const { PROMPT_LIMIT, readSetupScreen, saveSetup } = await import('./setup.js');

const BRAND = { id: 'b1', language: 'en' };
const prompt = (id, over = {}) => ({
  id,
  text: 'Which boots are warm?',
  platforms: ['chatgpt-web', 'chatgpt-shopping'],
  regions: ['TR'],
  tags: [],
  funnel_stage: null,
  topics: { id: 't1', name: 'Boots' },
  prompt_sets: { brand_id: 'b1' },
  is_active: true,
  ...over,
});
const db = (tables = {}, options) =>
  memoryDb(
    {
      prompts: [
        prompt('p1'),
        prompt('p2', { funnel_stage: 'learn', platforms: ['gemini-web'], topics: null }),
        prompt('off', { is_active: false }),
        prompt('theirs', { prompt_sets: { brand_id: 'b2' } }),
      ],
      ...tables,
    },
    options,
  );
const standing = (over) => ({
  prompt_id: 'p1',
  platform: 'chatgpt-web',
  answers: 7,
  named: 0,
  rival: true,
  ...over,
});

it('shows the active prompts, how each stands and no choice before the first', async () => {
  const screen = await readSetupScreen(BRAND, {
    db: db(
      {},
      {
        standing: [
          standing(),
          standing({ platform: 'gemini-web', named: 2 }),
          standing({ platform: 'grok-web', rival: false }),
          standing({ platform: 'chatgpt-shopping' }),
        ],
      },
    ),
  });
  expect(screen).toMatchObject({
    limit: PROMPT_LIMIT,
    platforms: ['chatgpt-web', 'gemini-web'],
    chosen: null,
    personas: [],
  });
  expect(screen.prompts.map((p) => [p.id, p.topic?.name, p.stage])).toEqual([
    ['p1', 'Boots', expect.stringMatching(/^(learn|compare|choose)$/)],
    ['p2', undefined, 'learn'],
  ]);
  expect(screen.prompts[0].standing).toEqual({
    'chatgpt-web': 'missed',
    'gemini-web': 'named',
    'grok-web': 'nobody',
  });
});

it('shows what was chosen, without a prompt that is no longer tracked', async () => {
  const screen = await readSetupScreen(BRAND, {
    db: db({
      simulation_settings: [{ brand_id: 'b1', platforms: ['gemini-web'], customers: 100 }],
      simulation_prompts: [
        { brand_id: 'b1', prompt_id: 'off' },
        { brand_id: 'b1', prompt_id: 'p2' },
      ],
      simulation_audiences: [
        { brand_id: 'b1', topic_id: null, personas: [{ name: 'Careful buyer' }] },
        { brand_id: 'b1', topic_id: 't1', personas: [] },
      ],
    }),
  });
  expect(screen.chosen).toEqual({ platforms: ['gemini-web'], customers: 100, prompts: ['p2'] });
  expect(screen).toMatchObject({ personas: ['Careful buyer'], ownTopics: ['t1'] });
});

it('saves a choice in place of the one before, and leaves other brands’ alone', async () => {
  const memory = db({
    simulation_settings: [{ brand_id: 'b1', platforms: ['gemini-web'], customers: 100 }],
    simulation_prompts: [
      { brand_id: 'b1', prompt_id: 'p2' },
      { brand_id: 'b2', prompt_id: 'theirs' },
    ],
  });
  await saveSetup(
    BRAND,
    { prompts: ['p1', 'p1'], platforms: ['chatgpt-web'], customers: 100 },
    { db: memory },
  );
  expect(memory.tables.simulation_settings).toEqual([
    { brand_id: 'b1', platforms: ['chatgpt-web'], customers: 100 },
  ]);
  expect(memory.tables.simulation_prompts.map((p) => p.prompt_id).sort()).toEqual(['p1', 'theirs']);
});

it.each([
  ["another brand's prompt", { prompts: ['p1', 'theirs'] }],
  ['a paused prompt', { prompts: ['off'] }],
  ['a platform the brand isn’t tracked on', { platforms: ['grok-web'] }],
  ['1,000 customers, which nobody has yet', { customers: 1000 }],
  ['shopping cards', { platforms: ['chatgpt-shopping'] }],
])('refuses %s and saves nothing', async (_, over) => {
  const memory = db();
  const choice = { prompts: ['p1'], platforms: ['chatgpt-web'], customers: 100, ...over };
  await expect(saveSetup(BRAND, choice, { db: memory })).rejects.toMatchObject({
    code: 'invalid',
    status: 400,
  });
  expect(memory.tables.simulation_settings).toBeUndefined();
  expect(memory.tables.simulation_prompts).toBeUndefined();
});
