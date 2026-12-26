import { beforeEach, describe, expect, it, vi } from 'vitest';

/** POST /api/prompts/tabs: one of Suggestions' or Topics' reads by name, with the member's session. */

const BRAND = '33333333-3333-3333-3333-333333333333';
let user: { id: string } | null;
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user } }) } }),
}));

const reads = vi.hoisted(() => ({
  getSuggestionSourceStates: vi.fn(),
  getPromptSuggestions: vi.fn(),
  getSuggestionSourceCounts: vi.fn(),
  getTopicsOverview: vi.fn(),
  getTopicMap: vi.fn(),
  getTopicSuggestions: vi.fn(),
  getLatestKeywordImport: vi.fn(),
}));
vi.mock('@/lib/actions/integrations', () => reads);
vi.mock('@/lib/actions/keyword-imports', () => reads);
vi.mock('@/lib/actions/prompt-suggestions', () => reads);
vi.mock('@/lib/actions/topic', () => reads);
vi.mock('@/lib/actions/topic-map', () => reads);
vi.mock('@/lib/actions/topic-suggestions', () => reads);

const { POST } = await import('./route');
const post = (body: unknown) =>
  POST(
    new Request('http://localhost/api/prompts/tabs', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  user = { id: 'u1' };
});

describe('POST /api/prompts/tabs', () => {
  it.each([
    ['promptSuggestions', 'getPromptSuggestions'],
    ['suggestionSources', 'getSuggestionSourceStates'],
    ['suggestionSourceCounts', 'getSuggestionSourceCounts'],
    ['latestKeywordImport', 'getLatestKeywordImport'],
    ['topicSuggestions', 'getTopicSuggestions'],
  ] as const)('runs %s for the brand', async (read, action) => {
    reads[action].mockResolvedValue({ from: action });
    const res = await post({ read, args: [BRAND] });
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(res.headers.get('Server-Timing')).toMatch(/^total;dur=\d+/);
    expect(await res.json()).toEqual({ data: { from: action } });
    expect(reads[action]).toHaveBeenCalledWith(BRAND);
  });

  it('hands the topics’ reads their period, an end left out as none', async () => {
    const from = '2026-12-01T00:00:00.000Z';
    const to = '2026-12-08T00:00:00.000Z';
    await post({ read: 'topicsOverview', args: [BRAND, { from, to: null }] });
    expect(reads.getTopicsOverview).toHaveBeenCalledWith(BRAND, { from });
    await post({ read: 'topicMap', args: [BRAND, { from, to }] });
    expect(reads.getTopicMap).toHaveBeenCalledWith(BRAND, { from, to });
    expect((await post({ read: 'topicMap', args: [BRAND] })).status).toBe(400);
  });

  it('refuses an unknown read, a missing brand, and anyone signed out', async () => {
    expect((await post({ read: 'deleteTopic', args: [BRAND] })).status).toBe(400);
    expect((await post({ read: 'promptSuggestions', args: ['x'] })).status).toBe(400);
    user = null;
    expect((await post({ read: 'promptSuggestions', args: [BRAND] })).status).toBe(401);
    expect(reads.getPromptSuggestions).not.toHaveBeenCalled();
  });

  it("answers 500 without the read's own error", async () => {
    reads.getTopicsOverview.mockRejectedValue(new Error('a detail'));
    const res = await post({ read: 'topicsOverview', args: [BRAND] });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Failed to load' });
  });
});
