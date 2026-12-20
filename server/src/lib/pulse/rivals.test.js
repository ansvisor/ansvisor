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

const { recoverActionId, weekRivals } = await import('./rivals.js');

describe('weekRivals', () => {
  it('puts the passes of a weekly pulse side by side, the widest gap first', () => {
    const metrics = {
      warnings: [
        { type: 'sharp_drop', key: 'sharp_drop' },
        {
          type: 'competitor_crossed',
          key: 'competitor_crossed:c1',
          competitorName: 'Acme',
          competitorRate: 57,
          brandRate: 56,
        },
        {
          type: 'competitor_crossed',
          key: 'competitor_crossed:c2',
          competitorName: 'Bravo',
          competitorRate: 60,
          brandRate: 56,
        },
        {
          type: 'competitor_crossed',
          key: 'competitor_crossed:c4',
          competitorName: ' ',
          competitorRate: 70,
          brandRate: 56,
        },
      ],
      highlights: [
        {
          type: 'competitor_overtaken',
          key: 'competitor_overtaken:c3',
          competitorName: 'Cedar',
          competitorRate: 51,
          brandRate: 56,
        },
      ],
    };
    expect(weekRivals(metrics)).toEqual({
      passedYou: [
        { id: 'c2', name: 'Bravo', theirs: 60, yours: 56 },
        { id: 'c1', name: 'Acme', theirs: 57, yours: 56 },
      ],
      youPassed: [{ id: 'c3', name: 'Cedar', theirs: 51, yours: 56 }],
    });
    expect(weekRivals(null)).toEqual({ passedYou: [], youPassed: [] });
  });
});

describe('recoverActionId', () => {
  it("reads the open pass signal's action, in the brand only", async () => {
    query.result = { data: { action_id: 'a1' }, error: null };
    expect(await recoverActionId('b1', 'c1')).toBe('a1');
    expect(query.calls).toContainEqual(['eq', 'brand_id', 'b1']);
    expect(query.calls).toContainEqual(['eq', 'dedup_key', 'competitor_crossed:c1']);
    expect(await recoverActionId('b1', null)).toBeNull();
  });
});
