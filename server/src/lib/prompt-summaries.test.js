import { beforeEach, describe, expect, it, vi } from 'vitest';

// The module reaches the supabase admin client at import time, whose config
// hard-exits when SUPABASE_* env is absent (as in CI).
const rpc = vi.fn();
const brandQuery = { filters: [], result: { data: [], error: null } };
const from = vi.fn(() => {
  const q = {
    select: () => q,
    eq: (col, val) => {
      brandQuery.filters.push([col, val]);
      return q;
    },
    order: async () => brandQuery.result,
  };
  return q;
});
vi.mock('../config/supabase.js', () => ({
  default: { rpc: (...a) => rpc(...a), from: (...a) => from(...a) },
}));

const log = { error: vi.fn(), warn: vi.fn(), info: vi.fn() };
vi.mock('./logger.js', () => ({ logger: log, default: log }));

const { refreshEveryPromptSummary, refreshPromptSummaries, resetPromptSummaries } =
  await import('./prompt-summaries.js');

beforeEach(() => {
  rpc.mockReset();
  log.error.mockReset();
  resetPromptSummaries();
});

describe('refreshPromptSummaries (00630)', () => {
  it("stores the brand's 30 days through the database function", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    await expect(refreshPromptSummaries('b1')).resolves.toBe(true);
    expect(rpc).toHaveBeenCalledWith('refresh_prompt_summaries_30d', { p_brand_id: 'b1' });
  });

  it('says false for a brand the database leaves out (too few prompts)', async () => {
    rpc.mockResolvedValue({ data: false, error: null });
    await expect(refreshPromptSummaries('b1')).resolves.toBe(false);
    expect(log.error).not.toHaveBeenCalled();
  });

  it('logs a failed store and never throws: the page reads the answers', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'timeout' } });
    await expect(refreshPromptSummaries('b1')).resolves.toBe(false);
    rpc.mockRejectedValueOnce(new Error('network'));
    await expect(refreshPromptSummaries('b1')).resolves.toBe(false);
    expect(log.error).toHaveBeenCalledTimes(2);
  });

  it('says nothing on a database before 00630', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'no function' } });
    await expect(refreshPromptSummaries('b1')).resolves.toBe(false);
    expect(log.error).not.toHaveBeenCalled();
  });

  it('runs one store per brand at a time, and once more for those asked meanwhile', async () => {
    let release;
    rpc.mockReturnValueOnce(new Promise((resolve) => (release = resolve)));
    rpc.mockResolvedValue({ data: true, error: null });

    const first = refreshPromptSummaries('b1');
    const second = refreshPromptSummaries('b1');
    const other = refreshPromptSummaries('b2');
    expect(rpc).toHaveBeenCalledTimes(2);

    release({ data: true, error: null });
    await expect(Promise.all([first, second, other])).resolves.toEqual([true, true, true]);
    expect(rpc).toHaveBeenCalledTimes(3);
  });
});

describe('refreshEveryPromptSummary', () => {
  beforeEach(() => {
    brandQuery.filters = [];
  });

  it('stores each non-demo brand in turn and counts those left out', async () => {
    brandQuery.result = { data: [{ id: 'a' }, { id: 'b' }], error: null };
    rpc.mockResolvedValueOnce({ data: true, error: null });
    rpc.mockResolvedValueOnce({ data: false, error: null });
    const done = await refreshEveryPromptSummary({ pauseMs: 0, log: () => {} });
    expect(done).toEqual({ brands: 2, stored: 1, skipped: 1 });
    expect(brandQuery.filters).toEqual([['is_demo', false]]);
    expect(rpc.mock.calls.map((c) => c[1].p_brand_id)).toEqual(['a', 'b']);
  });

  it('calls nothing on a dry run, and one brand with --brand', async () => {
    brandQuery.result = { data: [{ id: 'a' }], error: null };
    const done = await refreshEveryPromptSummary({ brand: 'a', dryRun: true, log: () => {} });
    expect(done).toEqual({ brands: 1, stored: 0, skipped: 0 });
    expect(brandQuery.filters).toEqual([
      ['is_demo', false],
      ['id', 'a'],
    ]);
    expect(rpc).not.toHaveBeenCalled();
  });
});
