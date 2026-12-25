import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
process.env.CONNECTOR_CREDENTIALS_KEY ??= randomBytes(32).toString('base64');

const { fakeDb } = await import('../catalog/__fixtures__/fake-db.js');
const { saveCredentials } = await import('../catalog/credentials.js');
const { sourceKey } = await import('../catalog/sources.js');
const {
  FAQ_NAMESPACE,
  MAX_QUESTIONS,
  draftPrompt,
  draftedItems,
  faqKey,
  faqMetafieldValue,
  publishProductFaq,
  updateFaqRow,
} = await import('./faq.js');

/**
 * A Shopify store's product FAQ (#3811): only approved questions reach the
 * store, in order, with FAQPage structured data that matches them; a
 * product with none approved has its metafield deleted; and a product of
 * another brand, or of a source that isn't Shopify, is never found.
 */

const SHOP = 'acme-outdoor.myshopify.com';
const CONFIG = { apiKey: 'k', apiSecret: 's', serverUrl: 'https://api', appUrl: 'https://app' };
const NOW = new Date('2026-12-25T12:00:00Z');
const FRESH = {
  accessToken: 'shpat_x',
  refreshToken: 'r',
  expiresAt: '2026-12-25T13:00:00Z',
  scope: 'read_products',
};

const row = (over) => ({
  id: over.id ?? 'q',
  product_id: 'p1',
  question: 'Is it waterproof?',
  answer: 'Yes, to 10,000 mm.',
  status: 'approved',
  position: 0,
  ...over,
});

describe('faqMetafieldValue', () => {
  it('keeps approved questions only, in order, with their FAQPage data', () => {
    const value = faqMetafieldValue([
      row({ id: 'b', question: 'How heavy is it?', answer: '1.2 kg.', position: 1 }),
      row({ id: 'd', question: 'Draft only?', answer: 'Not shown.', status: 'draft' }),
      row({ id: 'a', position: 0 }),
    ]);
    expect(value.items).toEqual([
      { q: 'Is it waterproof?', a: 'Yes, to 10,000 mm.' },
      { q: 'How heavy is it?', a: '1.2 kg.' },
    ]);
    expect(value.jsonld).toEqual({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: [
        {
          '@type': 'Question',
          name: 'Is it waterproof?',
          acceptedAnswer: { '@type': 'Answer', text: 'Yes, to 10,000 mm.' },
        },
        {
          '@type': 'Question',
          name: 'How heavy is it?',
          acceptedAnswer: { '@type': 'Answer', text: '1.2 kg.' },
        },
      ],
    });
    expect(JSON.stringify(value)).not.toContain('Draft only?');
  });

  it('is null when nothing is approved, and holds MAX_QUESTIONS at most', () => {
    expect(faqMetafieldValue([row({ status: 'draft' })])).toBeNull();
    expect(faqMetafieldValue([])).toBeNull();
    const many = Array.from({ length: 12 }, (_, i) =>
      row({ id: `q${i}`, question: `Q${i}?`, position: i }),
    );
    expect(faqMetafieldValue(many).items).toHaveLength(MAX_QUESTIONS);
  });
});

describe('faqKey', () => {
  it('names a Shopify product by its numeric id, and refuses anything else', () => {
    expect(faqKey('8123456789')).toBe('faq_8123456789');
    expect(() => faqKey('gid://shopify/Product/1')).toThrow();
    expect(() => faqKey('../x')).toThrow();
  });
});

describe('drafting', () => {
  it('keeps questions that end in "?", have an answer and repeat nothing', () => {
    const items = draftedItems(
      {
        faq: [
          { question: 'Is it waterproof?', answer: 'Yes.' },
          { question: 'Fits wide feet', answer: 'No question mark.' },
          { question: 'What sizes are there?', answer: '  ' },
          { question: 'What   sizes are there?', answer: '38 to 46.' },
          { question: 'what sizes are there?', answer: 'Repeat.' },
        ],
      },
      ['Is it waterproof?'],
    );
    expect(items).toEqual([{ question: 'What sizes are there?', answer: '38 to 46.' }]);
  });

  it('writes from the catalog facts, in the brand’s language, without repeating approved ones', () => {
    const prompt = draftPrompt({
      product: { title: 'Trail boot', description: 'Leather.', product_brand: 'Acme' },
      variants: [
        { title: '42', price: 120, sale_price: 99, currency: 'EUR', availability: 'in stock' },
      ],
      existing: ['Is it waterproof?'],
      language: 'tr',
    });
    expect(prompt).toContain('Turkish');
    expect(prompt).toContain('- Is it waterproof?');
    expect(prompt).toContain('"price":99');
    expect(prompt).toContain('"regularPrice":120');
  });
});

describe('updateFaqRow', () => {
  it('asks to publish again when a question is approved or an approved one changes', async () => {
    const fake = fakeDb();
    fake.rows('shopify_product_faqs').push(row({ id: 'q1', status: 'draft' }));
    const db = fake.db;
    const draft = fake.rows('shopify_product_faqs')[0];
    expect(
      await updateFaqRow({ ...draft }, { answer: 'Edited.' }, { userId: 'u', db, now: NOW }),
    ).toEqual({
      republish: false,
    });
    expect(
      await updateFaqRow({ ...draft }, { status: 'approved' }, { userId: 'u', db, now: NOW }),
    ).toEqual({
      republish: true,
    });
    expect(fake.rows('shopify_product_faqs')[0]).toMatchObject({
      status: 'approved',
      approved_by: 'u',
      approved_at: NOW.toISOString(),
    });
    const approved = { ...fake.rows('shopify_product_faqs')[0] };
    expect(
      await updateFaqRow(approved, { question: 'New?' }, { userId: 'u', db, now: NOW }),
    ).toEqual({
      republish: true,
    });
  });
});

describe('publishProductFaq', () => {
  async function store({ brandId = 'b1', kind = 'shopify' } = {}) {
    const fake = fakeDb();
    fake.rows('catalog_sources').push({ id: 's1', brand_id: brandId, kind, account: SHOP });
    fake.rows('catalog_products').push({
      id: 'p1',
      brand_id: brandId,
      source: sourceKey('s1'),
      external_id: '8123456789',
      title: 'Trail boot',
      removed_at: null,
    });
    await saveCredentials('s1', FRESH, { db: fake.db });
    return fake;
  }

  function shopify() {
    const calls = [];
    const request = async (url, opts) => {
      calls.push({ url, body: opts.body, token: opts.headers['X-Shopify-Access-Token'] });
      const { query } = opts.body;
      if (query.includes('currentAppInstallation')) {
        return {
          data: { data: { currentAppInstallation: { id: 'gid://shopify/AppInstallation/7' } } },
        };
      }
      if (query.includes('metafieldsSet')) {
        return { data: { data: { metafieldsSet: { metafields: [{ id: 'm' }], userErrors: [] } } } };
      }
      return { data: { data: { metafieldsDelete: { deletedMetafields: [], userErrors: [] } } } };
    };
    return { calls, request };
  }

  it('writes the approved questions only, as the app’s own metafield', async () => {
    const fake = await store();
    fake
      .rows('shopify_product_faqs')
      .push(
        row({ id: 'q1', brand_id: 'b1' }),
        row({ id: 'q2', brand_id: 'b1', question: 'Draft?', status: 'draft', position: 1 }),
      );
    const { calls, request } = shopify();
    const result = await publishProductFaq('b1', 'p1', {
      db: fake.db,
      request,
      config: CONFIG,
      now: NOW,
    });
    expect(result).toEqual({ published: true, approved: 1 });
    expect(calls.every((c) => c.url.startsWith(`https://${SHOP}/admin/api/`))).toBe(true);
    expect(calls.every((c) => c.token === 'shpat_x')).toBe(true);
    const set = calls.find((c) => c.body.query.includes('metafieldsSet'));
    const [metafield] = set.body.variables.metafields;
    expect(metafield).toMatchObject({
      ownerId: 'gid://shopify/AppInstallation/7',
      namespace: FAQ_NAMESPACE,
      key: 'faq_8123456789',
      type: 'json',
    });
    const value = JSON.parse(metafield.value);
    expect(value.items).toEqual([{ q: 'Is it waterproof?', a: 'Yes, to 10,000 mm.' }]);
    expect(metafield.value).not.toContain('Draft?');
  });

  it('deletes the metafield when no question is approved', async () => {
    const fake = await store();
    fake.rows('shopify_product_faqs').push(row({ id: 'q1', brand_id: 'b1', status: 'draft' }));
    const { calls, request } = shopify();
    const result = await publishProductFaq('b1', 'p1', {
      db: fake.db,
      request,
      config: CONFIG,
      now: NOW,
    });
    expect(result).toEqual({ published: true, approved: 0 });
    expect(calls.some((c) => c.body.query.includes('metafieldsSet'))).toBe(false);
    const removed = calls.find((c) => c.body.query.includes('metafieldsDelete'));
    expect(removed.body.variables.metafields).toEqual([
      {
        ownerId: 'gid://shopify/AppInstallation/7',
        namespace: FAQ_NAMESPACE,
        key: 'faq_8123456789',
      },
    ]);
  });

  it('says the store is disconnected when its grant is gone', async () => {
    const fake = await store();
    fake.rows('catalog_source_credentials').length = 0;
    const { calls, request } = shopify();
    expect(
      await publishProductFaq('b1', 'p1', { db: fake.db, request, config: CONFIG, now: NOW }),
    ).toEqual({ published: false, code: 'disconnected' });
    expect(calls).toEqual([]);
  });

  it('finds no product of another brand, nor of a source that isn’t Shopify', async () => {
    const other = await store({ brandId: 'b2' });
    const { request } = shopify();
    await expect(
      publishProductFaq('b1', 'p1', { db: other.db, request, config: CONFIG, now: NOW }),
    ).rejects.toMatchObject({ status: 404, code: 'not_found' });
    const feed = await store({ kind: 'feed_url' });
    await expect(
      publishProductFaq('b1', 'p1', { db: feed.db, request, config: CONFIG, now: NOW }),
    ).rejects.toMatchObject({ status: 404, code: 'not_found' });
  });
});
