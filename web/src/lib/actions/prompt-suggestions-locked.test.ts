import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The locked preview at the plan's prompt limit (#3810): what the
 * suggestions actions answer the page with. A locked row's real text must
 * never be in the answer, whichever action lists the suggestions.
 */

const state = vi.hoisted(() => ({
  value: null as { maxPrompts: number; competitorNames: string[] } | null,
}));
vi.mock('@/lib/prompts/locked-preview-read', () => ({
  readLockedPreviewState: vi.fn(async () => state.value),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/config/api', () => ({ API_BASE_URL: 'http://server' }));

const SECRET = (n: number) => `hidden question ${n} about Rival shoes`;
const rows = Array.from({ length: 8 }, (_, i) => ({
  id: `s${i + 1}`,
  brand_id: 'b1',
  suggested_text: SECRET(i + 1),
  topic_name: `hidden topic ${i + 1}`,
  topic_id: null,
  reason: `hidden reason ${i + 1}`,
  est_volume: 100,
  source: 'llm',
  source_data: null,
  funnel_stage: i % 2 ? 'choose' : 'learn',
  status: 'new',
  generated_at: '2026-12-20T08:00:00.000Z',
  expires_at: '2027-01-20T08:00:00.000Z',
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      order: () => chain,
      range: async (from: number, to: number) => ({ data: rows.slice(from, to + 1), error: null }),
    };
    return {
      auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) },
      from: () => chain,
    };
  }),
}));

const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

const {
  getPromptSuggestions,
  readAllPromptSuggestions,
  refreshPromptSuggestions,
  topUpPromptSuggestions,
} = await import('./prompt-suggestions');

const { readLockedPreviewState } = await import('@/lib/prompts/locked-preview-read');

const answer = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

/** The hidden rows' words, none of which may reach the page. */
function expectNoHiddenText(value: unknown) {
  const shipped = JSON.stringify(value);
  for (const n of [4, 5, 6, 7, 8]) {
    expect(shipped).not.toContain(SECRET(n));
    expect(shipped).not.toContain(`hidden topic ${n}`);
    expect(shipped).not.toContain(`hidden reason ${n}`);
  }
}

beforeEach(() => {
  state.value = null;
  fetchMock.mockReset();
});

describe('suggestions at the plan limit', () => {
  it('lists every row as before with room left', async () => {
    fetchMock.mockResolvedValue(answer({ suggestions: rows, stale: false, everGenerated: true }));
    const read = await getPromptSuggestions('b1');
    expect(read.ok && read.lockedPreview).toBeNull();
    expect(read.ok && read.suggestions.map((s) => s.suggestedText)).toEqual(
      rows.map((r) => r.suggested_text),
    );
  });

  it("reads the plan's room beside the list, not after it", async () => {
    vi.mocked(readLockedPreviewState).mockClear();
    let arrive!: (res: Response) => void;
    fetchMock.mockReturnValue(new Promise((r) => (arrive = r)));
    const read = getPromptSuggestions('b1');
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(readLockedPreviewState).toHaveBeenCalledTimes(1);
    arrive(answer({ suggestions: rows, stale: false, everGenerated: true }));
    expect((await read).ok).toBe(true);
    expect(readLockedPreviewState).toHaveBeenCalledTimes(1);
  });

  it('locks every row past the first 3 in the list read', async () => {
    state.value = { maxPrompts: 50, competitorNames: ['Rival'] };
    fetchMock.mockResolvedValue(answer({ suggestions: rows, stale: false, everGenerated: true }));
    const read = await getPromptSuggestions('b1');
    if (!read.ok) throw new Error('read failed');
    expectNoHiddenText(read);
    expect(read.suggestions.filter((s) => !s.locked).map((s) => s.suggestedText)).toEqual([
      SECRET(1),
      SECRET(2),
      SECRET(3),
    ]);
    expect(read.lockedPreview).toEqual({
      count: 5,
      maxPrompts: 50,
      bofu: 3,
      googleDemand: 0,
      namesRival: 5,
    });
  });

  it('locks them in a new list and in a list filled up', async () => {
    state.value = { maxPrompts: 50, competitorNames: [] };
    fetchMock.mockResolvedValue(answer({ suggestions: rows }));
    const fresh = await refreshPromptSuggestions('b1');
    expectNoHiddenText(fresh);
    expect(fresh.ok && fresh.lockedPreview?.count).toBe(5);

    fetchMock.mockResolvedValue(answer({ refreshed: true, suggestions: rows }));
    const topUp = await topUpPromptSuggestions('b1');
    expectNoHiddenText(topUp);
    expect(topUp.ok && topUp.refreshed && topUp.lockedPreview?.count).toBe(5);
  });

  it('leaves the locked rows out of Export CSV', async () => {
    state.value = { maxPrompts: 50, competitorNames: [] };
    const all = await readAllPromptSuggestions('b1');
    expectNoHiddenText(all);
    expect(all.map((s) => s.id)).toEqual(['s1', 's2', 's3']);
  });
});
