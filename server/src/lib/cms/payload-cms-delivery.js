import supabaseAdmin from '../../config/supabase.js';
import { logger } from '../logger.js';
import { readCmsCredentials } from './credentials.js';
import { htmlToMarkdown } from './github-markdown.js';
import {
  PayloadCmsError,
  checkCollection,
  createDocument,
  readDocument,
  updateDocument,
} from './payload-cms.js';
import { htmlToLexical } from './payload-cms-lexical.js';
import { jsonLdText } from './webflow-items.js';

/**
 * Send to CMS to Payload (#2162; 00737): a page goes to the brand's Payload
 * as a draft document of the collection picked in Settings, its title, body,
 * slug, excerpt, meta and JSON-LD in the fields mapped there; or updates the
 * document its last Payload send made in that collection.
 *
 * Each send first reads that the collection still keeps drafts and has the
 * fields (payload-cms.js, checkCollection): a deploy can change both after
 * Settings checked them, and without drafts the page would be live at once.
 * Payload keeps a published document's draft apart, so the same document is
 * always written. Nothing here publishes.
 */

/** Where the connection's documents live, as the deliveries keep it (target_collection). */
export const collectionOf = (connection) =>
  `${connection.site_url}/api/${connection.collection_id}`;

/** Who signs in: the users collection (`account`) and the key. */
export const signOf = (connection, credentials) =>
  connection.account && credentials?.key
    ? { users: connection.account, key: credentials.key }
    : null;

/** Whether a connection has a collection with its title and body fields picked. */
export const readyMap = (connection) =>
  Boolean(
    connection?.collection_id &&
    connection.field_map?.fields?.title?.id &&
    connection.field_map?.fields?.body?.id,
  );

/**
 * Puts a value at a field's path: "meta.title" goes in the group `meta`.
 * Steps only into what the document holds itself, and its groups inherit
 * nothing: no path ("constructor.prototype.x") leads to an object the rest
 * of the server uses.
 */
function putAt(data, path, value) {
  const parts = path.split('.');
  const last = parts.pop();
  let group = data;
  for (const part of parts) {
    if (!Object.hasOwn(group, part) || group[part] == null) group[part] = Object.create(null);
    group = group[part];
  }
  group[last] = value;
}

/**
 * The document's fields from the page: only the mapped ones, empty values
 * left out; but the JSON-LD goes empty when the page has none, so a document
 * sent again loses what the page no longer says. `images`: the images rich
 * text didn't take.
 *
 * @returns {{ data: Record<string, unknown>, images: number }}
 */
export function payloadCmsFields(page, html, jsonLd, map) {
  const data = Object.create(null);
  let images = 0;
  const put = (field, value) => {
    if (field?.id && value) putAt(data, field.id, String(value));
  };
  put(map.title, page.title);
  if (map.body.type === 'text') {
    putAt(data, map.body.id, htmlToMarkdown(html));
  } else {
    const body = htmlToLexical(html);
    images = body.images;
    putAt(data, map.body.id, body.state);
  }
  put(map.slug, page.slug);
  put(map.excerpt, page.metaDescription);
  put(map.metaTitle, page.metaTitle || page.title);
  put(map.metaDescription, page.metaDescription);
  if (map.jsonLd?.id) {
    const text = jsonLd?.length ? jsonLdText(jsonLd) : '';
    putAt(
      data,
      map.jsonLd.id,
      map.jsonLd.type === 'text' ? text || null : text ? JSON.parse(text) : null,
    );
  }
  return { data, images };
}

/** The document the page's last Payload send made in this collection, if any. */
async function lastDocument(draftId, collection, deliveryId) {
  const { data, error } = await supabaseAdmin
    .from('content_draft_deliveries')
    .select('id, external_id')
    .eq('draft_id', draftId)
    .eq('target', 'payload_cms')
    .eq('target_collection', collection)
    .not('external_id', 'is', null)
    .neq('id', deliveryId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.external_id ?? null;
}

/** The key the send was refused with: Settings asks for a new one (the connection as read). */
async function markRefused(connection) {
  const { error } = await supabaseAdmin
    .from('brand_cms_connections')
    .update({ status: 'auth_failed', updated_at: new Date().toISOString() })
    .eq('id', connection.id)
    .eq('provider', 'payload_cms')
    .eq('updated_at', connection.updated_at);
  if (error) logger.warn({ err: error }, '[content-delivery] payload cms refusal not kept');
}

/**
 * Sends one page to the brand's Payload. What went wrong is said in our
 * words.
 *
 * @returns {Promise<{ taken: boolean, failure?: string, refused?: boolean, externalId?: string,
 *   collectionId?: string, updated?: boolean, live?: boolean, changed?: { images: number } }>}
 *   live: the page's document is published, and the change waits for a
 *   publish in Payload
 */
export async function sendToPayloadCms({ delivery, page, html, jsonLd, connection, request }) {
  if (!readyMap(connection)) {
    return {
      taken: false,
      failure: 'Pick a collection and its fields for Payload in Settings › Integrations.',
    };
  }
  const { site_url: site, collection_id: slug } = connection;
  const { fields: map } = connection.field_map;
  const collection = collectionOf(connection);
  try {
    const { data, images } = payloadCmsFields(page, html, jsonLd, map);
    const sign = signOf(connection, await readCmsCredentials(connection.id));
    if (!sign) {
      await markRefused(connection);
      return {
        taken: false,
        failure: 'The Payload API key can’t be read. Connect Payload again.',
        refused: true,
      };
    }
    await checkCollection(site, sign, slug, Object.values(map), { request });
    const before = await lastDocument(page.draftId, collection, delivery.id);
    const current = before ? await readDocument(site, sign, slug, before, { request }) : null;
    const options = { request, must: [...(page.title ? [map.title.id] : []), map.body.id] };
    const written = current
      ? await updateDocument(site, sign, slug, before, data, options)
      : await createDocument(site, sign, slug, data, options);
    return {
      taken: true,
      externalId: written.id,
      collectionId: collection,
      updated: Boolean(current),
      live: Boolean(current?.published),
      changed: { images },
    };
  } catch (err) {
    if (err instanceof PayloadCmsError) {
      if (err.code === 'auth_failed') {
        await markRefused(connection);
        return { taken: false, failure: err.message, refused: true };
      }
      return {
        taken: false,
        failure: err.message,
        ...(err.documentId ? { externalId: err.documentId, collectionId: collection } : {}),
      };
    }
    logger.warn(
      { err: { name: err?.name }, deliveryId: delivery.id },
      '[content-delivery] payload cms send failed',
    );
    return { taken: false, failure: 'Payload could not be reached' };
  }
}
