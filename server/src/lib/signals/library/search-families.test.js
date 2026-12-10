import { describe, expect, it, vi } from 'vitest';

/**
 * The search families keep, on each query they name, what a step reads (AC
 * queue 5): a Search Console query's matched prompt, its average position
 * and last week's clicks; a fan-out search's answers and those naming only
 * a competitor. All of it is already read; nothing new is fetched.
 */

const db = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('../../../config/supabase.js', () => ({
  default: { rpc: (name, params) => db.rpc(name, params), from: vi.fn() },
}));
vi.mock('../../logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const { LIBRARY_FAMILIES } = await import('./detect.js');
const NOW = new Date('2026-12-10T05:00:00Z');
const P1 = '11111111-1111-4111-8111-111111111111';

describe('the searchConsole family', () => {
  it("keeps each query's matched prompt, position and last week's clicks", async () => {
    const family = LIBRARY_FAMILIES.find((f) => f.name === 'searchConsole');
    const found = await family.run({
      brandId: 'b1',
      now: NOW,
      gsc: async () => [
        {
          query: 'crm for agencies',
          cur_clicks: 10,
          prev_clicks: 120,
          cur_impressions: 4200,
          cur_position: 4.26,
        },
      ],
      prompts: async () => [{ prompt_id: P1, cur_mention_days: 1, prev_mention_days: 3 }],
      promptTexts: async () => new Map([[P1, 'best crm for agencies']]),
    });
    const decline = found.find((s) => s.kind === 'gsc_decline');
    expect(decline.payload.targets).toEqual([
      {
        id: 'crm for agencies',
        label: 'crm for agencies',
        impressions: 4200,
        clicks: 10,
        prompt: 'best crm for agencies',
        promptId: P1,
        position: 4.3,
        prevClicks: 120,
      },
    ]);
  });
});

describe('the fanouts family', () => {
  it('keeps how many answers ran each search, and those naming only a competitor', async () => {
    db.rpc.mockResolvedValue({
      data: Array.from({ length: 6 }, (_, i) => ({
        query: `crm search ${i}`,
        results: 9,
        prompts: 4,
        competitor_only: 6,
      })),
      error: null,
    });
    const family = LIBRARY_FAMILIES.find((f) => f.name === 'fanouts');
    const [signal] = await family.run({ brandId: 'b1', now: NOW });
    expect(signal.kind).toBe('competitor_fanout_gap');
    expect(signal.payload.targets[0]).toEqual({
      id: 'crm search 0',
      label: 'crm search 0',
      prompts: 4,
      answers: 9,
      competitorOnly: 6,
    });
  });
});
