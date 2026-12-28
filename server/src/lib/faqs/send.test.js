import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BRAND, PERSON, brewline, faqDb } from './__fixtures__/faq-db.js';

let box;
const webflow = vi.fn();
vi.mock('../../config/supabase.js', () => ({
  default: { from: (...a) => box.db.from(...a), rpc: (...a) => box.db.rpc(...a) },
}));
vi.mock('../composio.js', () => ({ executeWebflowTool: (...a) => webflow(...a) }));
vi.mock('../cms/credentials.js', () => ({
  readCmsCredentials: async () => ({ apiKey: 'k', token: 't' }),
}));
const { sendFaq } = await import('./send.js');
const { runSends } = await import('./send-run.js');
const { startSends } = await import('./store.js');

/**
 * Sending as a draft (#3867): only the page's own item, only the FAQ's
 * field, over what is there now, and never a publish.
 */

const page = {
  brand_id: BRAND,
  url: 'https://www.brewline.example/services/repair',
  product_id: null,
};
const items = [{ question: 'How long does a repair take?', answer: 'Two days.' }];
const faq = { heading: 'Questions', items, earlierItems: [] };
const send = (connection, opts = {}) =>
  sendFaq(opts.page ?? page, faq, {
    targets: { connections: [connection] },
    products: new Set(),
    ...opts,
  });

beforeEach(() => {
  box = faqDb(brewline());
  webflow.mockReset();
});

describe('Webflow', () => {
  const connection = {
    provider: 'webflow',
    site_id: 's1',
    collection_id: 'c1',
    field_map: { body: 'body', jsonLd: 'schema' },
  };
  const site = (over = {}) => {
    const answers = {
      WEBFLOW_LIST_WEBFLOW_SITES: {
        sites: [
          { id: 's1', customDomains: [{ url: 'brewline.example', lastPublished: '2026-01-01' }] },
        ],
      },
      WEBFLOW_LIST_COLLECTIONS: { collections: [{ id: 'c1', slug: 'services' }] },
      WEBFLOW_LIST_COLLECTION_ITEMS: {
        items: [{ id: 'i1', fieldData: { slug: 'repair', body: '<p>Someone’s new words.</p>' } }],
      },
      WEBFLOW_GET_COLLECTION: {
        id: 'c1',
        fields: [
          { slug: 'body', type: 'RichText' },
          { slug: 'notes', type: 'RichText' },
          { slug: 'schema', type: 'PlainText' },
        ],
      },
      WEBFLOW_UPDATE_COLLECTION_ITEM_V2: { id: 'i1' },
      ...over,
    };
    webflow.mockImplementation(async (tool) => answers[tool]);
  };
  const calls = () => webflow.mock.calls.map(([tool]) => tool);

  it('writes the FAQ’s fields of the staged item, over what is staged, and publishes nothing', async () => {
    site();
    const sent = await send(connection);
    expect(sent).toMatchObject({ target: 'webflow', external: { id: 'i1', jsonLd: true } });
    const [, , args] = webflow.mock.calls.at(-1);
    expect(Object.keys(args)).toEqual(['collection_id', 'item_id', 'fieldData']);
    expect(Object.keys(args.fieldData)).toEqual(['body', 'schema']);
    expect(args.fieldData.body).toContain('Someone’s new words.');
    expect(args.fieldData.body).toContain('How long does a repair take?');
    expect(calls().some((c) => /PUBLISH/.test(c))).toBe(false);
  });

  it.each([
    [
      'the page isn’t in a collection',
      { WEBFLOW_LIST_COLLECTIONS: { collections: [] } },
      'no_item',
    ],
    [
      'two items have its slug',
      {
        WEBFLOW_LIST_COLLECTION_ITEMS: {
          items: ['a', 'b'].map((id) => ({ id, fieldData: { slug: 'repair' } })),
        },
      },
      'several_items',
    ],
    [
      'its body has an image',
      {
        WEBFLOW_LIST_COLLECTION_ITEMS: {
          items: [{ id: 'i1', fieldData: { slug: 'repair', body: '<figure><img></figure>' } }],
        },
      },
      'complex_body',
    ],
  ])('writes nothing when %s', async (_name, over, code) => {
    site(over);
    await expect(send(connection)).rejects.toMatchObject({ code });
    expect(calls()).not.toContain('WEBFLOW_UPDATE_COLLECTION_ITEM_V2');
  });
});

describe('Framer', () => {
  it('sets only the FAQ’s field of the item at the page’s path', async () => {
    const setAttributes = vi.fn(async () => ({}));
    const item = (slug) => ({
      id: slug,
      slug,
      fieldData: { b: { type: 'formattedText', value: '<p>Words.</p>' } },
      setAttributes,
    });
    const publish = vi.fn();
    const connect = async () => ({
      disconnect: async () => {},
      publish,
      getCollections: async () => [
        {
          id: 'c',
          name: 'Services',
          managedBy: 'user',
          getFields: async () => [
            { id: 't', name: 'Title', type: 'string' },
            { id: 'b', name: 'Body', type: 'formattedText' },
          ],
          getItems: async () => [item('other'), item('repair')],
        },
      ],
      getPublishInfo: async () => ({ production: { url: 'https://brewline.example' } }),
      getNodesWithType: async () => [{ collectionId: 'c', path: '/services/:slug' }],
    });
    const connection = {
      provider: 'framer',
      site_id: 'p',
      collection_id: 'c',
      field_map: { body: 'b' },
    };
    const sent = await send(connection, { connect });
    expect(sent.external).toMatchObject({ id: 'repair', jsonLd: false });
    expect(setAttributes).toHaveBeenCalledTimes(1);
    const [{ fieldData, ...rest }] = setAttributes.mock.calls[0];
    expect(rest).toEqual({});
    expect(Object.keys(fieldData)).toEqual(['b']);
    expect(fieldData.b.value).toContain('<p>Words.</p>');
    expect(publish).not.toHaveBeenCalled();
    await expect(
      send(connection, { connect, page: { ...page, url: 'https://brewline.example/repair' } }),
    ).rejects.toMatchObject({ code: 'no_item' });
  });
});

describe('Contentful', () => {
  const connection = {
    provider: 'contentful',
    site_id: 'space1',
    collection_id: 'service',
    field_map: {
      locale: 'en-US',
      fields: { title: { id: 'title' }, slug: { id: 'slug' }, body: { id: 'body' } },
    },
  };
  const request = (body, type) =>
    vi.fn(async (url, options) => {
      if (options.method === 'PUT')
        return { data: { sys: { id: 'e1' }, fields: options.body.fields } };
      if (url.includes('/content_types/')) {
        return { data: { sys: { id: 'service' }, fields: [{ id: 'body', name: 'Body', type }] } };
      }
      return {
        data: {
          items: [
            {
              sys: { id: 'e1', version: 7, publishedVersion: 6 },
              fields: { slug: { 'en-US': 'repair' }, body: { 'en-US': body, tr: 'kept' } },
            },
          ],
        },
      };
    });

  it('writes the entry’s draft against its version, its other fields and locales kept', async () => {
    const call = request({ nodeType: 'document', data: {}, content: [] }, 'RichText');
    const sent = await send(connection, { request: call });
    const put = call.mock.calls.find(([, o]) => o.method === 'PUT');
    expect(put[1].headers['x-contentful-version']).toBe('7');
    expect(put[1].body.fields.slug).toEqual({ 'en-US': 'repair' });
    expect(put[1].body.fields.body.tr).toBe('kept');
    expect(JSON.stringify(put[1].body)).toContain('How long does a repair take?');
    expect(call.mock.calls.some(([url]) => url.includes('/published'))).toBe(false);
    expect(sent.external.url).toContain('/entries/e1');
  });

  it('takes the FAQ of before out of a long text, as it was written then', async () => {
    const earlier = {
      question: '1. Is a_b *really* 5 < 6?',
      answer: '- Yes [see "specs"]:\n2) 가격(월) & R&D; ~10% | €5.',
    };
    const written =
      '### 1. Is a\\_b \\*really\\* 5 &lt; 6?\n\n' +
      '\\- Yes \\[see "specs"\\]: 2) 가격(월) & R&amp;D; \\~10% \\| €5.';
    const call = request(`Words.\n\n## Questions\n\n${written}`, 'Text');
    await sendFaq(
      page,
      { ...faq, earlierItems: [earlier] },
      { targets: { connections: [connection] }, products: new Set(), request: call },
    );
    const put = call.mock.calls.find(([, o]) => o.method === 'PUT');
    expect(put[1].body.fields.body['en-US']).toBe(
      'Words.\n\n## Questions\n\n### How long does a repair take?\n\nTwo days.',
    );
  });

  it('adds Markdown to a long text, and refuses one that holds HTML', async () => {
    const call = request('Words.', 'Text');
    await send(connection, { request: call });
    const put = call.mock.calls.find(([, o]) => o.method === 'PUT');
    expect(put[1].body.fields.body['en-US']).toMatch(/^Words\.\n\n## Questions\n\n### How long/);
    await expect(
      send(connection, { request: request('<p>Words.</p>', 'Text') }),
    ).rejects.toMatchObject({ code: 'complex_body' });
  });
});

describe('Shopify', () => {
  it('adds drafts to the product’s FAQ, and leaves the store’s approved ones', async () => {
    box = faqDb(
      brewline({
        catalog_sources: [{ id: 'src', brand_id: BRAND, kind: 'shopify', account: 'x' }],
        shopify_product_faqs: [
          {
            id: 'q1',
            product_id: 'p1',
            question: 'Own?',
            answer: 'A',
            status: 'approved',
            position: 0,
          },
          {
            id: 'q2',
            product_id: 'p1',
            question: 'Earlier?',
            answer: 'A',
            status: 'approved',
            position: 1,
          },
        ],
      }),
    );
    const { sourceKey } = await import('../catalog/sources.js');
    box.rows('catalog_products')[0].source = sourceKey('src');
    const sent = await sendFaq(
      { ...page, product_id: 'p1' },
      { ...faq, earlierItems: [{ question: 'Earlier?', answer: 'A' }] },
      { targets: { connections: [] }, products: new Set(['p1']), userId: PERSON },
    );
    expect(sent).toMatchObject({ target: 'shopify', external: { added: 1 } });
    const rows = box.rows('shopify_product_faqs').sort((a, b) => a.position - b.position);
    expect(rows.map((r) => [r.question, r.status])).toEqual([
      ['Own?', 'approved'],
      ['How long does a repair take?', 'draft'],
      ['Earlier?', 'approved'],
    ]);
  });
});

describe('a run of sends', () => {
  beforeEach(() => {
    box = faqDb(
      brewline({
        faq_pages: [{ id: 'pg', ...page, name: 'Repair', page_type: 'service' }],
        faq_sets: [{ id: 's1', brand_id: BRAND, page_id: 'pg', status: 'ready', attempts: 0 }],
        faq_items: [
          {
            id: 'i1',
            set_id: 's1',
            brand_id: BRAND,
            kind: 'chosen',
            position: 0,
            question: 'A?',
            answer: 'B.',
            answer_state: 'ready',
          },
          {
            id: 'i2',
            set_id: 's1',
            brand_id: BRAND,
            kind: 'chosen',
            position: 1,
            question: 'C?',
            answer_state: 'needed',
          },
        ],
      }),
    );
  });
  const set = () => box.rows('faq_sets')[0];

  it('sends what has an answer and keeps what was sent', async () => {
    expect(await startSends(BRAND, ['s1'])).toEqual({ sending: 1 });
    const sender = vi.fn().mockResolvedValue({ target: 'webflow', external: { id: 'i' } });
    await runSends([{ ...set() }], { send: sender });
    expect(sender.mock.calls[0][1].items).toEqual([{ question: 'A?', answer: 'B.' }]);
    expect(set()).toMatchObject({
      status: 'sent',
      target: 'webflow',
      external: { id: 'i', sent: [{ question: 'A?', answer: 'B.' }] },
    });
    await startSends(BRAND, ['s1']);
    await runSends([{ ...set() }], { send: sender });
    expect(sender.mock.calls[1][1].earlierItems).toEqual([{ question: 'A?', answer: 'B.' }]);
  });

  it('goes back to the answers, with why, when nothing can take a draft', async () => {
    await startSends(BRAND, ['s1']);
    await runSends([{ ...set() }]);
    expect(set()).toMatchObject({ status: 'ready', error: 'no_connection' });
  });

  it('refuses a page without an answer', async () => {
    box.rows('faq_items')[0].answer_state = 'needed';
    await expect(startSends(BRAND, ['s1'])).rejects.toMatchObject({ code: 'nothing_ready' });
  });
});
