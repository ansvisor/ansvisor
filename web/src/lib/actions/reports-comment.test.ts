// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const user = vi.hoisted(() => ({
  manager: true,
  report: { id: 'r1', brand_id: 'b1' } as { id: string; brand_id: string } | null,
  access: true,
}));
const writable = vi.hoisted(() => vi.fn(async (_opts?: unknown) => undefined));
const adminWrites = vi.hoisted(() => ({ calls: [] as unknown[][] }));

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({ data: user.report, error: null }),
      };
      return chain;
    },
    rpc: async () => ({ data: user.access, error: null }),
  }),
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      let row = {};
      const chain = {
        update: (values: object) => {
          adminWrites.calls.push([table, 'update', values]);
          row = { ...values, brands: { organizations: { name: 'Acme' } } };
          return chain;
        },
        eq: (column: string, value: unknown) => {
          adminWrites.calls.push([table, 'eq', column, value]);
          return chain;
        },
        select: async () => ({ data: [row], error: null }),
      };
      return chain;
    },
  },
}));
vi.mock('@/lib/session-role', () => ({ isManager: async () => user.manager }));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable: writable }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const { saveReportComment } = await import('./reports');

beforeEach(() => {
  user.manager = true;
  user.report = { id: 'r1', brand_id: 'b1' };
  user.access = true;
  writable.mockReset().mockResolvedValue(undefined);
  adminWrites.calls = [];
});

describe('saveReportComment (#4266)', () => {
  it('writes the comment alone, held to the report and its brand, after every check', async () => {
    const saved = await saveReportComment('r1', ' Up by 12 points. ');
    expect(saved).toEqual({
      ok: true,
      comment: { text: 'Up by 12 points.', updatedAt: expect.any(String), workspace: 'Acme' },
    });
    expect(writable).toHaveBeenNthCalledWith(1);
    expect(writable).toHaveBeenNthCalledWith(2, { brandId: 'b1' });
    expect(adminWrites.calls).toEqual([
      [
        'reports',
        'update',
        { comment: 'Up by 12 points.', comment_updated_at: expect.any(String) },
      ],
      ['reports', 'eq', 'id', 'r1'],
      ['reports', 'eq', 'brand_id', 'b1'],
    ]);
  });

  it('removes it when the text is empty', async () => {
    expect(await saveReportComment('r1', ' \n ')).toEqual({ ok: true, comment: null });
    expect(adminWrites.calls[0]).toEqual([
      'reports',
      'update',
      { comment: null, comment_updated_at: null },
    ]);
  });

  it('writes nothing for an Analyst, a report or a brand the person can’t see', async () => {
    user.manager = false;
    expect(await saveReportComment('r1', 'Hi')).toEqual({ ok: false });
    user.manager = true;
    user.report = null;
    expect(await saveReportComment('r9', 'Hi')).toEqual({ ok: false });
    user.report = { id: 'r1', brand_id: 'b1' };
    user.access = false;
    expect(await saveReportComment('r1', 'Hi')).toEqual({ ok: false });
    expect(adminWrites.calls).toEqual([]);
  });

  it('writes nothing over 1,500 characters, or in a workspace that can’t write', async () => {
    expect(await saveReportComment('r1', 'x'.repeat(1501))).toEqual({ ok: false });
    writable.mockRejectedValueOnce(new Error('read only'));
    await expect(saveReportComment('r1', 'Hi')).rejects.toThrow('read only');
    expect(adminWrites.calls).toEqual([]);
  });
});
