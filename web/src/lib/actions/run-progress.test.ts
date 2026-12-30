// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** A run's answers while it goes on (00775): only while the brand has a running run. */

const BRAND = '11111111-1111-4111-8111-111111111111';
const PROMPT = '33333333-3333-4333-8333-333333333333';

const db = vi.hoisted(() => ({
  runs: [] as { started_at: string }[],
  rpc: vi.fn<(name: string, args: Record<string, unknown>) => Promise<unknown>>(),
}));
vi.mock('@/lib/supabase/scoped', () => ({
  dbClient: async () => ({
    rpc: db.rpc,
    from: (table: string) => {
      const b = {
        select: () => b,
        eq: () => b,
        is: () => b,
        gte: () => b,
        order: () => b,
        limit: async () => ({ data: table === 'tracking_runs' ? db.runs : [], error: null }),
        maybeSingle: async () => ({ data: { tracking_time_zone: 'Europe/Istanbul' }, error: null }),
      };
      return b;
    },
  }),
}));

import { getRunProgress } from './run-progress';

beforeEach(() => {
  db.runs = [];
  db.rpc.mockReset();
  db.rpc.mockResolvedValue({
    data: {
      platforms: [{ id: 'gemini-web', total: 1250, done: 982 }],
      prompts: 1250,
      answered: 982,
      rows: { [PROMPT]: { due: ['gemini-web'], in: [] } },
    },
    error: null,
  });
});

describe('getRunProgress', () => {
  it('is none, and counts nothing, when no run goes on', async () => {
    expect(await getRunProgress(BRAND)).toBeNull();
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("counts the run's day, on the weekday it is for the brand", async () => {
    db.runs = [{ started_at: '2026-12-29T01:10:00+00:00' }];
    expect(await getRunProgress(BRAND, [PROMPT])).toMatchObject({ prompts: 1250, answered: 982 });
    expect(db.rpc).toHaveBeenCalledWith(
      'tracking_run_progress',
      expect.objectContaining({
        p_brand_id: BRAND,
        p_since: '2026-12-29T00:00:00.000Z',
        p_started_at: '2026-12-29T01:10:00+00:00',
        p_weekday: 2,
        p_prompt_ids: [PROMPT],
      }),
    );
  });

  it('refuses ids that are none', async () => {
    await expect(getRunProgress('x')).rejects.toThrow('invalid');
    await expect(getRunProgress(BRAND, ['x'])).rejects.toThrow('invalid');
  });
});
