import supabaseAdmin from '../../config/supabase.js';
import { sourceKey } from '../catalog/sources.js';
import { ContentfulError, findEntries, readContentType, updateEntry } from '../cms/contentful.js';
import { targetOf } from '../cms/contentful-delivery.js';
import { readCmsCredentials } from '../cms/credentials.js';
import { FramerError, changeItemAt } from '../cms/framer.js';
import { htmlToMarkdown } from '../cms/github-markdown.js';
import {
  WebflowError,
  getCollection,
  itemsBySlug,
  listCollections,
  listSites,
  suggestFieldMap,
  updateItem,
} from '../cms/webflow.js';
import { FaqError, addFaqDrafts } from '../shopify/faq.js';
import { SendError, faqField, mergeHtml, mergeJsonLd, mergeRichText } from './merge.js';
import { faqHtml, itemsHtml } from './render.js';

/**
 * A page's FAQ put in its site's draft (Content › FAQs, #3867). Only where
 * the site keeps a change apart from what visitors see until someone
 * publishes it there:
 *
 *   - Shopify products: drafts in the store's product FAQ (shopify/faq.js),
 *     each shown on the store only once a person approves it;
 *   - Webflow: the item's staged version, live with the site's next publish;
 *   - Framer: the item, live with the site's next publish;
 *   - Contentful: the entry's draft version, live once it is published.
 *
 * The page's own item is found by its address, only the field the FAQ goes
 * to (and the structured data's) is written, over what is there now, other
 * people's unpublished edits with it. Nothing here publishes. Every other
 * site takes the answers as a download.
 */

export const DRAFT_PROVIDERS = ['webflow', 'framer', 'contentful'];

/** The brand's connections that take a draft, and its Shopify products' catalog sources. */
export async function draftTargets(brandId, { db = supabaseAdmin } = {}) {
  const [cms, shopify] = await Promise.all([
    db
      .from('brand_cms_connections')
      .select(
        'id, brand_id, provider, status, composio_account_id, composio_entity_id, site_id, collection_id, field_map, updated_at',
      )
      .eq('brand_id', brandId)
      .in('provider', DRAFT_PROVIDERS)
      .neq('status', 'auth_failed'),
    db.from('catalog_sources').select('id').eq('brand_id', brandId).eq('kind', 'shopify'),
  ]);
  if (cms.error) throw new Error(`brand_cms_connections read: ${cms.error.message}`);
  if (shopify.error) throw new Error(`catalog_sources read: ${shopify.error.message}`);
  const connections = (cms.data ?? []).sort(
    (a, b) => DRAFT_PROVIDERS.indexOf(a.provider) - DRAFT_PROVIDERS.indexOf(b.provider),
  );
  return { connections, shopify: (shopify.data ?? []).map((s) => sourceKey(s.id)) };
}

/** Which of these products are in the brand's Shopify store. */
export async function shopifyProducts(brandId, productIds, sources, { db = supabaseAdmin } = {}) {
  if (!productIds.length || !sources.length) return new Set();
  const { data, error } = await db
    .from('catalog_products')
    .select('id')
    .eq('brand_id', brandId)
    .in('source', sources)
    .in('id', productIds)
    .is('removed_at', null);
  if (error) throw new Error(`catalog_products read: ${error.message}`);
  return new Set((data ?? []).map((p) => p.id));
}

const bare = (host) => host.toLowerCase().replace(/^www\./, '');
const segments = (url) =>
  new URL(url).pathname
    .split('/')
    .filter(Boolean)
    .map((part) => {
      try {
        return decodeURIComponent(part);
      } catch {
        return part;
      }
    });

/** Webflow: the item at /{collection}/{slug}, its staged fields. Null when the page isn't one. */
async function toWebflow(connection, page, faq) {
  const account = {
    entityId: connection.composio_entity_id,
    accountId: connection.composio_account_id,
  };
  const path = segments(page.url);
  // Another depth is a page of the Designer's, or a locale's version.
  if (path.length !== 2 || !connection.site_id) return null;
  const site = (await listSites(account)).find((s) => s.id === connection.site_id);
  if (!site) return null;
  if (
    site.host &&
    !site.host.endsWith('.webflow.io') &&
    bare(site.host) !== bare(new URL(page.url).hostname)
  ) {
    return null;
  }
  const found = (await listCollections(account, site.id)).find((c) => c.slug === path[0]);
  if (!found) return null;
  const items = await itemsBySlug(account, found.id, path[1]);
  if (!items.length) return null;
  if (items.length > 1) throw new SendError('several_items');
  const [item] = items;
  const { fields } = await getCollection(account, found.id);
  const mapped =
    found.id === connection.collection_id ? (connection.field_map ?? {}) : suggestFieldMap(fields);
  const field = faqField(
    fields.filter((f) => f.type === 'RichText').map((f) => ({ id: f.slug, name: f.name })),
    found.id === connection.collection_id ? mapped.body : null,
  );
  const fieldData = {
    [field.id]: mergeHtml(item.fields[field.id], { ...faq, asFaq: field.asFaq }),
  };
  const data = mapped.jsonLd ? mergeJsonLd(item.fields[mapped.jsonLd], faq) : null;
  if (data) fieldData[mapped.jsonLd] = data;
  await updateItem(account, found.id, item.id, fieldData);
  return {
    id: item.id,
    collection: found.id,
    url: 'https://webflow.com/dashboard',
    jsonLd: Boolean(data),
  };
}

/** Framer: the item whose detail page is at the page's path. */
async function toFramer(connection, page, faq, { connect } = {}) {
  const credentials = await readCmsCredentials(connection.id);
  if (!credentials?.apiKey) throw new SendError('refused');
  const { hostname, pathname } = new URL(page.url);
  let path = pathname.replace(/\/+$/, '');
  try {
    path = decodeURIComponent(path);
  } catch {
    // Kept as it is.
  }
  let jsonLd = false;
  const written = await changeItemAt(
    connection.site_id,
    credentials.apiKey,
    { host: hostname, path },
    (item, { fields, collectionId }) => {
      const map = collectionId === connection.collection_id ? (connection.field_map ?? {}) : {};
      const field = faqField(
        fields.filter((f) => f.type === 'formattedText'),
        map.body,
      );
      const value = mergeHtml(item.fieldData?.[field.id]?.value, { ...faq, asFaq: field.asFaq });
      const next = { [field.id]: { type: 'formattedText', value, contentType: 'html' } };
      const data = map.jsonLd ? mergeJsonLd(item.fieldData?.[map.jsonLd]?.value, faq) : null;
      if (data) next[map.jsonLd] = { type: 'string', value: data };
      jsonLd = Boolean(data);
      return next;
    },
    connect ? { connect } : undefined,
  );
  return (
    written && {
      id: written.id,
      collection: written.collectionId,
      url: `https://framer.com/projects/${connection.site_id}`,
      jsonLd,
    }
  );
}

/** A Long text field's Markdown with the FAQ after it; ours of before, as it was written, taken out. */
function mergeMarkdown(value, { heading, items, earlierItems = [], asFaq }) {
  let text = String(value ?? '');
  if (/<\/?[a-z][^>]*>/i.test(text)) throw new SendError('complex_body');
  for (const item of earlierItems) {
    text = text.replace(htmlToMarkdown(itemsHtml([item])).trim(), '');
  }
  text = text.replace(/\n{3,}/g, '\n\n').trimEnd();
  const added = htmlToMarkdown(asFaq ? itemsHtml(items) : faqHtml(heading, items)).trim();
  // The heading ours left behind is the one the new questions go under.
  const [title, ...rest] = added.split('\n\n');
  if (!asFaq && text.endsWith(title)) return `${text}\n\n${rest.join('\n\n')}`;
  return text ? `${text}\n\n${added}` : added;
}

/** Contentful: the entry of the picked content type with the page's slug, against its version. */
async function toContentful(connection, page, faq, { request } = {}) {
  const { locale, fields: map } = connection.field_map ?? {};
  const slug = segments(page.url).pop();
  if (!connection.collection_id || !locale || !map?.slug?.id || !slug) return null;
  const credentials = await readCmsCredentials(connection.id);
  if (!credentials?.token) throw new SendError('refused');
  const target = targetOf(connection);
  const { token } = credentials;
  const entries = await findEntries(
    target,
    token,
    connection.collection_id,
    { field: map.slug.id, locale, value: slug },
    { request },
  );
  if (!entries.length) return null;
  if (entries.length > 1) throw new SendError('several_items');
  const [entry] = entries;
  const type = await readContentType(target, token, connection.collection_id, { request });
  const field = faqField(
    type.fields.filter((f) => f.type === 'RichText' || f.type === 'Text'),
    map.body?.id,
  );
  const now = entry.fields[field.id]?.[locale];
  const merge = { ...faq, asFaq: field.asFaq };
  const value = field.type === 'RichText' ? mergeRichText(now, merge) : mergeMarkdown(now, merge);
  await updateEntry(
    target,
    token,
    entry.id,
    entry.version,
    { ...entry.fields, [field.id]: { ...entry.fields[field.id], [locale]: value } },
    { request },
  );
  return {
    id: entry.id,
    collection: connection.collection_id,
    url: `https://app.contentful.com/spaces/${target.space}/environments/${target.environment}/entries/${entry.id}`,
    // A headless site renders its own structured data.
    jsonLd: false,
  };
}

const SENDERS = { webflow: toWebflow, framer: toFramer, contentful: toContentful };

/** A CMS's own refusal as the code a person is told by. */
export function sendErrorCode(err) {
  if (err instanceof SendError) return err.code;
  if (err instanceof FaqError) return err.code === 'full' ? 'shopify_full' : 'no_item';
  if (err instanceof WebflowError || err instanceof FramerError || err instanceof ContentfulError) {
    if (['auth_failed', 'no_access', 'missing_scopes'].includes(err.code)) return 'refused';
    if (['unreachable', 'busy'].includes(err.code)) return 'unreachable';
    if (err.code === 'conflict') return 'conflict';
    if (err.code === 'not_found') return 'no_item';
  }
  return 'failed';
}

/**
 * Puts one page's FAQ in its site's draft: where the brand's product is, or
 * the first connected site that has the page.
 *
 * @param {{ url: string, product_id: string|null, brand_id: string }} page
 * @param {{ heading: string, items: Array<{ question: string, answer: string }>,
 *   earlierItems: Array<{ question: string, answer: string }> }} faq
 * @returns {Promise<{ target: string, external: object }>}
 */
export async function sendFaq(
  page,
  faq,
  { targets, products, userId, db = supabaseAdmin, ...opts },
) {
  const earlier = faq.earlierItems.map((i) => i.question);
  if (page.product_id && products.has(page.product_id)) {
    const { added } = await addFaqDrafts(page.brand_id, page.product_id, faq.items, {
      earlier,
      userId,
      db,
    });
    return { target: 'shopify', external: { id: page.product_id, added, jsonLd: true } };
  }
  if (!targets.connections.length) throw new SendError('no_connection');
  for (const connection of targets.connections) {
    const external = await SENDERS[connection.provider](
      connection,
      page,
      { ...faq, earlier },
      opts,
    );
    if (external) return { target: connection.provider, external };
  }
  throw new SendError('no_item');
}
