import { afterEach, describe, expect, it, vi } from 'vitest';

// The harness reaches the Supabase admin client at import time.
vi.mock('../../config/supabase.js', () => ({ default: {} }));

const { startFakeApi } = await import('../../connectors/testing.js');
const {
  checkWrite,
  createDraft,
  datasetOf,
  isFieldName,
  listTypes,
  projectIdOf,
  readDocument,
  readType,
  tokenOf,
  typeOf,
  updateDraft,
} = await import('./sanity.js');

/**
 * Sanity's HTTP API for Send to CMS (#2160), against a fake that answers as
 * its API reference says (Query, Doc and Mutation, v2025-02-19). No real
 * project was called.
 */

const TOKEN = `sk${'a1B2c3D4'.repeat(20)}`;
const DOC = '5b1e9c1e-0d5c-4f7e-9f0e-0d6a1f0c2b3a';
const TARGET = { projectId: 'abc12345', dataset: 'production' };

let api;
afterEach(() => api?.close());

/**
 * A fake dataset holding `docs`.
 * @param {{ docs?: object[], hidden?: string[], write?: (call: object) => object|undefined }} data
 *   hidden: ids the token may not read; write: another answer to a mutation
 */
async function sanity({ docs = [], hidden = [], write } = {}) {
  const store = new Map(docs.map((d) => [d._id, d]));
  const signed = (handler) => (call) =>
    call.headers.authorization === `Bearer ${TOKEN}`
      ? handler(call)
      : { status: 401, json: { statusCode: 401, error: 'Unauthorized' } };
  const root = '/v2025-02-19/data';
  const doc = () => {
    const found = [DOC, `drafts.${DOC}`, `versions.r1.${DOC}`].filter((id) => store.has(id));
    const omitted = hidden.map((id) => ({ id, reason: 'permission' }));
    if (!store.has(DOC)) omitted.push({ id: DOC, reason: 'existence' });
    return { json: { documents: found.map((id) => store.get(id)), omitted } };
  };
  api = await startFakeApi({
    [`GET ${root}/query/production`]: signed(({ query }) => {
      if (query.query.startsWith('array::unique')) {
        return { json: { ms: 3, result: [...new Set([...store.values()].map((d) => d._type))] } };
      }
      const type = JSON.parse(query.$type);
      return { json: { ms: 3, result: [...store.values()].filter((d) => d._type === type) } };
    }),
    [`GET ${root}/doc/production/${DOC}`]: signed(doc),
    [`POST ${root}/mutate/production`]: signed((call) => {
      const other = write?.(call);
      if (other) return other;
      const [mutation] = call.body.mutations;
      const id = mutation.create?._id ?? mutation.patch.id;
      return {
        json: {
          transactionId: 't1',
          results: [{ documentId: id, operation: mutation.create ? 'create' : 'update' }],
        },
      };
    }),
  });
  return { ...TARGET, base: api.origin };
}
const options = () => ({ request: api.request });
const written = () => api.calls.at(-1);

describe('what a person types', () => {
  it('takes a project id, a dataset and a type only as Sanity names them', () => {
    expect(projectIdOf(' ABC12345 ')).toBe('abc12345');
    for (const bad of ['', 'evil.example/x', 'a.b', 'abc@host', 'abc#', '-abc', 'abc/..', 'a:80']) {
      expect(() => projectIdOf(bad)).toThrow(expect.objectContaining({ code: 'invalid' }));
    }
    expect(datasetOf('my_data-2')).toBe('my_data-2');
    for (const bad of ['', 'Prod', '../x', 'a/b', 'a?b', '_a', `a${'b'.repeat(64)}`]) {
      expect(() => datasetOf(bad)).toThrow(expect.objectContaining({ code: 'invalid' }));
    }
    expect(typeOf('cms.article')).toBe('cms.article');
    for (const bad of ['', '_x', 'a b', 'sanity.imageAsset', 'system.group', 'a"]']) {
      expect(() => typeOf(bad)).toThrow(expect.objectContaining({ code: 'invalid' }));
    }
  });

  it('takes a plain field name only, never a path', () => {
    expect(isFieldName('metaTitle')).toBe(true);
    for (const bad of ['', '_id', 'seo.title', 'body[0]', 'a-b', '..x']) {
      expect(isFieldName(bad)).toBe(false);
    }
  });

  it('takes no name every object has', () => {
    for (const bad of [
      ...Object.getOwnPropertyNames(Object.prototype),
      'constructor.prototype.x',
    ]) {
      expect(isFieldName(bad)).toBe(false);
    }
  });

  it('takes a whole token, and never repeats a bad one', () => {
    expect(tokenOf(` ${TOKEN}\n`)).toBe(TOKEN);
    expect(() => tokenOf('short-secret')).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('short-secret') }),
    );
  });
});

describe('listTypes', () => {
  it('names the types in use, without the ones Sanity keeps', async () => {
    const target = await sanity({
      docs: [
        { _id: 'a', _type: 'post' },
        { _id: 'b', _type: 'author' },
        { _id: 'c', _type: 'sanity.imageAsset' },
        { _id: '_.groups.x', _type: 'system.group' },
      ],
    });
    expect(await listTypes(target, TOKEN, options())).toEqual(['author', 'post']);
    // Drafts count too.
    expect(api.calls[0].query.perspective).toBe('raw');
  });

  it('tells a refused token from a missing dataset', async () => {
    const target = await sanity();
    await expect(listTypes(target, 'x'.repeat(40), options())).rejects.toMatchObject({
      code: 'auth_failed',
    });
    await expect(
      listTypes({ ...target, dataset: 'staging' }, TOKEN, options()),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('calls the project’s own host, with the token in a header only', async () => {
    const request = vi.fn(async () => ({ data: { result: ['post'] } }));
    await listTypes(TARGET, TOKEN, { request });
    const [address, opts] = request.mock.calls[0];
    expect(address).toBe('https://abc12345.api.sanity.io/v2025-02-19/data/query/production');
    expect(opts.headers).toEqual({ authorization: `Bearer ${TOKEN}` });
    expect(JSON.stringify(opts.query)).not.toContain(TOKEN);
  });
});

describe('readType', () => {
  it('reads the fields its documents fill, by kind', async () => {
    const target = await sanity({
      docs: [
        {
          _id: 'drafts.a',
          _type: 'post',
          title: 'One',
          slug: { _type: 'slug', current: 'one' },
          body: [],
          mainImage: { _type: 'image' },
          publishedOn: '2026-12-01',
        },
        {
          _id: 'b',
          _type: 'post',
          body: [{ _type: 'block', children: [] }],
          categories: [{ _ref: 'x' }],
        },
      ],
    });
    expect(await readType(target, TOKEN, 'post', options())).toEqual({
      id: 'post',
      fields: [
        { id: 'body', type: 'blocks' },
        { id: 'categories', type: 'other' },
        { id: 'mainImage', type: 'other' },
        { id: 'publishedOn', type: 'other' },
        { id: 'slug', type: 'slug' },
        { id: 'title', type: 'text' },
      ],
    });
    // The type goes as a parameter, not into the query.
    expect(api.calls[0].query).toMatchObject({ $type: '"post"' });
  });

  it('has no fields for a type without documents', async () => {
    expect(await readType(await sanity(), TOKEN, 'post', options())).toEqual({
      id: 'post',
      fields: [],
    });
  });
});

describe('readDocument', () => {
  it('tells a draft, a published document, a release version and one gone apart', async () => {
    const draft = { _id: `drafts.${DOC}`, _type: 'post', _rev: 'r1' };
    let target = await sanity({ docs: [draft] });
    expect(await readDocument(target, TOKEN, DOC, options())).toEqual({
      id: DOC,
      type: 'post',
      published: null,
      draft,
      release: null,
    });
    expect(api.calls[0].query).toEqual({ includeAllVersions: 'true' });
    await api.close();
    const live = { _id: DOC, _type: 'post' };
    target = await sanity({ docs: [live] });
    expect(await readDocument(target, TOKEN, DOC, options())).toMatchObject({ published: live });
    await api.close();
    target = await sanity({ docs: [{ _id: `versions.r1.${DOC}`, _type: 'post' }] });
    expect(await readDocument(target, TOKEN, DOC, options())).toMatchObject({
      published: null,
      draft: null,
      release: { _type: 'post' },
    });
    await api.close();
    target = await sanity();
    expect(await readDocument(target, TOKEN, DOC, options())).toBeNull();
    expect(await readDocument(target, TOKEN, 'a.b', options())).toBeNull();
  });

  it('never takes one the token may not read for one deleted', async () => {
    const target = await sanity({ hidden: [`drafts.${DOC}`] });
    await expect(readDocument(target, TOKEN, DOC, options())).rejects.toMatchObject({
      code: 'no_access',
    });
  });
});

describe('writes', () => {
  it('creates a draft, never a published document', async () => {
    const target = await sanity();
    const { id } = await createDraft(target, TOKEN, 'post', { title: 'One' }, options());
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(written().body).toEqual({
      mutations: [{ create: { title: 'One', _id: `drafts.${id}`, _type: 'post' } }],
    });
  });

  it('patches the draft as it was read, leaving the other fields', async () => {
    const target = await sanity();
    const current = {
      id: DOC,
      type: 'post',
      published: { _id: DOC, _type: 'post' },
      draft: { _id: `drafts.${DOC}`, _type: 'post', _rev: 'r1' },
      release: null,
    };
    await updateDraft(target, TOKEN, current, { title: 'Two' }, ['schema'], options());
    expect(written().body.mutations).toEqual([
      {
        patch: {
          id: `drafts.${DOC}`,
          ifRevisionID: 'r1',
          set: { title: 'Two' },
          unset: ['schema'],
        },
      },
    ]);
  });

  it('gives a published document a draft: its copy, with the page over it', async () => {
    const target = await sanity();
    const published = {
      _id: DOC,
      _type: 'post',
      _rev: 'r9',
      _createdAt: '2026-12-01T00:00:00Z',
      _updatedAt: '2026-12-02T00:00:00Z',
      title: 'One',
      schema: '{}',
      author: { _ref: 'x' },
    };
    const current = { id: DOC, type: 'post', published, draft: null, release: null };
    await updateDraft(target, TOKEN, current, { title: 'Two' }, ['schema'], options());
    expect(written().body.mutations).toEqual([
      {
        create: {
          _id: `drafts.${DOC}`,
          _type: 'post',
          _createdAt: '2026-12-01T00:00:00Z',
          title: 'Two',
          author: { _ref: 'x' },
        },
      },
    ]);
  });

  it('checks a write without making it', async () => {
    const target = await sanity();
    await checkWrite(target, TOKEN, 'post', options());
    expect(written().query).toMatchObject({ dryRun: 'true' });
    expect(written().body.mutations[0].create._id).toMatch(/^drafts\./);
  });

  it('says what Sanity refused, in our words', async () => {
    for (const [status, code] of [
      [400, 'refused'],
      [403, 'no_access'],
      [409, 'conflict'],
    ]) {
      const target = await sanity({ write: () => ({ status, json: { error: 'x' } }) });
      const err = await createDraft(target, TOKEN, 'post', {}, options()).catch((e) => e);
      expect(err).toMatchObject({ code });
      expect(err.documentId).toBeUndefined();
      expect(err.message).not.toContain(TOKEN);
      await api.close();
    }
  });

  it('keeps the id of a write Sanity may have taken, and doesn’t send it twice', async () => {
    const target = await sanity({ write: () => ({ status: 503, json: {} }) });
    const err = await createDraft(target, TOKEN, 'post', {}, options()).catch((e) => e);
    expect(err).toMatchObject({ code: 'failed' });
    expect(api.calls).toHaveLength(1);
    expect(written().body.mutations[0].create._id).toBe(`drafts.${err.documentId}`);
  });
});
