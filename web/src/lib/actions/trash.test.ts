import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Settings › Trash's actions (#4240): the plan is checked before a prompt comes back. */

const ID = '11111111-1111-4111-8111-111111111111';
const BRAND = '22222222-2222-4222-8222-222222222222';
const ITEM = '33333333-3333-4333-8333-333333333333';

let item: Record<string, unknown> | null;
let used: number;
let org: Record<string, unknown>;
let where: [string, unknown][];
let deleted: { id: string }[];
const rpc = vi.fn();
const settle = vi.fn();
const assertWritable = vi.fn();

vi.mock('@/lib/subscription-guard', () => ({
  assertWritable: (...args: unknown[]) => assertWritable(...args),
}));
vi.mock('@/lib/guards/plan-guard', () => ({
  getOrgPlan: async () => ({ id: 'enterprise', features: [] }),
}));
vi.mock('@/lib/pitch-usage', () => ({
  brandPromptRoom: async () => ({ plan: { max: 10 }, usage: { total: used } }),
}));
vi.mock('@/lib/prompt-locations', async (original) => ({
  ...(await original<typeof import('@/lib/prompt-locations')>()),
  placeNewPrompt: (plan: { max: number }, inUse: number, locations: number) =>
    inUse + locations > plan.max ? 'wait' : 'track',
}));
vi.mock('@/lib/prompt-writes', () => ({
  getBrandContext: async () => ({ organizationId: 'org', region: 'US' }),
  settleOrgSlots: (...args: unknown[]) => settle(...args),
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    rpc: (...args: unknown[]) => rpc(...args),
    from: (table: string) => {
      const q = {
        select: () => q,
        delete: () => q,
        eq: (column: string, value: unknown) => (
          table === 'trash_items' && where.push([column, value]),
          q
        ),
        in: (column: string, value: unknown) => (where.push([column, value]), q),
        maybeSingle: async () => ({ data: table === 'organizations' ? org : item, error: null }),
        then: (resolve: (v: unknown) => void) => resolve({ data: deleted, error: null }),
      };
      return q;
    },
  })),
}));

const { deleteTrashItems, restoreTrashItem } = await import('./trash');

const prompt = (detail = {}) => ({
  id: ID,
  kind: 'prompt',
  brand_id: BRAND,
  detail: {
    active: true,
    regions: ['US', 'DE'],
    daily_runs: 1,
    tracking_frequency: 'daily',
    ...detail,
  },
});

beforeEach(() => {
  item = prompt();
  used = 0;
  org = { max_daily_runs: 4, weekly_tracking: 'on' };
  where = [];
  deleted = [];
  settle.mockReset();
  assertWritable.mockReset();
  rpc.mockReset().mockResolvedValue({ data: { waiting: false, lost_topic: false }, error: null });
});

describe('restoreTrashItem', () => {
  it('brings a prompt back tracked while its locations fit the plan', async () => {
    used = 8;
    expect(await restoreTrashItem({ id: ID })).toEqual({
      ok: true,
      kind: 'prompt',
      waiting: false,
      lostTopic: false,
    });
    expect(assertWritable).toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledExactlyOnceWith('trash_restore', { p_trash: ID, p_wait: false });
    expect(settle).toHaveBeenCalledWith('org');
  });

  it('brings it back waiting for a spot when they do not', async () => {
    used = 9;
    rpc.mockResolvedValue({ data: { waiting: true, lost_topic: true }, error: null });
    expect(await restoreTrashItem({ id: ID })).toMatchObject({ waiting: true, lostTopic: true });
    expect(rpc).toHaveBeenCalledWith('trash_restore', { p_trash: ID, p_wait: true });
    expect(settle).not.toHaveBeenCalled();
  });

  it('counts each run a day, no more than the workspace may have now', async () => {
    item = prompt({ daily_runs: 3 });
    used = 5;
    await restoreTrashItem({ id: ID });
    expect(rpc).toHaveBeenLastCalledWith('trash_restore', { p_trash: ID, p_wait: true });
    used = 4;
    await restoreTrashItem({ id: ID });
    expect(rpc).toHaveBeenLastCalledWith('trash_restore', { p_trash: ID, p_wait: false });
    org.max_daily_runs = 1;
    used = 8;
    await restoreTrashItem({ id: ID });
    expect(rpc).toHaveBeenLastCalledWith('trash_restore', { p_trash: ID, p_wait: false });
  });

  it('counts a weekly prompt as a fifth, where weekly tracking is on', async () => {
    item = prompt({ regions: ['US', 'DE', 'FR', 'GB', 'TR'], tracking_frequency: 'weekly' });
    used = 9;
    await restoreTrashItem({ id: ID });
    expect(rpc).toHaveBeenLastCalledWith('trash_restore', { p_trash: ID, p_wait: false });
    org.weekly_tracking = 'off';
    await restoreTrashItem({ id: ID });
    expect(rpc).toHaveBeenLastCalledWith('trash_restore', { p_trash: ID, p_wait: true });
  });

  it('says when the role or the time limit stopped it', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'Your role…' } });
    expect(await restoreTrashItem({ id: ID })).toEqual({ ok: false, reason: 'role' });
    rpc.mockResolvedValue({ data: null, error: { code: '57014', message: 'canceling' } });
    expect(await restoreTrashItem({ id: ID })).toEqual({ ok: false, reason: 'too_long' });
  });

  it('asks no room for a paused prompt, a topic or a draft', async () => {
    used = 10;
    for (const one of [prompt({ active: false }), { ...prompt(), kind: 'topic', detail: {} }]) {
      item = one;
      await restoreTrashItem({ id: ID });
      expect(rpc).toHaveBeenLastCalledWith('trash_restore', { p_trash: ID, p_wait: false });
    }
  });

  it('finds the thing just deleted, for Undo', async () => {
    await restoreTrashItem({ kind: 'content', itemId: ITEM });
    expect(where).toEqual([
      ['kind', 'content'],
      ['item_id', ITEM],
    ]);
  });

  it('says when it is gone, or not the person’s to restore', async () => {
    item = null;
    expect(await restoreTrashItem({ id: ID })).toEqual({ ok: false, reason: 'gone' });
    expect(rpc).not.toHaveBeenCalled();
    item = prompt();
    rpc.mockResolvedValue({ data: null, error: null });
    expect(await restoreTrashItem({ id: ID })).toEqual({ ok: false, reason: 'gone' });
    rpc.mockResolvedValue({ data: null, error: { message: 'timeout' } });
    expect(await restoreTrashItem({ id: ID })).toEqual({ ok: false, reason: 'failed' });
    expect(await restoreTrashItem({ id: 'nope' })).toEqual({ ok: false, reason: 'gone' });
  });
});

describe('deleteTrashItems', () => {
  it('counts what the policies let go, and refuses a list too long', async () => {
    deleted = [{ id: ID }];
    expect(await deleteTrashItems([ID, ITEM])).toEqual({ ok: true, deleted: 1 });
    expect(where).toEqual([['id', [ID, ITEM]]]);
    expect(await deleteTrashItems([])).toEqual({ ok: false });
    expect(await deleteTrashItems(Array(51).fill(ID))).toEqual({ ok: false });
  });
});
