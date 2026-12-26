// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hashShareToken } from '@/lib/reports/share-link';

/**
 * Report share links' actions (00599): only an Admin or a Manager who can
 * reach the report's brand makes, lists or turns off a link; the plan is
 * checked first; only the token's hash is stored, and the address shows once.
 */

let manager: boolean;
let report: { id: string; brand_id: string } | null;
let brandAllowed: boolean;
let inserted: Record<string, unknown>[];
let updated: { row: Record<string, unknown>; filters: [string, unknown][] }[];
let listed: [string, unknown][][];
let updatedCount: number;

const logShareLink = vi.hoisted(() => vi.fn());
vi.mock('@/lib/activity-log/connections', () => ({ logShareLink }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({ data: report, error: null }),
      };
      return chain;
    },
    rpc: async () => ({ data: brandAllowed, error: null }),
  }),
}));
vi.mock('@/lib/session-role', () => ({ isManager: async () => manager }));
const assertWritable = vi.hoisted(() => vi.fn());
vi.mock('@/lib/subscription-guard', () => ({ assertWritable }));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: () => ({
      insert: (row: Record<string, unknown>) => {
        inserted.push(row);
        return {
          select: () => ({
            single: async () => ({
              data: { id: 'l1', created_at: row.created_at, expires_at: row.expires_at },
              error: null,
            }),
          }),
        };
      },
      update: (row: Record<string, unknown>) => {
        const entry = { row, filters: [] as [string, unknown][] };
        updated.push(entry);
        const chain = {
          eq: (column: string, value: unknown) => {
            entry.filters.push([column, value]);
            return chain;
          },
          is: (column: string, value: unknown) => {
            entry.filters.push([column, value]);
            return chain;
          },
          select: async () => ({
            data: Array.from({ length: updatedCount }, () => ({ id: 'l1' })),
            error: null,
          }),
        };
        return chain;
      },
      select: () => {
        const filters: [string, unknown][] = [];
        listed.push(filters);
        const chain = {
          eq: (column: string, value: unknown) => {
            filters.push([column, value]);
            return chain;
          },
          order: () => chain,
          limit: async () => ({
            data: [
              {
                id: 'l1',
                created_at: '2026-12-01T00:00:00Z',
                expires_at: '2026-12-31T00:00:00Z',
                revoked_at: null,
              },
            ],
            error: null,
          }),
        };
        return chain;
      },
    }),
  },
}));

const actions = await import('./report-share');

beforeEach(() => {
  manager = true;
  report = { id: 'r1', brand_id: 'b1' };
  brandAllowed = true;
  inserted = [];
  updated = [];
  listed = [];
  updatedCount = 1;
  assertWritable.mockReset();
  logShareLink.mockReset();
});

describe('createReportShareLink', () => {
  it('stores only the hash and returns the address once', async () => {
    const made = await actions.createReportShareLink('r1', 30);
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    const token = made.path.replace('/share/report/', '');
    expect(token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(inserted).toEqual([
      expect.objectContaining({
        report_id: 'r1',
        token_hash: hashShareToken(token),
        created_by: 'u1',
      }),
    ]);
    expect(JSON.stringify(inserted)).not.toContain(token);
    // In the activity log without its address (#3891).
    expect(logShareLink).toHaveBeenCalledExactlyOnceWith(
      'created',
      expect.objectContaining({
        id: 'l1',
        brandId: 'b1',
        actorId: 'u1',
        kind: 'report',
        days: 30,
      }),
    );
    expect(JSON.stringify(logShareLink.mock.calls)).not.toContain(token);
    const days = (Date.parse(made.link.expiresAt) - Date.parse(made.link.createdAt)) / 86_400_000;
    expect(days).toBe(30);
    // The plan first, then the report's brand (the demo brand is refused).
    expect(assertWritable.mock.calls).toEqual([[], [{ brandId: 'b1' }]]);
  });

  it('refuses a length not offered', async () => {
    expect(await actions.createReportShareLink('r1', 365)).toEqual({
      ok: false,
      failure: 'invalid',
    });
    expect(inserted).toHaveLength(0);
  });

  it('refuses someone who is not a manager, a report not theirs, or a brand out of reach', async () => {
    for (const setup of [
      () => (manager = false),
      () => (report = null),
      () => (brandAllowed = false),
    ]) {
      manager = true;
      report = { id: 'r1', brand_id: 'b1' };
      brandAllowed = true;
      setup();
      expect(await actions.createReportShareLink('r1', 7)).toEqual({
        ok: false,
        failure: 'notAllowed',
      });
    }
    expect(inserted).toHaveLength(0);
  });

  it('stops while the workspace is read-only', async () => {
    assertWritable.mockRejectedValueOnce(new Error('read-only'));
    await expect(actions.createReportShareLink('r1', 7)).rejects.toThrow('read-only');
    expect(inserted).toHaveLength(0);
  });
});

describe('revokeReportShareLink', () => {
  it('turns off a live link of that report only', async () => {
    expect(await actions.revokeReportShareLink('r1', 'l1')).toBe(true);
    expect(updated[0].row).toHaveProperty('revoked_at');
    expect(logShareLink).toHaveBeenCalledExactlyOnceWith(
      'revoked',
      expect.objectContaining({ id: 'l1', brandId: 'b1', actorId: 'u1', kind: 'report' }),
    );
    expect(updated[0].filters).toEqual([
      ['id', 'l1'],
      ['report_id', 'r1'],
      ['revoked_at', null],
    ]);
  });

  it('turns off nothing for someone who cannot manage the report', async () => {
    manager = false;
    expect(await actions.revokeReportShareLink('r1', 'l1')).toBe(false);
    expect(updated).toHaveLength(0);
  });

  it('says so when no live link matched', async () => {
    updatedCount = 0;
    expect(await actions.revokeReportShareLink('r1', 'other')).toBe(false);
    expect(logShareLink).not.toHaveBeenCalled();
  });
});

describe('getReportShareLinks', () => {
  it('lists the report’s links without tokens', async () => {
    expect(await actions.getReportShareLinks('r1')).toEqual([
      {
        id: 'l1',
        createdAt: '2026-12-01T00:00:00Z',
        expiresAt: '2026-12-31T00:00:00Z',
        revokedAt: null,
      },
    ]);
    expect(listed[0]).toEqual([['report_id', 'r1']]);
  });

  it('lists nothing for someone who cannot manage the report', async () => {
    brandAllowed = false;
    expect(await actions.getReportShareLinks('r1')).toEqual([]);
    expect(listed).toHaveLength(0);
  });
});
