import { beforeEach, describe, expect, it, vi } from 'vitest';

/** POST /api/action-center/read: one of the Action Center's reads by name, with the member's session. */

const BRAND = '33333333-3333-3333-3333-333333333333';
let user: { id: string } | null;
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user } }) } }),
}));

const reads = vi.hoisted(() =>
  Object.fromEntries(
    [
      'getActions',
      'getActionProofTags',
      'listBrandMembers',
      'getClosedThisWeekCount',
      'getRefreshedThisWeekCount',
      'getAuditInboxPages',
      'getContentAreaCard',
      'getPromptsAreaCard',
      'getKpiSnapshots',
      'getTodayFocus',
      'getTodayOverview',
      'getTodayStanding',
      'getPlaybook',
      'getTodayDataStatus',
      'getTodayNewAreas',
      'getTodayTopic',
    ].map((name) => [name, vi.fn()]),
  ),
);
vi.mock('@/lib/actions/action-center', () => reads);
vi.mock('@/lib/actions/action-center-counts', () => reads);
vi.mock('@/lib/actions/kpis', () => reads);
vi.mock('@/lib/actions/suggested-areas', () => reads);
vi.mock('@/lib/actions/team', () => reads);
vi.mock('@/lib/actions/today-focus', () => reads);
vi.mock('@/lib/actions/today-new-areas', () => reads);
vi.mock('@/lib/actions/today', () => reads);
vi.mock('@/lib/actions/today-data-status', () => reads);
vi.mock('@/lib/actions/playbooks', () => reads);
vi.mock('@/lib/actions/today-topic', () => reads);

const { POST } = await import('./route');
const post = (body: unknown) =>
  POST(
    new Request('http://localhost/api/action-center/read', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  user = { id: 'u1' };
});

describe('POST /api/action-center/read', () => {
  it('runs the named read for the brand', async () => {
    reads.getActions.mockResolvedValue([{ id: 'a1' }]);
    const res = await post({ read: 'actions', args: [BRAND] });
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await res.json()).toEqual({ data: [{ id: 'a1' }] });
    expect(reads.getActions).toHaveBeenCalledWith(BRAND);
  });

  it('hands a read what it takes after the brand', async () => {
    await post({ read: 'todayFocus', args: [BRAND, null] });
    expect(reads.getTodayFocus).toHaveBeenCalledWith(BRAND, null);
    await post({ read: 'todayOverview', args: [BRAND, 'Europe/Istanbul'] });
    expect(reads.getTodayOverview).toHaveBeenCalledWith(BRAND, 'Europe/Istanbul');
    const window = { dayFrom: '2026-12-01', dayTo: '2026-12-07' };
    await post({ read: 'kpiSnapshots', args: [BRAND, window] });
    expect(reads.getKpiSnapshots).toHaveBeenCalledWith(BRAND, window);
    // A period left out arrives as null.
    await post({ read: 'kpiSnapshots', args: [BRAND, null] });
    expect(reads.getKpiSnapshots).toHaveBeenLastCalledWith(BRAND, undefined);
  });

  it('refuses an unknown read, arguments a read doesn’t take, and anyone signed out', async () => {
    expect((await post({ read: 'deleteAction', args: [BRAND] })).status).toBe(400);
    expect((await post({ read: 'actions', args: ['x'] })).status).toBe(400);
    expect((await post({ read: 'actions', args: [BRAND, 'more'] })).status).toBe(400);
    expect((await post({ read: 'todayOverview', args: [BRAND, ['UTC']] })).status).toBe(400);
    user = null;
    expect((await post({ read: 'actions', args: [BRAND] })).status).toBe(401);
    expect(reads.getActions).not.toHaveBeenCalled();
    expect(reads.getTodayOverview).not.toHaveBeenCalled();
  });

  it("answers 500 without the read's own error", async () => {
    reads.getActions.mockRejectedValue(new Error('a detail'));
    const res = await post({ read: 'actions', args: [BRAND] });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Failed to load' });
  });
});
