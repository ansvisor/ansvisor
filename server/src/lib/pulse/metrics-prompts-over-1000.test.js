import { describe, expect, it, vi } from 'vitest';

/**
 * A brand past 1,000 prompts: its Pulse e-mail names the prompt behind each
 * first citation. PostgREST answers at most 1,000 rows to a read with no
 * `.range()`, so a single unpaged read of the brand's prompts leaves the rest
 * out and the e-mail names a citation without the prompt it was found for.
 */
const db = vi.hoisted(() => ({ prompts: [], targets: [] }));

vi.mock('../../config/supabase.js', () => {
  const rowsOf = (table) => {
    if (table === 'prompt_sets') return [{ id: 'set-1' }];
    if (table === 'prompts') return db.prompts;
    if (table === 'prompt_target_urls') return db.targets;
    return [];
  };
  const chainFor = (table) => {
    const state = { from: null, to: null, limit: null, counted: false };
    const chain = {
      select: (_columns, options) => {
        if (options?.count) state.counted = true;
        return chain;
      },
      eq: () => chain,
      neq: () => chain,
      in: () => chain,
      gte: () => chain,
      lte: () => chain,
      lt: () => chain,
      gt: () => chain,
      or: () => chain,
      not: () => chain,
      like: () => chain,
      is: () => chain,
      order: () => chain,
      limit: (n) => {
        state.limit = n;
        return chain;
      },
      range: (from, to) => {
        state.from = from;
        state.to = to;
        return chain;
      },
      maybeSingle: async () => ({ data: null, error: null }),
      single: async () => ({ data: null, error: null }),
      then: (resolve) => {
        if (state.counted) return resolve({ data: null, count: 0, error: null });
        let rows = rowsOf(table);
        // PostgREST: at most 1,000 rows unless the read asks for a page.
        if (table === 'prompts') {
          rows = state.from === null ? rows.slice(0, 1000) : rows.slice(state.from, state.to + 1);
        }
        if (state.limit !== null) rows = rows.slice(0, state.limit);
        return resolve({ data: rows, error: null });
      },
    };
    return chain;
  };
  return {
    default: {
      from: (table) => chainFor(table),
      rpc: () => chainFor('rpc'),
    },
  };
});

import { computePulseMetrics } from './metrics.js';

describe('the prompts a Pulse e-mail names', () => {
  it('names the prompt of a first citation that falls past the first 1,000', async () => {
    db.prompts = Array.from({ length: 1500 }, (_, i) => ({
      id: `p-${i}`,
      text: `Prompt ${i}`,
    }));
    db.targets = [
      {
        url: 'https://acme.test/pour-over',
        label: 'Acme',
        prompt_id: 'p-1400',
        first_cited_at: '2026-12-27T10:00:00.000Z',
      },
    ];

    const pulse = await computePulseMetrics('brand-1', {
      windowDays: 1,
      now: new Date('2026-12-28T00:00:00.000Z'),
    });

    const cite = pulse.highlights.find((highlight) => highlight.type === 'first_citation');
    expect(cite).toBeDefined();
    expect(cite.promptText).toBe('Prompt 1400');
  });
});
