import { describe, expect, it, vi } from 'vitest';

const query = vi.hoisted(() => ({ calls: [], result: { data: null, error: null } }));
vi.mock('../../config/supabase.js', () => {
  const chain = new Proxy(
    {},
    {
      get(_, name) {
        if (name === 'maybeSingle') return async () => query.result;
        return (...args) => {
          query.calls.push([name, ...args]);
          return chain;
        };
      },
    },
  );
  return { default: chain };
});

const { recoverActionId } = await import('./rivals-read.js');

describe('recoverActionId', () => {
  it("reads the open pass signal's action, in the brand only", async () => {
    query.result = { data: { action_id: 'a1' }, error: null };
    expect(await recoverActionId('b1', 'c1')).toBe('a1');
    expect(query.calls).toContainEqual(['eq', 'brand_id', 'b1']);
    expect(query.calls).toContainEqual(['eq', 'dedup_key', 'competitor_crossed:c1']);
    expect(await recoverActionId('b1', null)).toBeNull();
  });
});
