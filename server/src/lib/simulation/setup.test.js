import { expect, it, vi } from 'vitest';
import { memoryDb } from './memory-db.test-util.js';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
const { PROMPT_LIMIT, readSetupScreen, saveSetup, withoutPersonas } = await import('./setup.js');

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
        done: { p1: '2026-12-20T10:00:00Z' },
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
  expect(screen.prompts.map((p) => p.done)).toEqual(['2026-12-20T10:00:00Z', null]);
  expect(screen.prompts[0].standing).toEqual({
    'chatgpt-web': 'missed',
    'gemini-web': 'named',
    'grok-web': 'nobody',
  });
});

it('shows what was chosen, without a prompt that is no longer tracked', async () => {
  const screen = await readSetupScreen(BRAND, {
    db: db({
      simulation_settings: [
        {
          brand_id: 'b1',
          platforms: ['gemini-web'],
          customers: 100,
          personas_off: ['a1:p1', 'gone:p1'],
        },
      ],
      simulation_prompts: [
        { brand_id: 'b1', prompt_id: 'off' },
        { brand_id: 'b1', prompt_id: 'p2' },
      ],
      simulation_audiences: [
        {
          id: 'a2',
          brand_id: 'b1',
          topic_id: 't1',
          topics: { id: 't1', name: 'Boots' },
          personas: [{ id: 'p1', name: 'Hiker' }],
        },
        {
          id: 'a1',
          brand_id: 'b1',
          topic_id: null,
          personas: [{ id: 'p1', name: 'Careful buyer' }],
        },
      ],
    }),
  });
  expect(screen.chosen).toEqual({
    platforms: ['gemini-web'],
    customers: 100,
    prompts: ['p2'],
    personasOff: ['a1:p1'],
  });
  expect(screen.personas).toEqual([
    { key: 'a1:p1', name: 'Careful buyer', description: '', topic: null },
    { key: 'a2:p1', name: 'Hiker', description: '', topic: { id: 't1', name: 'Boots' } },
  ]);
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
    { brand_id: 'b1', platforms: ['chatgpt-web'], customers: 100, personas_off: [] },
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

const boots = {
  id: 'a1',
  brand_id: 'b1',
  topic_id: 't1',
  personas: [{ id: 'x' }, { id: 'y' }],
};
const choice = { prompts: ['p1'], platforms: ['chatgpt-web'], customers: 100 };

it('keeps which personas are left out, but never all of a topic asked about', async () => {
  const memory = db({ simulation_audiences: [boots] });
  await saveSetup(BRAND, { ...choice, personasOff: ['a1:x', 'theirs:x'] }, { db: memory });
  expect(memory.tables.simulation_settings[0].personas_off).toEqual(['a1:x']);
  const none = { ...choice, personasOff: ['a1:x', 'a1:y'] };
  await expect(saveSetup(BRAND, none, { db: memory })).rejects.toMatchObject({ code: 'invalid' });
  // Another topic's may all be out: nobody asks about it.
  await saveSetup(BRAND, { ...none, prompts: ['p2'], platforms: ['gemini-web'] }, { db: memory });
  expect(memory.tables.simulation_settings[0].personas_off).toEqual(['a1:x', 'a1:y']);
});

it('leaves personas out of the reading, unless nobody would be left', () => {
  expect(withoutPersonas([boots], ['a1:x'])[0].personas).toEqual([{ id: 'y' }]);
  expect(withoutPersonas([boots], ['a1:x', 'a1:y'])[0].personas).toHaveLength(2);
  expect(withoutPersonas([boots])[0].personas).toHaveLength(2);
});
