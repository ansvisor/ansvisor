// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createFakeSupabase, type FakeSupabase } from '@/lib/chat/testing/fake-supabase';
import { hashShareToken, newShareToken } from '@/lib/reports/share-link';
import {
  SHARE_LINK_ANSWERS_PER_HOUR,
  SHARE_LINK_REQUESTS_PER_MINUTE,
  answersFull,
  cleanSharedDraftHtml,
  hitShareLink,
  readSharedDraft,
} from './share-link';

/**
 * Client approval links (00606): a link opens its draft, read only where
 * the link's draft, brand and organization still match; none for a link
 * unknown, turned off or past its date, nor for a draft archived, gone or in
 * another workspace. Its page is cleaned again, and its requests and answers
 * are counted.
 */

const NOW = new Date('2026-12-10T09:00:00Z');
const TOKEN = newShareToken();

let fake: FakeSupabase;
const db = () => fake as unknown as SupabaseClient;

const link = (over: Record<string, unknown> = {}) => ({
  id: 'l1',
  draft_id: 'd1',
  brand_id: 'b1',
  organization_id: 'org1',
  token_hash: hashShareToken(TOKEN),
  created_at: '2026-12-01T09:00:00Z',
  expires_at: '2026-12-31T09:00:00Z',
  revoked_at: null,
  ...over,
});

beforeEach(() => {
  fake = createFakeSupabase();
  fake.tables.brands = [
    { id: 'b1', organization_id: 'org1' },
    { id: 'b2', organization_id: 'org2' },
  ];
  fake.tables.content_drafts = [
    {
      id: 'd1',
      brand_id: 'b1',
      title: 'Winter guide',
      body_html: '<h2>Pick a coat</h2><p>Warm <a href="https://example.com/coats">coats</a>.</p>',
      archived_at: null,
    },
    { id: 'd2', brand_id: 'b2', title: 'Other workspace', body_html: '<p>Secret</p>' },
  ];
  fake.tables.content_share_links = [link()];
  fake.tables.content_client_reviews = [];
});

describe('readSharedDraft', () => {
  it('opens the draft a live link points to, found by the token’s hash', async () => {
    const shared = await readSharedDraft(TOKEN, { db: db(), now: NOW });
    expect(shared).toMatchObject({
      linkId: 'l1',
      draftId: 'd1',
      brandId: 'b1',
      organizationId: 'org1',
      title: 'Winter guide',
      expiresAt: '2026-12-31T09:00:00Z',
      answer: null,
    });
    expect(shared?.html).toContain('<h2>Pick a coat</h2>');
  });

  it('opens nothing for a link turned off, past its date or unknown', async () => {
    for (const row of [
      link({ revoked_at: '2026-12-09T00:00:00Z' }),
      link({ expires_at: NOW.toISOString() }),
      link({ token_hash: hashShareToken(newShareToken()) }),
    ]) {
      fake.tables.content_share_links = [row];
      expect(await readSharedDraft(TOKEN, { db: db(), now: NOW })).toBeNull();
    }
  });

  it('never looks up a token not shaped like ours', async () => {
    expect(await readSharedDraft('nope', { db: db(), now: NOW })).toBeNull();
    expect(fake.log).toEqual([]);
  });

  it('opens nothing once the draft is archived or gone', async () => {
    fake.tables.content_drafts[0].archived_at = '2026-12-09T00:00:00Z';
    expect(await readSharedDraft(TOKEN, { db: db(), now: NOW })).toBeNull();
    fake.tables.content_drafts = [];
    expect(await readSharedDraft(TOKEN, { db: db(), now: NOW })).toBeNull();
  });

  it('opens nothing where the draft, brand or organization doesn’t match the link', async () => {
    // Another workspace's draft named by a link of this workspace's.
    fake.tables.content_share_links = [link({ draft_id: 'd2' })];
    expect(await readSharedDraft(TOKEN, { db: db(), now: NOW })).toBeNull();
    // The link's brand, moved to another organization.
    fake.tables.content_share_links = [link()];
    fake.tables.brands[0].organization_id = 'org2';
    expect(await readSharedDraft(TOKEN, { db: db(), now: NOW })).toBeNull();
    // A link made for another workspace's draft and brand, under this organization.
    fake.tables.brands[0].organization_id = 'org1';
    fake.tables.content_share_links = [
      link({ draft_id: 'd2', brand_id: 'b2', organization_id: 'org1' }),
    ];
    expect(await readSharedDraft(TOKEN, { db: db(), now: NOW })).toBeNull();
  });

  it('shows the last answer given through this link only', async () => {
    fake.tables.content_client_reviews = [
      {
        id: 'r1',
        draft_id: 'd1',
        link_id: 'l1',
        decision: 'changes_requested',
        created_at: '2026-12-08T10:00:00Z',
      },
      {
        id: 'r2',
        draft_id: 'd1',
        link_id: 'l1',
        decision: 'approved',
        created_at: '2026-12-09T10:00:00Z',
      },
      {
        id: 'r3',
        draft_id: 'd1',
        link_id: 'other',
        decision: 'changes_requested',
        created_at: '2026-12-09T11:00:00Z',
      },
    ];
    const shared = await readSharedDraft(TOKEN, { db: db(), now: NOW });
    expect(shared?.answer).toEqual({ decision: 'approved', createdAt: '2026-12-09T10:00:00Z' });
  });
});

describe('cleanSharedDraftHtml', () => {
  it('keeps the page and drops anything that could run', () => {
    const html = cleanSharedDraftHtml(
      '<h4>Size</h4><p onclick="steal()">Hi<script>steal()</script></p>' +
        '<a href="javascript:steal()">bad</a><img src="javascript:x"><iframe src="https://x"></iframe>' +
        '<script type="application/ld+json">{}</script>',
    );
    expect(html).toBe('<h3>Size</h3><p>Hi</p><a>bad</a>');
  });

  it('opens links in a new tab, with no referrer', () => {
    expect(cleanSharedDraftHtml('<a href="https://example.com/a?utm_source=x">A</a>')).toBe(
      '<a href="https://example.com/a" target="_blank" rel="noopener noreferrer nofollow">A</a>',
    );
  });
});

describe('hitShareLink', () => {
  let count: number;
  beforeEach(() => {
    count = 0;
    fake.rpcs.content_share_link_hit = (args) => {
      expect(args).toEqual({ p_link_id: 'l1', p_window_seconds: 60 });
      count += 1;
      return [{ hit_count: count, retry_after_seconds: 42 }];
    };
  });

  it(`lets ${SHARE_LINK_REQUESTS_PER_MINUTE} requests a minute through, then says when to retry`, async () => {
    for (let i = 0; i < SHARE_LINK_REQUESTS_PER_MINUTE; i++) {
      expect(await hitShareLink(db(), 'l1')).toEqual({ ok: true });
    }
    expect(await hitShareLink(db(), 'l1')).toEqual({ ok: false, retryAfterSeconds: 42 });
  });

  it('lets the request through when the count can’t be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    delete fake.rpcs.content_share_link_hit;
    expect(await hitShareLink(db(), 'l1')).toEqual({ ok: true });
  });
});

describe('answersFull', () => {
  const answer = (at: string) => ({ draft_id: 'd1', link_id: 'l1', created_at: at });

  it(`is full at ${SHARE_LINK_ANSWERS_PER_HOUR} answers through the link in the last hour`, async () => {
    fake.tables.content_client_reviews = [
      ...Array.from({ length: SHARE_LINK_ANSWERS_PER_HOUR - 1 }, () =>
        answer('2026-12-10T08:30:00Z'),
      ),
      // Older than the hour, and another link's: neither counts.
      answer('2026-12-10T07:59:00Z'),
      { ...answer('2026-12-10T08:45:00Z'), link_id: 'l2' },
    ];
    expect(await answersFull(db(), 'l1', NOW)).toBe(false);
    fake.tables.content_client_reviews.push(answer('2026-12-10T08:59:00Z'));
    expect(await answersFull(db(), 'l1', NOW)).toBe(true);
  });
});
