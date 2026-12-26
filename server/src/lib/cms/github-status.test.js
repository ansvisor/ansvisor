import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectorHttpError } from '../../connectors/http.js';

/**
 * Pages sent to GitHub, merged since (#3473; 00695): a merged pull request
 * is the page published at the brand's live address; one closed unmerged,
 * or gone, closes its send; one open stays as it is.
 */

let connection;
let sends;
const updates = [];
vi.mock('../../config/supabase.js', () => ({
  default: {
    from: (table) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        not: () => chain,
        gte: () => chain,
        order: () => chain,
        limit: () => chain,
        update: (row) => (updates.push({ table, row }), chain),
        maybeSingle: async () => ({ data: connection, error: null }),
        then: (resolve) =>
          resolve({ data: table === 'content_draft_deliveries' ? sends : null, error: null }),
      };
      return chain;
    },
  },
}));
vi.mock('../logger.js', () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock('../active-subscriptions.js', () => ({
  onlyTrackedBrands: (q) => q,
  trackedBrandColumns: () => 'id',
}));
vi.mock('../catalog/credentials.js', () => ({ credentialsConfigured: () => true }));
let credentials;
vi.mock('./credentials.js', () => ({ readCmsCredentials: async () => credentials }));
const markDeliveryPublished = vi.fn();
vi.mock('../content-published.js', () => ({
  markDeliveryPublished: (...args) => markDeliveryPublished(...args),
}));

const { checkGitHubPublished } = await import('./github-status.js');
const { defaultSettings } = await import('./github-markdown.js');

const pulls = {};
const request = vi.fn(async (url) => {
  const n = new URL(url).pathname.split('/').pop();
  const answer = pulls[n];
  if (answer instanceof Error) throw answer;
  if (!answer) throw new ConnectorHttpError('http_error', 'x', { status: 404 });
  return { status: 200, headers: {}, data: { number: Number(n), html_url: 'u', ...answer } };
});

beforeEach(() => {
  credentials = { token: `github_pat_${'D'.repeat(40)}` };
  updates.length = 0;
  markDeliveryPublished.mockReset();
  request.mockClear();
  for (const k of Object.keys(pulls)) delete pulls[k];
  connection = {
    id: 'cn1',
    status: 'connected',
    site_name: 'acme/website',
    account: 'acme-content',
    field_map: {
      ...defaultSettings({ branch: 'main', framework: 'jekyll', domain: 'acme.com' }),
      liveUrl: 'https://acme.com/{year}/{month}/{slug}',
    },
    updated_at: 't',
  };
  sends = [
    {
      id: 's1',
      draft_id: 'a',
      status: 'sent',
      slug: 'merged-page',
      external_id: '1',
      sent_at: '2027-01-12T00:00:00Z',
    },
    {
      id: 's2',
      draft_id: 'b',
      status: 'sent',
      slug: 'closed-page',
      external_id: '2',
      sent_at: '2027-01-12T00:00:00Z',
    },
    {
      id: 's3',
      draft_id: 'c',
      status: 'sent',
      slug: 'open-page',
      external_id: '3',
      sent_at: '2027-01-12T00:00:00Z',
    },
    {
      id: 's4',
      draft_id: 'd',
      status: 'sent',
      slug: 'gone-page',
      external_id: '4',
      sent_at: '2027-01-12T00:00:00Z',
    },
    // An earlier send of page a: only its latest is read.
    {
      id: 's0',
      draft_id: 'a',
      status: 'sent',
      slug: 'merged-page',
      external_id: '1',
      sent_at: '2027-01-11T00:00:00Z',
    },
  ];
});

describe('checkGitHubPublished', () => {
  it('publishes the merged, closes the closed and the gone, leaves the open', async () => {
    pulls[1] = {
      state: 'closed',
      merged_at: '2027-02-01T00:00:00Z',
      created_at: '2027-01-12T09:00:00Z',
    };
    pulls[2] = { state: 'closed', merged_at: null };
    pulls[3] = { state: 'open' };
    const result = await checkGitHubPublished('b1', { request });
    expect(result).toEqual({
      checked: 4,
      published: [{ draftId: 'a', url: 'https://acme.com/2027/01/merged-page' }],
    });
    expect(markDeliveryPublished).toHaveBeenCalledWith(
      sends[0],
      'https://acme.com/2027/01/merged-page',
    );
    expect(updates.map((u) => u.row.error)).toEqual([
      'The pull request was closed without merging',
      'The pull request is gone from GitHub',
    ]);
    expect(request).toHaveBeenCalledTimes(4);
  });

  it('a refused token marks the connection and stops', async () => {
    pulls[1] = new ConnectorHttpError('auth', 'x', { status: 401 });
    const result = await checkGitHubPublished('b1', { request });
    expect(result).toEqual({ checked: 0, published: [] });
    expect(updates).toEqual([
      expect.objectContaining({
        table: 'brand_cms_connections',
        row: expect.objectContaining({ status: 'auth_failed' }),
      }),
    ]);
  });

  it('reads nothing without a connection', async () => {
    connection = null;
    expect(await checkGitHubPublished('b1', { request })).toEqual({ checked: 0, published: [] });
    expect(request).not.toHaveBeenCalled();
  });
});
