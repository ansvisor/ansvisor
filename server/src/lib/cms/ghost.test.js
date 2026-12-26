import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The harness reaches the Supabase admin client at import time.
vi.mock('../../config/supabase.js', () => ({ default: {} }));

const { startFakeApi } = await import('../../connectors/testing.js');
const {
  GhostError,
  adminToken,
  answersAsGhost,
  checkSite,
  createPost,
  parseAdminKey,
  readPost,
  siteAddress,
  updatePost,
} = await import('./ghost.js');

/**
 * Ghost's Admin API for Send to CMS (#2157): a site checked before its key
 * is kept, draft posts written and read back, against a fake of the API
 * (its answers as Ghost's Admin API docs show them).
 */

const ID = '6489a1b2c3d4e5f6a7b8c9d0';
const SECRET = 'ab'.repeat(32);
const KEY = { id: ID, secret: SECRET };
const POST_ID = '676a1b2c3d4e5f6a7b8c9d01';
const SITE_ANSWER = {
  site: { title: 'Acme Journal', url: 'https://journal.acme.example/', version: '5.101' },
};

let api;
afterEach(() => api?.close());

const start = async (routes) => {
  api = await startFakeApi(routes);
  return { site: api.origin, request: api.request };
};

/** The token a call carried, checked as Ghost checks it: signature, kid, audience, 5 minutes. */
function verified(call) {
  const header = String(call.headers.authorization ?? '');
  if (!header.startsWith('Ghost ')) return false;
  const [h, p, sig] = header.slice(6).split('.');
  const expected = createHmac('sha256', Buffer.from(SECRET, 'hex'))
    .update(`${h}.${p}`)
    .digest('base64url');
  const head = JSON.parse(Buffer.from(h, 'base64url').toString());
  const body = JSON.parse(Buffer.from(p, 'base64url').toString());
  return (
    sig === expected &&
    head.kid === ID &&
    head.alg === 'HS256' &&
    body.aud === '/admin/' &&
    body.exp - body.iat <= 300
  );
}
const signedIn = (call, json, status = 201) =>
  verified(call) ? { status, json } : { status: 401, json: { errors: [{ type: 'Unauthorized' }] } };

describe('siteAddress', () => {
  it('reads the API URL, https, with what was copied around it taken off', () => {
    expect(siteAddress('acme.ghost.io')).toBe('https://acme.ghost.io');
    expect(siteAddress(' https://acme.ghost.io/ ')).toBe('https://acme.ghost.io');
    expect(siteAddress('https://acme.example/blog/ghost/#/dashboard')).toBe(
      'https://acme.example/blog',
    );
    expect(siteAddress('https://acme.ghost.io/ghost/api/admin/posts/')).toBe(
      'https://acme.ghost.io',
    );
  });

  it('refuses http, a sign-in or a port in the address, and what isn’t one', () => {
    for (const input of ['http://acme.ghost.io', 'https://u:p@acme.ghost.io', 'https://', '']) {
      expect(() => siteAddress(input)).toThrow(GhostError);
    }
    expect(() => siteAddress('https://acme.ghost.io:2368')).toThrow(/without a port/);
  });
});

describe('parseAdminKey', () => {
  it('reads an Admin API key, its spaces dropped', () => {
    expect(parseAdminKey(` ${ID}:${SECRET.toUpperCase()} `)).toEqual(KEY);
  });

  it('refuses a Content API key or a cut-off key, never quoting it', () => {
    for (const input of ['22444f78447824223cefc48062', `${ID}:abc`, `${ID}`, `x${ID}:${SECRET}`]) {
      expect(() => parseAdminKey(input)).toThrow(GhostError);
      try {
        parseAdminKey(input);
      } catch (err) {
        expect(err.message).not.toContain(input);
      }
    }
  });
});

describe('adminToken', () => {
  it('signs a 5-minute token for the Admin API with the key’s secret, never carrying it', () => {
    const token = adminToken(KEY, Date.UTC(2026, 11, 24, 12));
    expect(verified({ headers: { authorization: `Ghost ${token}` } })).toBe(true);
    expect(token).not.toContain(SECRET);
    const body = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
    expect(body).toEqual({ iat: 1798113600, exp: 1798113900, aud: '/admin/' });
  });
});

describe('checkSite', () => {
  it('reads the site unsigned, then the posts with the key', async () => {
    const { site, request } = await start({
      'GET /ghost/api/admin/site/': () => ({ json: SITE_ANSWER }),
      'GET /ghost/api/admin/posts/': (call) => signedIn(call, { posts: [] }, 200),
    });
    expect(await checkSite(site, KEY, { request })).toEqual({
      siteName: 'Acme Journal',
      siteUrl: 'https://journal.acme.example/',
    });
    expect(api.calls[0].headers.authorization).toBeUndefined();
    expect(api.calls[0].headers['accept-version']).toBe('v5.0');
    expect(api.calls[1].query).toEqual({ limit: '1', fields: 'id' });
  });

  it('never sends the key to an address that isn’t Ghost', async () => {
    const { site, request } = await start({
      'GET /ghost/api/admin/site/': () => ({ text: '<html>WordPress</html>' }),
    });
    await expect(checkSite(site, KEY, { request })).rejects.toMatchObject({ code: 'not_ghost' });
    expect(api.calls).toHaveLength(1);
    expect(api.calls.every((c) => !c.headers.authorization)).toBe(true);
  });

  it('says a refused key is refused', async () => {
    const { site, request } = await start({
      'GET /ghost/api/admin/site/': () => ({ json: SITE_ANSWER }),
      'GET /ghost/api/admin/posts/': () => ({ status: 401, json: {} }),
    });
    await expect(checkSite(site, KEY, { request })).rejects.toMatchObject({
      code: 'auth_failed',
      message: 'Ghost refused the Admin API key.',
    });
  });

  it('names a redirect, without following it', async () => {
    const { site, request } = await start({
      'GET /ghost/api/admin/site/': () => ({
        status: 301,
        headers: { location: 'https://www.acme.example/ghost/api/admin/site/' },
      }),
    });
    await expect(checkSite(site, KEY, { request })).rejects.toMatchObject({ code: 'redirect' });
  });
});

describe('posts', () => {
  it('makes a draft post from HTML, whatever status is asked', async () => {
    const { site, request } = await start({
      'POST /ghost/api/admin/posts/': (call) =>
        signedIn(call, {
          posts: [
            {
              id: POST_ID,
              status: 'draft',
              url: 'https://journal.acme.example/p/1b2c/',
              updated_at: '2026-12-24T12:00:00.000Z',
            },
          ],
        }),
    });
    const post = await createPost(
      site,
      KEY,
      { title: 'Cold brew', html: '<p>Smooth.</p>', status: 'published' },
      { request },
    );
    expect(post).toEqual({
      id: POST_ID,
      status: 'draft',
      url: 'https://journal.acme.example/p/1b2c/',
      updatedAt: '2026-12-24T12:00:00.000Z',
    });
    expect(api.calls[0].query).toEqual({ source: 'html' });
    expect(api.calls[0].body).toEqual({
      posts: [{ title: 'Cold brew', html: '<p>Smooth.</p>', status: 'draft' }],
    });
  });

  it('refuses an answer that names no post', async () => {
    const { site, request } = await start({
      'POST /ghost/api/admin/posts/': () => ({ status: 201, json: { posts: [] } }),
    });
    await expect(
      createPost(site, KEY, { title: 'x', html: '<p>x</p>' }, { request }),
    ).rejects.toMatchObject({ code: 'failed' });
  });

  it('reads a post, and a deleted one as gone', async () => {
    const { site, request } = await start({
      [`GET /ghost/api/admin/posts/${POST_ID}/`]: (call) =>
        signedIn(
          call,
          {
            posts: [
              {
                id: POST_ID,
                status: 'published',
                url: 'https://journal.acme.example/cold-brew/',
                updated_at: '2026-12-24T13:00:00.000Z',
              },
            ],
          },
          200,
        ),
    });
    expect(await readPost(site, KEY, POST_ID, { request })).toMatchObject({
      status: 'published',
      url: 'https://journal.acme.example/cold-brew/',
    });
    expect(api.calls[0].query).toEqual({ fields: 'id,status,url,updated_at' });
    expect(await readPost(site, KEY, '676a1b2c3d4e5f6a7b8c9d02', { request })).toBeNull();
    expect(await readPost(site, KEY, '../site', { request })).toBeNull();
  });

  it('updates a draft against its last updated_at, and says when Ghost changed it meanwhile', async () => {
    let calls = 0;
    const { site, request } = await start({
      [`PUT /ghost/api/admin/posts/${POST_ID}/`]: (call) =>
        ++calls === 1
          ? signedIn(call, { posts: [{ id: POST_ID, status: 'draft' }] }, 200)
          : { status: 409, json: { errors: [{ type: 'UpdateCollisionError' }] } },
    });
    await updatePost(
      site,
      KEY,
      POST_ID,
      '2026-12-24T12:00:00.000Z',
      { title: 'Cold brew', html: '<p>New.</p>' },
      { request },
    );
    expect(api.calls[0].body).toEqual({
      posts: [{ title: 'Cold brew', html: '<p>New.</p>', updated_at: '2026-12-24T12:00:00.000Z' }],
    });
    expect(api.calls[0].query).toEqual({ source: 'html' });
    await expect(
      updatePost(site, KEY, POST_ID, 'old', { title: 'x', html: '<p>x</p>' }, { request }),
    ).rejects.toMatchObject({ code: 'conflict' });
  });

  it('says whether the site answers as Ghost', async () => {
    const { site, request } = await start({
      'GET /ghost/api/admin/site/': () => ({ json: SITE_ANSWER }),
    });
    expect(await answersAsGhost(site, { request })).toBe(true);
    api.close();
    const other = await start({});
    expect(await answersAsGhost(other.site, { request: other.request })).toBe(false);
  });
});
