// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Chosen first (00708): the action hands the window and filters to the RPC. */

const BRAND = '11111111-1111-4111-8111-111111111111';
const TOPIC = '22222222-2222-4222-8222-222222222222';
const db = vi.hoisted(() => ({
  rpc: vi.fn<(name: string, args: Record<string, unknown>) => Promise<unknown>>(),
}));
vi.mock('@/lib/supabase/scoped', () => ({ dbClient: async () => ({ rpc: db.rpc }) }));

import { getChosenFirst } from './chosen-first';

const ROW = { complete: true, tracked: 1, prompts: 1, answers: 30, placed: 30 };

beforeEach(() => {
  db.rpc.mockReset();
  db.rpc.mockResolvedValue({ data: ROW, error: null });
});

describe('getChosenFirst', () => {
  it('asks for the Choose intents over the window, models, region and topic', async () => {
    const data = await getChosenFirst(BRAND, {
      dayFrom: '2026-11-01',
      dayTo: '2026-11-30',
      model: 'gpt-5-mini, gpt-4o',
      region: 'US',
      topicId: TOPIC,
    });
    expect(db.rpc).toHaveBeenCalledWith('insights_chosen_first_daily', {
      p_brand_id: BRAND,
      p_intents: ['best-top', 'recommendation'],
      p_day_from: '2026-11-01',
      p_day_to: '2026-11-30',
      p_models: ['gpt-5-mini', 'gpt-4o'],
      p_region: 'US',
      p_topic_id: TOPIC,
    });
    expect(data.answers).toBe(30);
  });

  it('refuses a bad brand or day before any read', async () => {
    await expect(getChosenFirst('b1')).rejects.toThrow('invalid');
    await expect(getChosenFirst(BRAND, { dayFrom: 'yesterday' })).rejects.toThrow('invalid');
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it('fails rather than showing zeros: a failed read, no access, uncounted days', async () => {
    db.rpc.mockResolvedValueOnce({ data: null, error: { message: 'timeout' } });
    await expect(getChosenFirst(BRAND)).rejects.toThrow('timeout');
    db.rpc.mockResolvedValueOnce({ data: null, error: null });
    await expect(getChosenFirst(BRAND)).rejects.toThrow();
    db.rpc.mockResolvedValueOnce({ data: { ...ROW, complete: false }, error: null });
    await expect(getChosenFirst(BRAND)).rejects.toThrow();
  });
});
