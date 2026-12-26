import { afterEach, describe, expect, it, vi } from 'vitest';

// The harness reaches the Supabase admin client at import time.
vi.mock('../../config/supabase.js', () => ({ default: {} }));

const { startFakeApi } = await import('../../connectors/testing.js');
const {
  ContentfulError,
  HOSTS,
  checkSpace,
  createEntry,
  idOf,
  listContentTypes,
  readContentType,
  readEntry,
  tokenOf,
  updateEntry,
} = await import('./contentful.js');

/**
 * Contentful's Content Management API for Send to CMS (#2158): a space
 * checked before its token is kept, content types read, draft entries
 * written and read back, against a fake of the API (its answers as
 * Contentful's CMA reference shows them).
 */

const TOKEN = 'CFPAT-abcdefghijklmnopqrstuvwxyz0123456789';
const SPACE = 'a1b2c3d4e5f6';
const ENV = `/spaces/${SPACE}/environments/master`;
const ENTRY = '5KsDBWseXY6QegucYAoacS';

let api;
afterEach(() => api?.close());

const start = async (routes) => {
  api = await startFakeApi(routes);
  return {
    target: { space: SPACE, environment: 'master', base: api.origin },
    request: api.request,
  };
};
const signedIn = (call, json, status = 200) =>
  call.headers.authorization === `Bearer ${TOKEN}`
    ? { status, json }
    : { status: 401, json: { sys: { id: 'AccessTokenInvalid' } } };

describe('ids and tokens', () => {
  it('takes ids and tokens as Contentful makes them, never quoting a bad token', () => {
    expect(idOf(' master ')).toBe('master');
    expect(() => idOf('../x')).toThrow(ContentfulError);
    expect(tokenOf(` ${TOKEN} `)).toBe(TOKEN);
    try {
      tokenOf('secret-abc');
    } catch (err) {
      expect(err.code).toBe('invalid');
      expect(err.message).not.toContain('secret-abc');
    }
    expect(HOSTS).toEqual({
      us: 'https://api.contentful.com',
      eu: 'https://api.eu.contentful.com',
    });
  });
});

describe('checkSpace', () => {
  it('reads the space’s name and the environment’s default locale', async () => {
    const { target, request } = await start({
      [`GET /spaces/${SPACE}`]: (call) => signedIn(call, { name: 'Acme Marketing' }),
      [`GET ${ENV}/locales`]: (call) =>
        signedIn(call, {
          items: [
            { code: 'de-DE', default: false },
            { code: 'en-US', default: true },
          ],
        }),
    });
    expect(await checkSpace(target, TOKEN, { request })).toEqual({
      spaceName: 'Acme Marketing',
      locale: 'en-US',
    });
  });

  it('names a refused token, a missing space and a missing environment', async () => {
    let { target, request } = await start({
      [`GET /spaces/${SPACE}`]: () => ({ status: 401, json: {} }),
    });
    await expect(checkSpace(target, TOKEN, { request })).rejects.toMatchObject({
      code: 'auth_failed',
    });
    api.close();
    ({ target, request } = await start({
      [`GET /spaces/${SPACE}`]: (call) => signedIn(call, { name: 'Acme' }),
    }));
    await expect(checkSpace(target, TOKEN, { request })).rejects.toMatchObject({
      code: 'not_found',
      message: expect.stringContaining('environment'),
    });
    api.close();
    ({ target, request } = await start({}));
    await expect(checkSpace(target, TOKEN, { request })).rejects.toMatchObject({
      code: 'not_found',
      message: expect.stringContaining('space id'),
    });
  });
});

describe('content types', () => {
  const TYPE = {
    sys: { id: 'blogPost' },
    name: 'Blog post',
    fields: [
      { id: 'title', name: 'Title', type: 'Symbol' },
      { id: 'body', name: 'Body', type: 'RichText' },
      { id: 'hero', name: 'Hero', type: 'Link' },
      { id: 'old', name: 'Old', type: 'Text', disabled: true },
    ],
  };

  it('lists content types with the fields a page can go to', async () => {
    const { target, request } = await start({
      [`GET ${ENV}/content_types`]: (call) =>
        signedIn(call, { items: [TYPE, { sys: { id: 'author' }, name: 'Author', fields: [] }] }),
      [`GET ${ENV}/content_types/blogPost`]: (call) => signedIn(call, TYPE),
    });
    expect(await listContentTypes(target, TOKEN, { request })).toEqual([
      { id: 'author', name: 'Author', fields: [] },
      {
        id: 'blogPost',
        name: 'Blog post',
        fields: [
          { id: 'title', name: 'Title', type: 'Symbol' },
          { id: 'body', name: 'Body', type: 'RichText' },
        ],
      },
    ]);
    expect((await readContentType(target, TOKEN, 'blogPost', { request })).fields).toHaveLength(2);
  });
});

describe('entries', () => {
  it('creates an entry of the content type, a draft', async () => {
    const { target, request } = await start({
      [`POST ${ENV}/entries`]: (call) =>
        signedIn(call, { sys: { id: ENTRY, version: 1 }, fields: call.body.fields }, 201),
    });
    const fields = { title: { 'en-US': 'Cold brew' } };
    expect(await createEntry(target, TOKEN, 'blogPost', fields, { request })).toMatchObject({
      id: ENTRY,
      version: 1,
      published: false,
    });
    const [call] = api.calls;
    expect(call.headers['x-contentful-content-type']).toBe('blogPost');
    expect(call.headers['content-type']).toBe('application/vnd.contentful.management.v1+json');
    expect(call.body).toEqual({ fields });
    // Nothing published: no call to /published.
    expect(api.calls.every((c) => !c.path.endsWith('/published'))).toBe(true);
  });

  it('reads an entry, its published and archived state, and a deleted one as gone', async () => {
    const { target, request } = await start({
      [`GET ${ENV}/entries/${ENTRY}`]: (call) =>
        signedIn(call, {
          sys: { id: ENTRY, version: 5, publishedVersion: 4 },
          fields: { title: { 'en-US': 'Cold brew' } },
        }),
    });
    expect(await readEntry(target, TOKEN, ENTRY, { request })).toEqual({
      id: ENTRY,
      version: 5,
      published: true,
      archived: false,
      fields: { title: { 'en-US': 'Cold brew' } },
    });
    expect(await readEntry(target, TOKEN, 'gone123', { request })).toBeNull();
    expect(await readEntry(target, TOKEN, '../x', { request })).toBeNull();
  });

  it('updates against the version, and names a conflict and refused fields', async () => {
    let answer = 200;
    const { target, request } = await start({
      [`PUT ${ENV}/entries/${ENTRY}`]: (call) =>
        answer === 200
          ? signedIn(call, { sys: { id: ENTRY, version: 6 } })
          : { status: answer, json: { sys: { id: 'Error' } } },
    });
    await updateEntry(target, TOKEN, ENTRY, 5, { title: { 'en-US': 'x' } }, { request });
    expect(api.calls[0].headers['x-contentful-version']).toBe('5');
    answer = 409;
    await expect(updateEntry(target, TOKEN, ENTRY, 4, {}, { request })).rejects.toMatchObject({
      code: 'conflict',
    });
    answer = 422;
    await expect(updateEntry(target, TOKEN, ENTRY, 4, {}, { request })).rejects.toMatchObject({
      code: 'refused',
    });
  });
});
