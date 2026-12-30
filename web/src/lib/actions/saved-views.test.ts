import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Named views, through RLS (#4238, 00796). */

const BRAND = '11111111-1111-1111-1111-111111111111';
const USER = '22222222-2222-2222-2222-222222222222';
const VIEW = '44444444-4444-4444-4444-444444444444';
const RIVAL = '33333333-3333-3333-3333-333333333333';
const CONFIG = { filters: { performance: 'late', rival: RIVAL } };

type Call = { table: string; verb: string; row?: Record<string, unknown>; where: unknown[][] };
let calls: Call[];
let results: Record<string, { data?: unknown; count?: number; error?: { code?: string } | null }>;

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: USER } } }) },
    from: (table: string) => {
      const call: Call = { table, verb: 'select', where: [] };
      calls.push(call);
      const q = {
        select: (_: string, options?: { head?: boolean }) => {
          if (options?.head) call.verb = 'count';
          return q;
        },
        insert: (row: Record<string, unknown>) => ((call.verb = 'insert'), (call.row = row), q),
        update: (row: Record<string, unknown>) => ((call.verb = 'update'), (call.row = row), q),
        delete: () => ((call.verb = 'delete'), q),
        eq: (...w: unknown[]) => (call.where.push(w), q),
        is: (...w: unknown[]) => (call.where.push(w), q),
        in: (...w: unknown[]) => (call.where.push(w), q),
        order: () => q,
        single: () => q,
        then: (resolve: (v: unknown) => void) =>
          resolve({ data: null, error: null, ...results[`${table}.${call.verb}`] }),
      };
      return q;
    },
  })),
}));

const { createSavedView, deleteSavedView, getSavedViews, updateSavedView } =
  await import('./saved-views');

const row = { id: VIEW, name: 'Late', user_id: USER, config: CONFIG };

beforeEach(() => {
  calls = [];
  results = {};
});

describe('getSavedViews', () => {
  it("reads the views, and the names of the brand's own competitors in them", async () => {
    results['saved_views.select'] = {
      data: [row, { ...row, id: 'v2', user_id: null, config: null }],
    };
    results['competitors.select'] = { data: [{ id: RIVAL, name: 'Northwind' }] };
    expect(await getSavedViews(BRAND, 'prompts')).toEqual({
      views: [
        { id: VIEW, name: 'Late', shared: false, config: CONFIG },
        { id: 'v2', name: 'Late', shared: true, config: { filters: {} } },
      ],
      rivals: { [RIVAL]: 'Northwind' },
    });
    expect(calls[1].where).toContainEqual(['brand_id', BRAND]);
    await expect(getSavedViews('nope', 'prompts')).rejects.toThrow('invalid');
  });
});

describe('createSavedView', () => {
  const view = { name: ' Late ', shared: false, config: CONFIG };

  it("saves the person's own, or a shared one with no owner", async () => {
    results['saved_views.count'] = { count: 0 };
    results['saved_views.insert'] = { data: row };
    expect(await createSavedView(BRAND, 'prompts', view)).toMatchObject({ ok: true });
    expect(calls.at(-1)!.row).toMatchObject({ brand_id: BRAND, user_id: USER, name: 'Late' });
    await createSavedView(BRAND, 'prompts', { ...view, shared: true });
    expect(calls.at(-1)!.row).toMatchObject({ user_id: null, created_by: USER });
  });

  it('refuses an empty name, a config that is none, a full list and what RLS refused', async () => {
    const invalid = { ok: false, error: 'invalid' };
    expect(await createSavedView(BRAND, 'prompts', { ...view, name: ' ' })).toEqual(invalid);
    expect(
      await createSavedView(BRAND, 'prompts', { ...view, config: { filters: { a: 1 } } as never }),
    ).toEqual(invalid);
    expect(calls).toEqual([]);
    results['saved_views.count'] = { count: 30 };
    expect(await createSavedView(BRAND, 'prompts', view)).toEqual({ ok: false, error: 'full' });
    results['saved_views.count'] = { count: 0 };
    results['saved_views.insert'] = { error: { code: '42501' } };
    expect(await createSavedView(BRAND, 'prompts', { ...view, shared: true })).toEqual({
      ok: false,
      error: 'forbidden',
    });
  });
});

describe('updateSavedView and deleteSavedView', () => {
  it('change only what was asked, on that brand', async () => {
    results['saved_views.update'] = { data: [row] };
    await updateSavedView(BRAND, VIEW, { shared: true });
    const { row: written, where } = calls[0];
    expect(written).toMatchObject({ user_id: null });
    expect(written).not.toHaveProperty('config');
    expect(where).toEqual([
      ['brand_id', BRAND],
      ['id', VIEW],
    ]);
  });

  it('say so when the view is not theirs to write (no row matched)', async () => {
    results['saved_views.update'] = { data: [] };
    results['saved_views.delete'] = { data: [] };
    const refused = { ok: false, error: 'forbidden' };
    expect(await updateSavedView(BRAND, VIEW, { name: 'x' })).toEqual(refused);
    expect(await deleteSavedView(BRAND, VIEW)).toEqual(refused);
  });
});
