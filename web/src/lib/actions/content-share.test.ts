// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, type FakeSupabase } from '@/lib/chat/testing/fake-supabase';
import { hashShareToken } from '@/lib/reports/share-link';

/**
 * Client approval links' actions (00606): only an Admin or a Manager who can
 * reach the draft's brand makes, lists or turns off a link; the plan is
 * checked first; only the token's hash is stored, with the draft's brand and
 * organization, and the address shows once. Anyone who can read the draft
 * reads its client's answers.
 */

const DRAFT = '2f1d1c52-0f7a-4c1e-9b8a-5d6e7f8a9b0c';
const LINK = '7a1d1c52-0f7a-4c1e-9b8a-5d6e7f8a9b0c';

let manager: boolean;
let draft: Record<string, unknown> | null;
let brandAllowed: boolean;
let reviews: Record<string, unknown>[];
let reviewFilters: [string, unknown][];
let fake: FakeSupabase;

const logShareLink = vi.hoisted(() => vi.fn());
vi.mock('@/lib/activity-log/connections', () => ({ logShareLink }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: (table: string) => {
      if (table === 'content_client_reviews') {
        const chain = {
          select: () => chain,
          eq: (column: string, value: unknown) => (reviewFilters.push([column, value]), chain),
          order: () => chain,
          limit: async () => ({ data: reviews, error: null }),
        };
        return chain;
      }
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({ data: draft, error: null }),
      };
      return chain;
    },
    rpc: async () => ({ data: brandAllowed, error: null }),
  }),
}));
vi.mock('@/lib/session-role', () => ({ isManager: async () => manager }));
const assertWritable = vi.hoisted(() => vi.fn());
vi.mock('@/lib/subscription-guard', () => ({ assertWritable }));
const holder = vi.hoisted(() => ({ fake: null as unknown }));
vi.mock('@/lib/supabase/admin', () => ({
  get supabaseAdmin() {
    return holder.fake;
  },
}));

const { createDraftShareLink, getDraftClientReviews, getDraftShareLinks, revokeDraftShareLink } =
  await import('./content-share');

beforeEach(() => {
  manager = true;
  brandAllowed = true;
  draft = { id: DRAFT, brand_id: 'b1', archived_at: null, brands: { organization_id: 'org1' } };
  reviews = [];
  reviewFilters = [];
  fake = createFakeSupabase();
  holder.fake = fake;
  fake.tables.content_share_links = [];
  assertWritable.mockReset();
});

const links = () => fake.tables.content_share_links;

describe('createDraftShareLink', () => {
  it('stores only the token’s hash, with the draft’s brand and organization, and shows the address once', async () => {
    const made = await createDraftShareLink(DRAFT, 30);
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    const token = made.path.replace('/share/content/', '');
    expect(made.path).toMatch(/^\/share\/content\/[A-Za-z0-9_-]{32}$/);
    expect(links()).toHaveLength(1);
    expect(links()[0]).toMatchObject({
      draft_id: DRAFT,
      brand_id: 'b1',
      organization_id: 'org1',
      token_hash: hashShareToken(token),
      created_by: 'u1',
    });
    expect(JSON.stringify(links()[0])).not.toContain(token);
    const days =
      (Date.parse(links()[0].expires_at as string) - Date.parse(links()[0].created_at as string)) /
      86_400_000;
    expect(days).toBe(30);
    expect(made.link).toMatchObject({ revokedAt: null });
    // The plan first, then the demo brand.
    expect(assertWritable).toHaveBeenNthCalledWith(1);
    expect(assertWritable).toHaveBeenNthCalledWith(2, { brandId: 'b1' });
  });

  it('refuses someone who isn’t a manager, or can’t reach the brand, or a draft not found', async () => {
    manager = false;
    expect(await createDraftShareLink(DRAFT, 7)).toEqual({ ok: false, failure: 'notAllowed' });
    manager = true;
    brandAllowed = false;
    expect(await createDraftShareLink(DRAFT, 7)).toEqual({ ok: false, failure: 'notAllowed' });
    brandAllowed = true;
    draft = null; // another workspace's draft: RLS reads none
    expect(await createDraftShareLink(DRAFT, 7)).toEqual({ ok: false, failure: 'notAllowed' });
    expect(await createDraftShareLink('not-a-draft', 7)).toEqual({
      ok: false,
      failure: 'notAllowed',
    });
    expect(links()).toEqual([]);
  });

  it('refuses a length not offered, and an archived draft', async () => {
    expect(await createDraftShareLink(DRAFT, 365)).toEqual({ ok: false, failure: 'invalid' });
    draft = { ...draft, archived_at: '2026-12-09T00:00:00Z' };
    expect(await createDraftShareLink(DRAFT, 7)).toEqual({ ok: false, failure: 'archived' });
    expect(links()).toEqual([]);
  });

  it('writes nothing while read-only', async () => {
    assertWritable.mockRejectedValueOnce(new Error('read-only'));
    await expect(createDraftShareLink(DRAFT, 7)).rejects.toThrow('read-only');
    expect(links()).toEqual([]);
  });
});

describe('getDraftShareLinks', () => {
  beforeEach(() => {
    fake.tables.content_share_links = [
      {
        id: 'l1',
        draft_id: DRAFT,
        brand_id: 'b1',
        organization_id: 'org1',
        token_hash: 'h1',
        created_at: '2026-12-01T00:00:00Z',
        expires_at: '2026-12-31T00:00:00Z',
        revoked_at: null,
      },
      {
        id: 'l2',
        draft_id: DRAFT,
        brand_id: 'b1',
        organization_id: 'org1',
        token_hash: 'h2',
        created_at: '2026-12-05T00:00:00Z',
        expires_at: '2026-12-12T00:00:00Z',
        revoked_at: '2026-12-06T00:00:00Z',
      },
      // Another workspace's link on the same draft id: never listed.
      {
        id: 'l3',
        draft_id: DRAFT,
        brand_id: 'b9',
        organization_id: 'org9',
        token_hash: 'h3',
        created_at: '2026-12-07T00:00:00Z',
        expires_at: '2026-12-31T00:00:00Z',
        revoked_at: null,
      },
    ];
  });

  it('lists the draft’s links newest first, without their tokens', async () => {
    expect(await getDraftShareLinks(DRAFT)).toEqual([
      {
        id: 'l2',
        createdAt: '2026-12-05T00:00:00Z',
        expiresAt: '2026-12-12T00:00:00Z',
        revokedAt: '2026-12-06T00:00:00Z',
      },
      {
        id: 'l1',
        createdAt: '2026-12-01T00:00:00Z',
        expiresAt: '2026-12-31T00:00:00Z',
        revokedAt: null,
      },
    ]);
  });

  it('lists none for someone who can’t manage the draft', async () => {
    manager = false;
    expect(await getDraftShareLinks(DRAFT)).toEqual([]);
  });
});

describe('revokeDraftShareLink', () => {
  beforeEach(() => {
    fake.tables.content_share_links = [
      { id: LINK, draft_id: DRAFT, brand_id: 'b1', organization_id: 'org1', revoked_at: null },
      {
        id: 'b2b2b2b2-0f7a-4c1e-9b8a-5d6e7f8a9b0c',
        draft_id: 'another-draft',
        revoked_at: null,
      },
    ];
  });

  it('turns a live link of the draft off at once', async () => {
    expect(await revokeDraftShareLink(DRAFT, LINK)).toBe(true);
    expect(links()[0].revoked_at).toEqual(expect.any(String));
    // Already off: nothing to turn off.
    expect(await revokeDraftShareLink(DRAFT, LINK)).toBe(false);
    expect(assertWritable).toHaveBeenCalledWith({ brandId: 'b1' });
  });

  it('never turns off another draft’s link, or one for someone not allowed', async () => {
    expect(await revokeDraftShareLink(DRAFT, 'b2b2b2b2-0f7a-4c1e-9b8a-5d6e7f8a9b0c')).toBe(false);
    expect(links()[1].revoked_at).toBeNull();
    manager = false;
    expect(await revokeDraftShareLink(DRAFT, LINK)).toBe(false);
    expect(links()[0].revoked_at).toBeNull();
  });
});

describe('getDraftClientReviews', () => {
  it('reads the draft’s answers through the member’s session, newest first', async () => {
    reviews = [
      {
        id: 'r2',
        decision: 'changes_requested',
        comment: 'Shorten the intro.',
        reviewer_name: 'Ada',
        created_at: '2026-12-10T09:00:00Z',
      },
      { id: 'r1', decision: 'approved', comment: '', reviewer_name: null, created_at: 'x' },
      { id: 'r0', decision: 'unknown', comment: '', reviewer_name: null, created_at: 'y' },
    ];
    expect(await getDraftClientReviews(DRAFT)).toEqual([
      {
        id: 'r2',
        decision: 'changes_requested',
        comment: 'Shorten the intro.',
        reviewerName: 'Ada',
        createdAt: '2026-12-10T09:00:00Z',
      },
      { id: 'r1', decision: 'approved', comment: '', reviewerName: null, createdAt: 'x' },
    ]);
    expect(reviewFilters).toEqual([['draft_id', DRAFT]]);
  });

  it('reads nothing for an id that isn’t a draft’s', async () => {
    expect(await getDraftClientReviews('nope')).toEqual([]);
    expect(reviewFilters).toEqual([]);
  });
});
