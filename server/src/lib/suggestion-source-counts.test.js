import { beforeEach, describe, expect, it, vi } from 'vitest';

const countGsc = vi.fn();
const countGa = vi.fn();
const fanout = vi.fn();
const followUps = vi.fn();
const gaps = vi.fn();
const industries = vi.fn();
const brand = vi.fn();
const kept = vi.fn();
const upsert = vi.fn();
vi.mock('../config/supabase.js', () => ({
  default: {
    from: () => ({
      select: () => ({ eq: () => ({ single: brand, maybeSingle: kept }) }),
      upsert,
    }),
  },
}));
vi.mock('./data-set-suggestions.js', () => ({ dataSetIndustries: industries }));
vi.mock('./gsc-suggestions.js', () => ({ countGscSuggestionCandidates: countGsc }));
vi.mock('./ga-suggestions.js', () => ({ countGaSuggestionCandidates: countGa }));
vi.mock('./follow-up-suggestions.js', () => ({ getFollowUpSuggestionCandidates: followUps }));
vi.mock('./gap-suggestions.js', () => ({ readGaps: gaps }));
vi.mock('./fanout-suggestions.js', () => ({
  allBrandPromptTexts: vi.fn(async () => ['tracked prompt']),
  getFanoutSuggestionCandidates: fanout,
}));
vi.mock('./prompt-suggestion-refresh.js', () => ({
  waitingSuggestionTexts: vi.fn(async () => ['waiting one']),
}));
vi.mock('./logger.js', () => ({ logger: { warn: vi.fn() } }));

const { suggestionSourceCounts } = await import('./suggestion-source-counts.js');

beforeEach(() => {
  vi.clearAllMocks();
  kept.mockResolvedValue({ data: null, error: null });
  upsert.mockResolvedValue({ error: null });
});

describe('suggestionSourceCounts', () => {
  it('counts each source without the tracked prompts and the waiting suggestions', async () => {
    countGsc.mockResolvedValue(20);
    countGa.mockResolvedValue(8);
    fanout.mockResolvedValue([{ query: 'a b' }, { query: 'c d' }, { query: 'e f' }]);
    followUps.mockResolvedValue([{ question: 'q?' }]);
    gaps.mockResolvedValue([{ key: 'G1' }, { key: 'G2' }]);
    brand.mockResolvedValue({ data: { industry: 'Education', language: 'de' }, error: null });
    industries.mockResolvedValue([{ industry: 'Education', prompts: 412 }]);

    expect(await suggestionSourceCounts('b1')).toEqual({
      gap: 2,
      gsc: 20,
      ga: 8,
      fanout: 3,
      followUp: 1,
      dataSets: { own: 'Education', sets: [{ industry: 'Education', prompts: 412 }] },
      pending: [],
      tookMs: {},
    });
    expect(countGsc).toHaveBeenCalledWith('b1', ['tracked prompt']);
    expect(fanout).toHaveBeenCalledWith('b1', {
      trackedTexts: ['tracked prompt'],
      waitingTexts: ['waiting one'],
    });
    expect(followUps).toHaveBeenCalledWith('b1', ['tracked prompt'], {
      limit: 5000,
      used: ['added', 'new'],
    });
  });

  it('gives null for a source it could not count, and the others still', async () => {
    countGsc.mockRejectedValue(new Error('down'));
    countGa.mockResolvedValue(0);
    fanout.mockRejectedValue(new Error('down'));
    followUps.mockResolvedValue([]);
    gaps.mockRejectedValue(new Error('down'));
    brand.mockResolvedValue({ data: null, error: { message: 'down' } });

    expect(await suggestionSourceCounts('b1')).toEqual({
      gap: null,
      gsc: null,
      ga: 0,
      fanout: null,
      followUp: 0,
      dataSets: null,
      pending: [],
      tookMs: {},
    });
  });

  const others = () => {
    countGsc.mockResolvedValue(20);
    countGa.mockResolvedValue(8);
    followUps.mockResolvedValue([]);
    gaps.mockResolvedValue([]);
    brand.mockResolvedValue({ data: { industry: null, language: 'en' }, error: null });
    industries.mockResolvedValue([]);
  };

  it('answers without a slow source, showing its last count, and counts it once', async () => {
    others();
    let finish;
    fanout.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    kept.mockResolvedValue({
      data: {
        counts: { fanout: 579, gsc: 3 },
        took_ms: { fanout: 34000 },
        counted_at: '2026-01-01T00:00:00Z',
      },
      error: null,
    });

    const first = await suggestionSourceCounts('b2', { waitMs: 20 });
    expect(first).toMatchObject({
      gsc: 20,
      fanout: 579,
      pending: ['fanout'],
      tookMs: { fanout: 34000 },
    });
    // Asked again meanwhile: the same counting, not a second one.
    const second = suggestionSourceCounts('b2', { waitMs: 1000 });
    await Promise.resolve();
    finish([{ query: 'a b' }]);
    expect(await second).toMatchObject({ fanout: 1, pending: [] });
    expect(fanout).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert.mock.calls[0][0]).toMatchObject({
      brand_id: 'b2',
      counts: { gsc: 20, fanout: 1 },
    });
  });

  it('counts nothing again for a minute, and a failed source keeps its last count', async () => {
    others();
    fanout.mockRejectedValue(new Error('timeout'));
    kept.mockResolvedValue({
      data: { counts: { fanout: 5 }, took_ms: {}, counted_at: '2026-01-01T00:00:00Z' },
      error: null,
    });
    expect(await suggestionSourceCounts('b3')).toMatchObject({ fanout: 5, pending: [] });
    expect(upsert.mock.calls[0][0].counts.fanout).toBe(5);

    kept.mockResolvedValue({
      data: { counts: { fanout: 6 }, took_ms: {}, counted_at: new Date().toISOString() },
      error: null,
    });
    expect(await suggestionSourceCounts('b3')).toMatchObject({ fanout: 6, gsc: null, pending: [] });
    expect(fanout).toHaveBeenCalledTimes(1);
  });
});
