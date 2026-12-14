import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { readMeasuredDemandLevels } from './prompt-demand-levels-read';

const BRAND = 'b1';

/** A client whose prompt_demand reads answer `pages` in turn, noting each filter. */
function clientOf(pages: ({ prompt_id: string; level: string }[] | Error)[]) {
  const calls: { table: string; filters: unknown[][]; range?: [number, number] }[] = [];
  const from = vi.fn((table: string) => {
    const call: (typeof calls)[number] = { table, filters: [] };
    calls.push(call);
    const q = {
      select: (...a: unknown[]) => (call.filters.push(['select', ...a]), q),
      eq: (...a: unknown[]) => (call.filters.push(['eq', ...a]), q),
      not: (...a: unknown[]) => (call.filters.push(['not', ...a]), q),
      order: (...a: unknown[]) => (call.filters.push(['order', ...a]), q),
      range: async (start: number, end: number) => {
        call.range = [start, end];
        const page = pages[calls.length - 1] ?? [];
        return page instanceof Error
          ? { data: null, error: { message: page.message } }
          : { data: page, error: null };
      },
    };
    return q;
  });
  return { client: { from } as unknown as SupabaseClient, calls };
}

describe('readMeasuredDemandLevels', () => {
  it("reads the brand's measured levels, by prompt id, leaving out prompts with none", async () => {
    const { client, calls } = clientOf([
      [
        { prompt_id: 'a', level: 'high' },
        { prompt_id: 'b', level: 'low' },
      ],
    ]);
    expect(await readMeasuredDemandLevels(client, BRAND)).toEqual({ a: 'high', b: 'low' });
    expect(calls).toHaveLength(1);
    expect(calls[0].table).toBe('prompt_demand');
    expect(calls[0].filters).toContainEqual(['eq', 'brand_id', BRAND]);
    expect(calls[0].filters).toContainEqual(['not', 'level', 'is', null]);
  });

  it('reads on in pages of 1,000 until a short one', async () => {
    const full = Array.from({ length: 1000 }, (_, i) => ({ prompt_id: `p${i}`, level: 'medium' }));
    const { client, calls } = clientOf([full, [{ prompt_id: 'last', level: 'high' }]]);
    const levels = await readMeasuredDemandLevels(client, BRAND);
    expect(Object.keys(levels)).toHaveLength(1001);
    expect(levels.last).toBe('high');
    expect(calls.map((c) => c.range)).toEqual([
      [0, 999],
      [1000, 1999],
    ]);
  });

  it('gives no levels at all when a read fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const full = Array.from({ length: 1000 }, (_, i) => ({ prompt_id: `p${i}`, level: 'medium' }));
    const { client } = clientOf([full, new Error('timeout')]);
    expect(await readMeasuredDemandLevels(client, BRAND)).toEqual({});
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });
});
