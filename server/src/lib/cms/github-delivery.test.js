import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectorHttpError } from '../../connectors/http.js';

/**
 * Send to CMS to GitHub (#3473; 00695): a page goes to the repository in a
 * pull request on a new branch, updates its pull request while it's open,
 * and never writes over a file it didn't write or a commit someone else made.
 */

let previous;
const updates = [];
vi.mock('../../config/supabase.js', () => ({
  default: {
    from: (table) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        neq: () => chain,
        not: () => chain,
        order: () => chain,
        limit: () => chain,
        update: (row) => (updates.push({ table, row }), chain),
        maybeSingle: async () => ({
          data: previous ? { id: 'd0', external_id: previous } : null,
          error: null,
        }),
        then: (resolve) => resolve({ data: null, error: null }),
      };
      return chain;
    },
  },
}));
const logged = [];
vi.mock('../logger.js', () => ({
  logger: { warn: (...args) => logged.push(JSON.stringify(args)) },
}));
let credentials;
vi.mock('./credentials.js', () => ({ readCmsCredentials: async () => credentials }));

const { sendToGitHub, branchFor } = await import('./github-delivery.js');
const { defaultSettings } = await import('./github-markdown.js');

const TOKEN = `github_pat_${'B'.repeat(40)}`;
const connection = {
  id: 'cn1',
  brand_id: 'b1',
  site_name: 'acme/website',
  account: 'acme-content',
  field_map: { ...defaultSettings({ branch: 'main', domain: 'acme.com' }), expiresAt: null },
  updated_at: '2027-01-01T00:00:00Z',
};
const page = {
  draftId: 'dr1',
  title: 'Cold brew',
  slug: 'cold-brew',
  metaDescription: 'How to make it',
  author: 'Jane',
};
const delivery = { id: 'd1' };
const now = new Date('2027-01-12T09:00:00Z');
const PATH = 'src/content/blog/cold-brew.md';
const R = '/repos/acme/website';

const err = (status) =>
  new ConnectorHttpError(status === 401 || status === 403 ? 'auth' : 'http_error', 'x', { status });

function fake(routes) {
  const calls = [];
  const request = vi.fn(async (url, opts) => {
    const { pathname } = new URL(url);
    const method = opts.method ?? 'GET';
    calls.push({ method, path: decodeURIComponent(pathname), body: opts.body, query: opts.query });
    let answer = routes[`${method} ${decodeURIComponent(pathname)}`];
    if (typeof answer === 'function') answer = answer(opts);
    if (!answer) throw err(404);
    if (answer instanceof Error) throw answer;
    return { status: 200, headers: {}, data: answer };
  });
  return { request, calls };
}

const pull = (over = {}) => ({
  number: 42,
  state: 'open',
  merged_at: null,
  head: { ref: 'ansvisor/cold-brew' },
  base: { ref: 'main' },
  html_url: 'https://github.com/acme/website/pull/42',
  created_at: '2027-01-10T09:00:00Z',
  ...over,
});

const send = (request) =>
  sendToGitHub({ delivery, page, html: '<p>Hi</p>', connection, request, now });

/** No call that merges, deletes, or writes anywhere but an ansvisor/ branch. */
function assertSafe(calls) {
  for (const c of calls) {
    expect(c.path).not.toMatch(/merge/);
    expect(c.method).not.toBe('DELETE');
    expect(c.method).not.toBe('PATCH');
    if (c.method === 'PUT') expect(c.body.branch).toMatch(/^ansvisor\//);
    if (c.method === 'POST' && c.path.endsWith('/pulls'))
      expect(c.body.head).toMatch(/^ansvisor\//);
  }
}

beforeEach(() => {
  previous = null;
  credentials = { token: TOKEN };
  updates.length = 0;
  logged.length = 0;
});

describe('branchFor', () => {
  it('is the slug, made safe for git, under ansvisor/', () => {
    expect(branchFor('Cold Brew!')).toBe('ansvisor/cold-brew');
    expect(branchFor('..')).toBe('ansvisor/page');
    expect(branchFor('a..b.')).toBe('ansvisor/a.b');
  });
});

describe('sendToGitHub', () => {
  it('opens a pull request on a new branch with the page as Markdown', async () => {
    const { request, calls } = fake({
      [`GET ${R}/git/ref/heads/main`]: { ref: 'refs/heads/main', object: { sha: 'base1' } },
      [`POST ${R}/git/refs`]: {},
      [`PUT ${R}/contents/${PATH}`]: {},
      [`POST ${R}/pulls`]: pull(),
    });
    expect(await send(request)).toEqual({
      taken: true,
      externalId: '42',
      collectionId: 'acme/website',
      updated: false,
      link: 'https://github.com/acme/website/pull/42',
    });
    const ref = calls.find((c) => c.path === `${R}/git/refs`);
    expect(ref.body).toEqual({ ref: 'refs/heads/ansvisor/cold-brew', sha: 'base1' });
    const put = calls.find((c) => c.method === 'PUT');
    expect(put.body.branch).toBe('ansvisor/cold-brew');
    expect(put.body.sha).toBeUndefined();
    expect(Buffer.from(put.body.content, 'base64').toString()).toBe(
      '---\ntitle: "Cold brew"\ndescription: "How to make it"\npubDate: "2027-01-12"\nauthor: "Jane"\n---\n\nHi\n',
    );
    const pr = calls.find((c) => c.method === 'POST' && c.path.endsWith('/pulls'));
    expect(pr.body).toMatchObject({
      head: 'ansvisor/cold-brew',
      base: 'main',
      title: 'Add “Cold brew”',
    });
    expect(pr.body.body).toContain('https://acme.com/blog/cold-brew');
    expect(pr.body.body).toContain('never merges');
    assertSafe(calls);
  });

  it('picks another branch name when the slug’s is taken', async () => {
    let tries = 0;
    const { request, calls } = fake({
      [`GET ${R}/git/ref/heads/main`]: { ref: 'refs/heads/main', object: { sha: 'base1' } },
      [`POST ${R}/git/refs`]: () => (tries++ === 0 ? err(422) : {}),
      [`PUT ${R}/contents/${PATH}`]: {},
      [`POST ${R}/pulls`]: pull({ head: { ref: 'ansvisor/cold-brew-2' } }),
    });
    expect((await send(request)).taken).toBe(true);
    expect(calls.find((c) => c.method === 'PUT').body.branch).toBe('ansvisor/cold-brew-2');
  });

  it('adds a commit to the page’s open pull request', async () => {
    previous = '42';
    const { request, calls } = fake({
      [`GET ${R}/pulls/42`]: pull(),
      [`GET ${R}/pulls/42/files`]: [{ filename: 'src/content/blog/cold-brew.md' }],
      [`GET ${R}/pulls/42/commits`]: [{ author: { login: 'acme-content' } }],
      [`GET ${R}/contents/src/content/blog/cold-brew.md`]: { type: 'file', sha: 'f1' },
      [`PUT ${R}/contents/src/content/blog/cold-brew.md`]: {},
    });
    expect(await send(request)).toMatchObject({ taken: true, externalId: '42', updated: true });
    const put = calls.find((c) => c.method === 'PUT');
    expect(put.body).toMatchObject({ branch: 'ansvisor/cold-brew', sha: 'f1' });
    // The pull request's own date stays the file's date.
    expect(Buffer.from(put.body.content, 'base64').toString()).toContain('pubDate: "2027-01-10"');
    expect(calls.some((c) => c.path === `${R}/git/refs`)).toBe(false);
    assertSafe(calls);
  });

  it('stops when someone else added commits to the open pull request', async () => {
    previous = '42';
    const { request, calls } = fake({
      [`GET ${R}/pulls/42`]: pull(),
      [`GET ${R}/pulls/42/files`]: [{ filename: 'src/content/blog/cold-brew.md' }],
      [`GET ${R}/pulls/42/commits`]: [
        { author: { login: 'acme-content' } },
        { author: { login: 'editor' } },
      ],
    });
    const result = await send(request);
    expect(result.taken).toBe(false);
    expect(result.failure).toMatch(/Someone else added commits to pull request #42/);
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('never writes over a file on the base it didn’t write', async () => {
    const { request, calls } = fake({
      [`GET ${R}/git/ref/heads/main`]: { ref: 'refs/heads/main', object: { sha: 'base1' } },
      [`GET ${R}/contents/${PATH}`]: { type: 'file', sha: 'theirs' },
    });
    const result = await send(request);
    expect(result).toEqual({
      taken: false,
      failure: `A file already exists at ${PATH} that Ansvisor didn’t write. Change the page’s slug, or remove that file, then send again.`,
    });
    expect(calls.some((c) => c.method !== 'GET')).toBe(false);
  });

  it('updates its own file through a new pull request once the last one was merged', async () => {
    previous = '42';
    const { request, calls } = fake({
      [`GET ${R}/pulls/42`]: pull({ state: 'closed', merged_at: '2027-01-11T00:00:00Z' }),
      [`GET ${R}/pulls/42/files`]: [{ filename: PATH }],
      [`GET ${R}/git/ref/heads/main`]: { ref: 'refs/heads/main', object: { sha: 'base2' } },
      [`GET ${R}/contents/${PATH}`]: { type: 'file', sha: 'ours' },
      [`POST ${R}/git/refs`]: {},
      [`PUT ${R}/contents/${PATH}`]: {},
      [`POST ${R}/pulls`]: pull({
        number: 43,
        html_url: 'https://github.com/acme/website/pull/43',
      }),
    });
    expect(await send(request)).toMatchObject({ taken: true, externalId: '43', updated: false });
    expect(calls.find((c) => c.method === 'PUT').body.sha).toBe('ours');
    expect(calls.find((c) => c.method === 'POST' && c.path.endsWith('/pulls')).body.title).toBe(
      'Update “Cold brew”',
    );
    assertSafe(calls);
  });

  it('says so when the file changed under it', async () => {
    const { request } = fake({
      [`GET ${R}/git/ref/heads/main`]: { ref: 'refs/heads/main', object: { sha: 'base1' } },
      [`POST ${R}/git/refs`]: {},
      [`PUT ${R}/contents/${PATH}`]: () => err(409),
    });
    expect((await send(request)).failure).toMatch(/nothing was written over/);
  });

  it('a refused token marks the connection, and is never in the answer', async () => {
    const { request } = fake({ [`GET ${R}/git/ref/heads/main`]: () => err(401) });
    const result = await send(request);
    expect(result).toMatchObject({ taken: false, refused: true });
    expect(JSON.stringify(result)).not.toContain(TOKEN);
    expect(updates).toEqual([
      expect.objectContaining({
        table: 'brand_cms_connections',
        row: expect.objectContaining({ status: 'auth_failed' }),
      }),
    ]);
  });

  it('a missing token asks to connect again, calling nothing', async () => {
    credentials = null;
    const { request } = fake({});
    expect(await send(request)).toMatchObject({ taken: false, refused: true });
    expect(request).not.toHaveBeenCalled();
  });

  it('a branch gone from the repository says to pick another', async () => {
    const { request } = fake({});
    expect((await send(request)).failure).toMatch(/isn’t in acme\/website any more/);
  });

  it('settings not picked yet stop before any call', async () => {
    const { request } = fake({});
    const result = await sendToGitHub({
      delivery,
      page,
      html: '<p>Hi</p>',
      connection: { ...connection, field_map: {} },
      request,
      now,
    });
    expect(result.taken).toBe(false);
    expect(request).not.toHaveBeenCalled();
  });
});
