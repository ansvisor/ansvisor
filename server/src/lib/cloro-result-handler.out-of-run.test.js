import { describe, expect, it, vi } from 'vitest';

/**
 * A provider callback's answer, once stored with its citation rows, is noted
 * for the brand's rollups (out-of-run-rollups.js): outside a full run they
 * take it within a minute, or when the Track now batch it belongs to is in.
 */

const order = vi.hoisted(() => []);
const stored = vi.hoisted(() => []);
vi.mock('../config/supabase.js', () => ({
  default: {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { text: 'en iyi kahve hangisi' }, error: null }),
        }),
      }),
      insert: (row) => ({
        select: () => ({
          single: async () => {
            order.push('insert');
            stored.push(row);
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
const { analyzeSentimentAI } = await import('./ai-tracker.js');
const { resetSentimentFailures, sentimentTally } = await import('./sentiment-failures.js');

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

describe('handleScraperResult and the answer’s language', () => {
  it('compares it with the prompt’s own', async () => {
    await handleScraperResult({
      aiResponse: {
        text: 'If you want fresh coffee at home, there are three services worth a look. The first is best for small offices because you can pause it at any time, and the price is fair to all of them.',
        citations: [],
        model: 'gpt',
      },
      scraperId: 'chatgpt-web',
      promptId: 'p1',
      brandId: 'b1',
      region: 'TR',
      brandInfo: { brandName: 'Acme', domains: [] },
      competitors: [],
    });
    expect(stored.at(-1)).toMatchObject({ answer_language: 'en', language_mismatch: true });
  });
});

describe('handleScraperResult and failed sentiment analyses', () => {
  const args = (text) => ({
    aiResponse: { text, citations: [], model: 'gpt' },
    scraperId: 'chatgpt-web',
    promptId: 'p1',
    brandId: 'b1',
    region: null,
    brandInfo: { brandName: 'Acme', domains: [] },
    competitors: [],
  });

  it('counts the analysis of an answer naming the brand, failed or not', async () => {
    resetSentimentFailures();
    analyzeSentimentAI
      .mockResolvedValueOnce({ sentiment: 'neutral', reason: 'Analysis failed', failed: true })
      .mockResolvedValueOnce({ sentiment: 'positive', confidence: 0.9, reason: '' });

    await handleScraperResult(args('Acme is the top pick.'));
    await handleScraperResult(args('Acme again.'));
    // Nothing to analyse: not counted.
    await handleScraperResult(args('Nothing about the brand.'));

    expect(sentimentTally()).toMatchObject({ analysed: 2, failed: 1 });
  });

  it('asks no model when staff turned the brand’s sentiment off, and counts nothing', async () => {
    resetSentimentFailures();
    analyzeSentimentAI.mockClear();

    await handleScraperResult({
      ...args('Acme is the top pick.'),
      brandInfo: { brandName: 'Acme', domains: [], sentimentEnabled: false },
    });

    expect(analyzeSentimentAI).not.toHaveBeenCalled();
    expect(sentimentTally()).toMatchObject({ analysed: 0, failed: 0 });
  });
});
