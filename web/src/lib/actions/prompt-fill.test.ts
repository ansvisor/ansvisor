import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, type FakeSupabase } from '@/lib/chat/testing/fake-supabase';

/** The Playbook's prompt fill (00785): the free slots sent, the list read, failures as values. */

const h = vi.hoisted(() => ({
  db: null as unknown,
  session: { access_token: 't' } as object | null,
  max: 50,
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () =>
    Object.assign(h.db as object, {
      auth: { getSession: async () => ({ data: { session: h.session } }) },
    }),
}));
const assertWritable = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable }));
vi.mock('@/config/api', () => ({ API_BASE_URL: 'http://api' }));
vi.mock('@/lib/guards/plan-guard', () => ({
  getOrgPlan: async () => ({ limits: { maxPrompts: h.max } }),
}));
vi.mock('@/lib/brand-access', () => ({ canAccessBrand: vi.fn() }));
vi.mock('@/lib/posthog-server', () => ({ capturePostHog: vi.fn() }));
vi.mock('@/lib/prompt-usage-summary', () => ({
  fetchPromptUsageRow: async () => ({ brand_active: 10, account_locations: 12 }),
}));
vi.mock('@/lib/actions/prompt-suggestions', () => ({
  readAllPromptSuggestions: async () => [{ id: 's2' }, { id: 's1' }, { id: 'other' }],
}));

const { finishPromptFill, getPromptFillReview, getPromptFillSplit, startPromptFill } =
  await import('./prompt-fill');

const fetchMock = vi.fn();
const answer = (status: number, body: object) =>
  fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  assertWritable.mockClear();
  h.max = 50;
  h.session = { access_token: 't' };
  const db = createFakeSupabase() as FakeSupabase;
  db.tables.brands = [{ id: 'b1', organization_id: 'o1', site_type: null, industry: null }];
  const now = new Date().toISOString();
  db.tables.prompt_fills = [
    {
      brand_id: 'b1',
      run_id: 'r1',
      status: 'ready',
      created_at: now,
      updated_at: now,
      parts: [{ source: 'keywords', want: 3, state: 'ready', ids: ['s1', 's2', 'gone'] }],
    },
  ];
  db.tables.prompt_suggestions = ['s1', 's2'].map((id) => ({ id, brand_id: 'b1', status: 'new' }));
  h.db = db;
});

describe('the prompt fill', () => {
  it('asks for a split of the free slots; a full plan and another’s brand ask nothing', async () => {
    answer(200, { total: 38, sources: [] });
    expect(await getPromptFillSplit('b1')).toEqual({
      ok: true,
      split: { total: 38, sources: [] },
      free: 38,
    });
    expect(fetchMock.mock.calls[0][0]).toBe('http://api/api/prompt-fills/b1/plan?free=38');
    fetchMock.mockClear();
    h.max = 12;
    expect(await getPromptFillSplit('b1')).toMatchObject({ ok: true, split: { total: 0 } });
    expect(await getPromptFillSplit('b2')).toEqual({ ok: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('offers 50 where the plan has no limit', async () => {
    h.max = -1;
    answer(200, { total: 50, sources: [] });
    await getPromptFillSplit('b1');
    expect(fetchMock.mock.calls[0][0]).toContain('free=50');
  });

  it('gives the list’s suggestions still open, in its order', async () => {
    const review = await getPromptFillReview('b1');
    expect(review?.suggestions.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(review?.fill.parts[0].ids).toEqual(['s1', 's2']);
    expect(review?.free).toBe(38);
  });

  it('starts and ends a fill behind the subscription guard, and says why it can’t', async () => {
    const input = { mix: { keywords: 5 }, own: [], later: [] };
    answer(202, { runId: 'r2' });
    expect(await startPromptFill('b1', input)).toEqual({ ok: true });
    answer(409, { code: 'writing' });
    expect(await startPromptFill('b1', input)).toEqual({ ok: false, failure: 'writing' });
    answer(429, { code: 'writing_limit' });
    expect(await startPromptFill('b1', input)).toEqual({ ok: false, failure: 'writing_limit' });
    answer(200, { ok: true });
    expect(await finishPromptFill('b1', 'r1')).toEqual({ ok: true });
    expect(assertWritable).toHaveBeenCalledTimes(4);
    h.session = null;
    expect(await startPromptFill('b1', input)).toEqual({ ok: false, failure: 'session' });
  });
});
