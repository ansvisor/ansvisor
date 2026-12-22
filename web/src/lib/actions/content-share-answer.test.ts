// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, type FakeSupabase } from '@/lib/chat/testing/fake-supabase';
import { hashShareToken, newShareToken } from '@/lib/reports/share-link';
import { SHARE_LINK_ANSWERS_PER_HOUR } from '@/lib/content/share-link';

/**
 * A client's answer on a shared draft (00606): approve, or ask for changes
 * with a comment, through the token only. The answer is written for the
 * link's own draft, never one named by the caller; a link that doesn't work,
 * another workspace's draft, a link over its limits and a read-only
 * workspace write nothing. No e-mail or contact details are taken.
 */

const holder = vi.hoisted(() => ({ fake: null as unknown }));
vi.mock('@/lib/supabase/admin', () => ({
  get supabaseAdmin() {
    return holder.fake;
  },
}));
const subscriptionActiveFor = vi.hoisted(() => vi.fn());
vi.mock('@/lib/mcp/subscription-gate', () => ({ subscriptionActiveFor }));

const { answerSharedDraft } = await import('./content-share-answer');

const TOKEN = newShareToken();
let fake: FakeSupabase;
let hits: number;

beforeEach(() => {
  fake = createFakeSupabase();
  holder.fake = fake;
  hits = 0;
  fake.rpcs.content_share_link_hit = () => {
    hits += 1;
    return [{ hit_count: hits, retry_after_seconds: 30 }];
  };
  fake.defaults.content_client_reviews = () => ({ created_at: '2026-12-10T09:00:00Z' });
  fake.tables.brands = [
    { id: 'b1', organization_id: 'org1' },
    { id: 'b2', organization_id: 'org2' },
  ];
  fake.tables.content_drafts = [
    { id: 'd1', brand_id: 'b1', title: 'Guide', body_html: '<p>Hi</p>', archived_at: null },
    { id: 'd2', brand_id: 'b2', title: 'Theirs', body_html: '<p>No</p>', archived_at: null },
  ];
  fake.tables.content_share_links = [
    {
      id: 'l1',
      draft_id: 'd1',
      brand_id: 'b1',
      organization_id: 'org1',
      token_hash: hashShareToken(TOKEN),
      expires_at: '2099-01-01T00:00:00Z',
      revoked_at: null,
    },
  ];
  fake.tables.content_client_reviews = [];
  subscriptionActiveFor.mockReset().mockResolvedValue(true);
});

const reviews = () => fake.tables.content_client_reviews;

describe('answerSharedDraft', () => {
  it('approves the link’s own draft, with an optional comment and name', async () => {
    const result = await answerSharedDraft(TOKEN, {
      decision: 'approved',
      comment: '  Looks good.  ',
      name: ' Ada ',
    });
    expect(result).toEqual({
      ok: true,
      answer: { decision: 'approved', createdAt: '2026-12-10T09:00:00Z' },
    });
    expect(reviews()).toHaveLength(1);
    expect(reviews()[0]).toMatchObject({
      draft_id: 'd1',
      link_id: 'l1',
      decision: 'approved',
      comment: 'Looks good.',
      reviewer_name: 'Ada',
    });
    // Only these columns: no e-mail or contact details, ever.
    expect(Object.keys(reviews()[0]).sort()).toEqual(
      ['comment', 'created_at', 'decision', 'draft_id', 'id', 'link_id', 'reviewer_name'].sort(),
    );
    expect(subscriptionActiveFor).toHaveBeenCalledWith('org1');
  });

  it('asks for changes with a comment, and keeps no name when none is given', async () => {
    const result = await answerSharedDraft(TOKEN, {
      decision: 'changes_requested',
      comment: 'Shorten the intro.',
      name: '   ',
    });
    expect(result.ok).toBe(true);
    expect(reviews()[0]).toMatchObject({
      decision: 'changes_requested',
      comment: 'Shorten the intro.',
      reviewer_name: null,
    });
  });

  it('refuses changes asked without a comment, words too long, or another answer', async () => {
    for (const input of [
      { decision: 'changes_requested', comment: '   ', name: '' },
      { decision: 'approved', comment: 'x'.repeat(2001), name: '' },
      { decision: 'approved', comment: '', name: 'x'.repeat(81) },
      { decision: 'published', comment: '', name: '' },
    ]) {
      expect(await answerSharedDraft(TOKEN, input as never)).toEqual({
        ok: false,
        failure: 'invalid',
      });
    }
    expect(reviews()).toEqual([]);
    expect(fake.log).toEqual([]);
  });

  it('writes nothing through a link turned off, past its date or unknown', async () => {
    const answer = { decision: 'approved' as const, comment: '', name: '' };
    fake.tables.content_share_links[0].revoked_at = '2026-12-09T00:00:00Z';
    expect(await answerSharedDraft(TOKEN, answer)).toEqual({ ok: false, failure: 'unavailable' });
    fake.tables.content_share_links[0].revoked_at = null;
    fake.tables.content_share_links[0].expires_at = '2026-01-01T00:00:00Z';
    expect(await answerSharedDraft(TOKEN, answer)).toEqual({ ok: false, failure: 'unavailable' });
    expect(await answerSharedDraft(newShareToken(), answer)).toEqual({
      ok: false,
      failure: 'unavailable',
    });
    expect(reviews()).toEqual([]);
  });

  it('never answers another workspace’s draft: a mismatch is not found', async () => {
    fake.tables.content_share_links[0].draft_id = 'd2';
    const result = await answerSharedDraft(TOKEN, {
      decision: 'approved',
      comment: '',
      name: '',
    });
    expect(result).toEqual({ ok: false, failure: 'unavailable' });
    expect(reviews()).toEqual([]);
  });

  it('refuses a link over its request limit, or its answers for the hour', async () => {
    const answer = { decision: 'approved' as const, comment: '', name: '' };
    hits = 60;
    expect(await answerSharedDraft(TOKEN, answer)).toEqual({ ok: false, failure: 'rateLimited' });
    expect(reviews()).toEqual([]);

    hits = 0;
    fake.tables.content_client_reviews = Array.from(
      { length: SHARE_LINK_ANSWERS_PER_HOUR },
      () => ({ draft_id: 'd1', link_id: 'l1', created_at: new Date().toISOString() }),
    );
    expect(await answerSharedDraft(TOKEN, answer)).toEqual({ ok: false, failure: 'rateLimited' });
    expect(reviews()).toHaveLength(SHARE_LINK_ANSWERS_PER_HOUR);
  });

  it('writes nothing while the workspace is read-only', async () => {
    subscriptionActiveFor.mockResolvedValue(false);
    const result = await answerSharedDraft(TOKEN, {
      decision: 'approved',
      comment: '',
      name: '',
    });
    expect(result).toEqual({ ok: false, failure: 'readOnly' });
    expect(reviews()).toEqual([]);
  });
});
