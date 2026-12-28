// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * POST /api/activity/transfers (#3891): a browser's own export or import in
 * the activity log, as the person signed in, for a brand of their own
 * workspace, and nothing more than its kind, format and rows.
 */

const BRAND = '22222222-2222-4222-8222-222222222222';
const state = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  brandOrg: 'org-1' as string | null,
  personOrg: 'org-1',
}));
const log = vi.hoisted(() => ({ logExport: vi.fn(), logImport: vi.fn() }));
vi.mock('@/lib/activity-log/usage', () => log);
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => {
          const org = table === 'brands' ? state.brandOrg : state.personOrg;
          return { data: org ? { organization_id: org } : null, error: null };
        },
      };
      return query;
    },
  }),
}));

const { POST } = await import('./route');
const post = async (body: unknown) =>
  (
    await POST(
      new Request('http://localhost/api/activity/transfers', {
        method: 'POST',
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
    )
  ).status;
const file = { direction: 'export', brandId: BRAND, kind: 'prompts', format: 'csv', rows: 12 };

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(state, { user: { id: 'u1' }, brandOrg: 'org-1', personOrg: 'org-1' });
});

describe('POST /api/activity/transfers', () => {
  it('logs an export and an import as the person signed in', async () => {
    expect(await post(file)).toBe(204);
    expect(await post({ direction: 'import', brandId: BRAND, kind: 'competitors', rows: 3 })).toBe(
      204,
    );
    const who = { organizationId: 'org-1', brandId: BRAND, userId: 'u1' };
    expect(log.logExport).toHaveBeenCalledExactlyOnceWith({
      ...who,
      kind: 'prompts',
      format: 'csv',
      rows: 12,
    });
    expect(log.logImport).toHaveBeenCalledExactlyOnceWith({ ...who, kind: 'competitors', rows: 3 });
  });

  it.each([
    ['not JSON', '{'],
    ['an unknown kind', { ...file, kind: 'passwords' }],
    ['an unknown format', { ...file, format: 'exe' }],
    ['rows that are no count', { ...file, rows: -1 }],
    ['a file name', { ...file, fileName: 'q4.csv' }],
    ['no brand', { ...file, brandId: null }],
    [
      'an import the server logs itself',
      { direction: 'import', brandId: BRAND, kind: 'keywords', rows: 1 },
    ],
  ])('refuses %s', async (_, body) => {
    expect(await post(body)).toBe(400);
    expect(log.logExport).not.toHaveBeenCalled();
    expect(log.logImport).not.toHaveBeenCalled();
  });

  it('logs nothing signed out, or for a brand not in the person’s workspace', async () => {
    state.user = null;
    expect(await post(file)).toBe(401);
    state.user = { id: 'u1' };
    state.brandOrg = null;
    expect(await post(file)).toBe(404);
    state.brandOrg = 'org-2';
    expect(await post(file)).toBe(404);
    expect(log.logExport).not.toHaveBeenCalled();
  });
});
