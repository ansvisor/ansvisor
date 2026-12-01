import { describe, expect, it, vi } from 'vitest';

/**
 * A provider callback's answer, once stored with its citation rows, is noted
 * for the brand's rollups (out-of-run-rollups.js): outside a full run they
 * take it within a minute, or when the Track now batch it belongs to is in.
 */

const order = vi.hoisted(() => []);
vi.mock('../config/supabase.js', () => ({
  default: {
    from: () => ({
      insert: () => ({
        select: () => ({
          single: async () => {
            order.push('insert');
            return { data: { id: 'result-1', created_at: '2026-12-01T10:00:00Z' }, error: null };
          },
        }),
      }),
    }),
  },
}));
vi.mock('./ai-tracker.js', () => ({ analyzeSentimentAI: vi.fn() }));
vi.mock('./target-url-stats.js', () => ({ updateTargetUrlStats: vi.fn() }));
vi.mock('./fanout-intent-cache.js', () => ({ queueFanoutIntents: vi.fn() }));
vi.mock('./citation-rows.js', async (importOriginal) => ({
  ...(await importOriginal()),
  persistCitationRows: vi.fn(async () => {
    order.push('citations');
  }),
}));
const noteAnswerOutsideRun = vi.hoisted(() => vi.fn());
vi.mock('./out-of-run-rollups.js', () => ({
  noteAnswerOutsideRun: (...a) => {
    order.push('note');
    return noteAnswerOutsideRun(...a);
  },
}));

const { handleScraperResult } = await import('./cloro-result-handler.js');

describe('handleScraperResult and the rollups', () => {
  it('notes the stored answer for its brand, after its citation rows', async () => {
    await handleScraperResult({
      aiResponse: { text: 'Nothing about the brand.', citations: [], model: 'gpt' },
      scraperId: 'chatgpt-web',
      promptId: 'p1',
      brandId: 'b1',
      region: null,
      brandInfo: { brandName: 'Acme', domains: [] },
      competitors: [],
    });
    expect(noteAnswerOutsideRun).toHaveBeenCalledWith('b1', '2026-12-01T10:00:00Z');
    expect(order).toEqual(['insert', 'citations', 'note']);
  });
});
