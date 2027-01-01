import { expect, it, vi } from 'vitest';
import { memoryDb } from '../memory-db.test-util.js';

vi.mock('../../../config/supabase.js', () => ({ default: {} }));
vi.mock('../../logger.js', () => {
  const logger = { warn: vi.fn(), error: vi.fn(), info: vi.fn() };
  return { logger, default: logger };
});
const { readAgentSetup } = await import('./setup.js');

it('shows the brand’s prompts with their kind and when agents last did them', async () => {
  const prompt = (id, funnel_stage, over) => ({
    id,
    text: `Question ${id}?`,
    funnel_stage,
    topics: { id: 't1', name: 'Boots' },
    is_active: true,
    prompt_sets: { brand_id: 'b1' },
    ...over,
  });
  const result = (prompt_id, day, over) => ({
    id: `${prompt_id}-${day}`,
    brand_id: 'b1',
    prompt_id,
    found: true,
    created_at: `2027-01-0${day}`,
    simulation_agent_runs: { status: 'done' },
    ...over,
  });
  const db = memoryDb({
    prompts: [
      prompt('p1', 'choose'),
      prompt('p2', 'learn', { regions: ['DE', 'US-NY'] }),
      prompt('p3', 'choose', { is_active: false }),
    ],
    simulation_agent_results: [
      result('p1', 1),
      result('p1', 2),
      result('p1', 3, { found: false }),
      result('p2', 1, { simulation_agent_runs: { status: 'failed' } }),
    ],
  });
  const screen = await readAgentSetup({ id: 'b1', language: 'en', region: 'US-CA' }, { db });
  expect(screen.prompts.map((p) => [p.id, p.kind, p.done])).toEqual([
    ['p1', 'choose', '2027-01-02'],
    ['p2', 'inform', null],
  ]);
  expect(screen.countries).toEqual([
    { code: 'US', currency: 'USD' },
    { code: 'DE', currency: 'EUR' },
  ]);
  expect(screen).toMatchObject({ run: null, limit: 20 });
});
