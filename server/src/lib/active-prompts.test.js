import { describe, expect, it } from 'vitest';
import { PROMPTS_PAGE, readActivePrompts } from './active-prompts.js';

/**
 * A fake supabase client over `count` active prompts that, like PostgREST,
 * never returns more than PROMPTS_PAGE rows a request. Records each request.
 */
function fakeClient(count, { failOn } = {}) {
  const all = Array.from({ length: count }, (_, i) => ({ id: `p${String(i).padStart(5, '0')}` }));
  const requests = [];
  const client = {
    from(table) {
      const req = { table, filters: [], range: null };
      requests.push(req);
      const chain = {
        select: () => chain,
        in: (col, vals) => (req.filters.push(['in', col, vals]), chain),
        eq: (col, val) => (req.filters.push(['eq', col, val]), chain),
        order: () => chain,
        range: (from, to) => {
          req.range = [from, to];
          if (failOn === requests.length)
            return Promise.resolve({ data: null, error: { code: 'X' } });
          let rows = all;
          for (const [op, col, val] of req.filters) {
            if (col !== 'id') continue;
            rows =
              op === 'eq'
                ? rows.filter((r) => r.id === val)
                : rows.filter((r) => val.includes(r.id));
          }
          const page = rows.slice(from, Math.min(to + 1, from + PROMPTS_PAGE));
          return Promise.resolve({ data: page, error: null });
        },
      };
      return chain;
    },
  };
  return { client, requests, all };
}

describe('readActivePrompts', () => {
  it('reads every prompt past the first 1,000, a page at a time', async () => {
    const { client, requests } = fakeClient(2500);
    const { data, error } = await readActivePrompts(client, ['s1']);
    expect(error).toBeNull();
    expect(data).toHaveLength(2500);
    expect(new Set(data.map((p) => p.id)).size).toBe(2500);
    expect(requests.map((r) => r.range)).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  it('asks once more after a full last page, then stops', async () => {
    const { client, requests } = fakeClient(1000);
    const { data } = await readActivePrompts(client, ['s1']);
    expect(data).toHaveLength(1000);
    expect(requests).toHaveLength(2);
  });

  it('keeps to the brand, active prompts only', async () => {
    const { client, requests } = fakeClient(3);
    await readActivePrompts(client, ['s1', 's2']);
    expect(requests[0].table).toBe('prompts');
    expect(requests[0].filters).toEqual([
      ['in', 'prompt_set_id', ['s1', 's2']],
      ['eq', 'is_active', true],
    ]);
  });

  it('reads one chosen prompt', async () => {
    const { client } = fakeClient(1500);
    const { data } = await readActivePrompts(client, ['s1'], { promptId: 'p01200' });
    expect(data.map((p) => p.id)).toEqual(['p01200']);
  });

  it('reads many chosen prompts in id slices', async () => {
    const { client, requests, all } = fakeClient(1500);
    const ids = all.slice(0, 250).map((p) => p.id);
    const { data } = await readActivePrompts(client, ['s1'], { promptIds: ids });
    expect(data).toHaveLength(250);
    const sliceSizes = requests.map((r) => r.filters.find((f) => f[1] === 'id')[2].length);
    expect(sliceSizes).toEqual([100, 100, 50]);
  });

  it('reports a failed page and returns no prompts', async () => {
    const { client } = fakeClient(2500, { failOn: 2 });
    const { data, error } = await readActivePrompts(client, ['s1']);
    expect(data).toBeNull();
    expect(error).toEqual({ code: 'X' });
  });
});
