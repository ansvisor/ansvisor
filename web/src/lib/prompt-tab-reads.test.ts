import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getPromptSuggestions,
  getSuggestionSourceCounts,
  getTopicsOverview,
} from './prompt-tab-reads';

/** Prompts › Suggestions' and › Topics' reads from the browser: one POST each, side by side. */

const BRAND = '33333333-3333-3333-3333-333333333333';
const fetchMock = vi.fn();
const answer = (status: number, body: unknown) => ({ ok: status < 300, json: async () => body });

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('the prompt tabs’ reads', () => {
  it('posts the read and its arguments, and returns its data', async () => {
    fetchMock.mockResolvedValue(answer(200, { data: { topics: [], unassignedPromptCount: 0 } }));
    const period = { from: '2026-12-01T00:00:00.000Z' };
    expect(await getTopicsOverview(BRAND, period)).toEqual({
      topics: [],
      unassignedPromptCount: 0,
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/prompts/tabs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ read: 'topicsOverview', args: [BRAND, period] }),
    });
  });

  it("doesn't wait for one read before sending the next", async () => {
    let release = () => {};
    fetchMock.mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve(answer(200, { data: 1 })))),
    );
    fetchMock.mockResolvedValueOnce(answer(200, { data: { gsc: 3 } }));
    const list = getPromptSuggestions(BRAND);
    expect(await getSuggestionSourceCounts(BRAND)).toEqual({ gsc: 3 });
    release();
    expect(await list).toBe(1);
  });

  it('throws when a read failed; the sources’ counts are null instead', async () => {
    fetchMock.mockResolvedValue(answer(500, { error: 'Failed to load' }));
    await expect(getPromptSuggestions(BRAND)).rejects.toThrow('Failed to load');
    expect(await getSuggestionSourceCounts(BRAND)).toBeNull();
  });
});
