import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * POST /api/content/read: one of Content › Opportunities' reads by name, run
 * with the member's session; a route so the page's reads run side by side.
 */

const BRAND = '33333333-3333-3333-3333-333333333333';
let user: { id: string } | null;

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user } }) } }),
}));

const reads = vi.hoisted(() => ({
  getOpportunities: vi.fn(),
  getContentUsage: vi.fn(),
  getOpportunityDrafts: vi.fn(),
  getPlanPriorities: vi.fn(),
}));
vi.mock('@/lib/actions/content', () => ({
  getContentUsage: reads.getContentUsage,
  getOpportunities: reads.getOpportunities,
  getOpportunityAvailability: vi.fn(),
  getOpportunityColumns: vi.fn(),
  getOpportunityPrompts: vi.fn(),
  getOpportunityTopics: vi.fn(),
  getWorkflowDestination: vi.fn(),
}));
vi.mock('@/lib/actions/content-drafts', () => ({
  getOpportunityDrafts: reads.getOpportunityDrafts,
}));
vi.mock('@/lib/actions/content-plan', () => ({ getPlanPriorities: reads.getPlanPriorities }));

const { POST } = await import('./route');

const post = (body: unknown) =>
  POST(
    new Request('http://localhost/api/content/read', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  user = { id: 'u1' };
});

describe('POST /api/content/read', () => {
  it("runs the named read with the action's arguments", async () => {
    reads.getOpportunities.mockResolvedValue({ opportunities: [], total: 0 });
    const filters = { status: 'new', limit: 50, offset: 0 };
    const res = await post({ read: 'opportunities', args: [BRAND, filters] });
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await res.json()).toEqual({ data: { opportunities: [], total: 0 } });
    expect(reads.getOpportunities).toHaveBeenCalledWith(BRAND, filters);
  });

  it("reads the rows' drafts and Plan marks, from their own files", async () => {
    reads.getOpportunityDrafts.mockResolvedValue({ o1: 'd1' });
    reads.getPlanPriorities.mockResolvedValue(['o1']);
    const ids = ['44444444-4444-4444-4444-444444444444'];
    expect(await (await post({ read: 'opportunityDrafts', args: [BRAND, ids] })).json()).toEqual({
      data: { o1: 'd1' },
    });
    expect(await (await post({ read: 'planPriorities', args: [BRAND, ids] })).json()).toEqual({
      data: ['o1'],
    });
    expect(reads.getPlanPriorities).toHaveBeenCalledWith(BRAND, ids);
  });

  it("reads the workspace's usage without handing it the brand", async () => {
    reads.getContentUsage.mockResolvedValue({ used: 3 });
    expect(await (await post({ read: 'contentUsage', args: [BRAND] })).json()).toEqual({
      data: { used: 3 },
    });
    expect(reads.getContentUsage).toHaveBeenCalledWith();
  });

  it('passes an argument the browser left out as undefined, not null', async () => {
    reads.getOpportunities.mockResolvedValue({ opportunities: [], total: 0 });
    await post({ read: 'opportunities', args: [BRAND, null] });
    expect(reads.getOpportunities).toHaveBeenCalledWith(BRAND, undefined);
  });

  it('refuses an unknown read, a missing brand, and anyone signed out', async () => {
    expect((await post({ read: 'bulkDeleteOpportunities', args: [BRAND] })).status).toBe(400);
    expect((await post({ read: 'opportunities', args: ['not-a-brand'] })).status).toBe(400);
    expect((await post({ read: 'opportunities', args: [] })).status).toBe(400);
    user = null;
    expect((await post({ read: 'opportunities', args: [BRAND] })).status).toBe(401);
    expect(reads.getOpportunities).not.toHaveBeenCalled();
  });

  it("answers 500 without the read's own error", async () => {
    reads.getOpportunities.mockRejectedValue(new Error('Server error: 502'));
    const res = await post({ read: 'opportunities', args: [BRAND] });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Failed to load' });
  });
});
