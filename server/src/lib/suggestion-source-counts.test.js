import { describe, expect, it, vi } from 'vitest';

const countGsc = vi.fn();
const countGa = vi.fn();
const fanout = vi.fn();
const followUps = vi.fn();
vi.mock('./gsc-suggestions.js', () => ({ countGscSuggestionCandidates: countGsc }));
vi.mock('./ga-suggestions.js', () => ({ countGaSuggestionCandidates: countGa }));
vi.mock('./follow-up-suggestions.js', () => ({ getFollowUpSuggestionCandidates: followUps }));
vi.mock('./fanout-suggestions.js', () => ({
  allBrandPromptTexts: vi.fn(async () => ['tracked prompt']),
  getFanoutSuggestionCandidates: fanout,
}));
vi.mock('./prompt-suggestion-refresh.js', () => ({
  waitingSuggestionTexts: vi.fn(async () => ['waiting one']),
}));
vi.mock('./logger.js', () => ({ logger: { warn: vi.fn() } }));

const { suggestionSourceCounts } = await import('./suggestion-source-counts.js');

describe('suggestionSourceCounts', () => {
  it('counts each source without the tracked prompts and the waiting suggestions', async () => {
    countGsc.mockResolvedValue(20);
    countGa.mockResolvedValue(8);
    fanout.mockResolvedValue([{ query: 'a b' }, { query: 'c d' }, { query: 'e f' }]);
    followUps.mockResolvedValue([{ question: 'q?' }]);

    expect(await suggestionSourceCounts('b1')).toEqual({ gsc: 20, ga: 8, fanout: 3, followUp: 1 });
    expect(countGsc).toHaveBeenCalledWith('b1', ['tracked prompt']);
    expect(fanout).toHaveBeenCalledWith('b1', {
      trackedTexts: ['tracked prompt'],
      waitingTexts: ['waiting one'],
    });
    expect(followUps).toHaveBeenCalledWith('b1', ['tracked prompt'], { limit: 5000 });
  });

  it('gives null for a source it could not count, and the others still', async () => {
    countGsc.mockRejectedValue(new Error('down'));
    countGa.mockResolvedValue(0);
    fanout.mockRejectedValue(new Error('down'));
    followUps.mockResolvedValue([]);

    expect(await suggestionSourceCounts('b1')).toEqual({
      gsc: null,
      ga: 0,
      fanout: null,
      followUp: 0,
    });
  });
});
