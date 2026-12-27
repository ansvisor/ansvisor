import supabaseAdmin from '../../config/supabase.js';
import { logger } from '../logger.js';
import { readCmsCredentials } from './credentials.js';
import { htmlToMarkdown } from './github-markdown.js';
import { SanityError, createDraft, readDocument, updateDraft } from './sanity.js';
import { htmlToPortableText } from './sanity-portable-text.js';
import { jsonLdText } from './webflow-items.js';

/**
 * Send to CMS to Sanity (#2160; 00738): a page goes to the brand's Sanity
 * dataset as a draft document of the type picked in Settings, its title,
 * body, slug, excerpt, meta and JSON-LD in the fields mapped there; or
 * updates the draft of the document its last Sanity send made. A published
 * document keeps what people read: the change waits in its draft. Nothing
 * here publishes (sanity.js writes drafts only).
 */

/** The project and dataset a connection writes to. */
export const targetOf = (connection) => ({
  projectId: connection.site_id,
  dataset: connection.account,
});

/** Where the connection's documents live, as the deliveries keep it (target_collection). */
export const collectionOf = (connection) =>
  `${connection.site_id}/${connection.account}/${connection.collection_id}`;

/** Whether a connection has a document type with its title and body fields picked. */
export const readyMap = (connection) =>
  Boolean(
    connection?.collection_id &&
    connection.field_map?.fields?.title?.id &&
    connection.field_map?.fields?.body?.id,
  );

/**
 * The document's fields from the page: only the mapped ones, empty values
 * left out; but the JSON-LD is cleared when the page has none, so a document
 * sent again loses what the page no longer says. `images`: the images
 * Portable Text didn't take.
 *
 * @returns {{ fields: Record<string, unknown>, clear: string[], images: number }}
 */
export function sanityFields(page, html, jsonLd, map) {
  // No prototype: a name is only ever a key of the document.
  const fields = Object.create(null);
  const clear = [];
  let images = 0;
  const put = (spec, value) => {
    if (!spec?.id || !value) return;
    fields[spec.id] = spec.type === 'slug' ? { _type: 'slug', current: value } : String(value);
  };
  put(map.title, page.title);
  if (map.body.type === 'blocks') {
    const body = htmlToPortableText(html);
    images = body.images;
    fields[map.body.id] = body.blocks;
  } else {
    fields[map.body.id] = htmlToMarkdown(html);
  }
  put(map.slug, page.slug);
  put(map.excerpt, page.metaDescription);
  put(map.metaTitle, page.metaTitle || page.title);
  put(map.metaDescription, page.metaDescription);
  if (map.jsonLd?.id) {
    if (jsonLd?.length) fields[map.jsonLd.id] = jsonLdText(jsonLd);
    else clear.push(map.jsonLd.id);
  }
  return { fields, clear, images };
}

/** The document the page's last Sanity send made in this dataset and type, if any. */
async function lastDocument(draftId, collection, deliveryId) {
  const { data, error } = await supabaseAdmin
    .from('content_draft_deliveries')
    .select('id, external_id')
    .eq('draft_id', draftId)
    .eq('target', 'sanity')
    .eq('target_collection', collection)
    .not('external_id', 'is', null)
    .neq('id', deliveryId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.external_id ?? null;
}

/** The token the send was refused with: Settings asks for a new one (the connection as read). */
async function markRefused(connection) {
  const { error } = await supabaseAdmin
    .from('brand_cms_connections')
    .update({ status: 'auth_failed', updated_at: new Date().toISOString() })
    .eq('id', connection.id)
    .eq('provider', 'sanity')
    .eq('updated_at', connection.updated_at);
  if (error) logger.warn({ err: error }, '[content-delivery] sanity refusal not kept');
}

/**
 * Sends one page to the brand's Sanity dataset. What went wrong is said in
 * our words.
 *
 * @returns {Promise<{ taken: boolean, failure?: string, refused?: boolean, externalId?: string,
 *   collectionId?: string, updated?: boolean, live?: boolean, changed?: { images: number } }>}
 *   live: the page's document is published; the change waits in its draft
 */
export async function sendToSanity({ delivery, page, html, jsonLd, connection, request }) {
  if (!readyMap(connection)) {
    return {
      taken: false,
      failure: 'Pick a document type and its fields for Sanity in Settings › Integrations.',
    };
  }
  const target = targetOf(connection);
  const type = connection.collection_id;
  const collection = collectionOf(connection);
  try {
    const { fields, clear, images } = sanityFields(page, html, jsonLd, connection.field_map.fields);
    const token = (await readCmsCredentials(connection.id))?.token;
    if (!token) {
      await markRefused(connection);
      return {
        taken: false,
        failure: 'The Sanity token can’t be read. Connect Sanity again.',
        refused: true,
      };
    }
    const before = await lastDocument(page.draftId, collection, delivery.id);
    const current = before ? await readDocument(target, token, before, { request }) : null;
    const same = current?.type === type ? current : null;
    const written = same
      ? await updateDraft(target, token, same, fields, clear, { request })
      : await createDraft(target, token, type, fields, { request });
    return {
      taken: true,
      externalId: written.id,
      collectionId: collection,
      updated: Boolean(same),
      live: Boolean(same?.published),
      changed: { images },
    };
  } catch (err) {
    if (err instanceof SanityError) {
      if (err.code === 'auth_failed') {
        await markRefused(connection);
        return { taken: false, failure: err.message, refused: true };
      }
      return {
        taken: false,
        failure: err.message,
        // Sanity may have taken it: the next send finds the draft instead of making a second.
        ...(err.documentId ? { externalId: err.documentId, collectionId: collection } : {}),
      };
    }
    logger.warn(
      { err: { name: err?.name }, deliveryId: delivery.id },
      '[content-delivery] sanity send failed',
    );
    return { taken: false, failure: 'Sanity could not be reached' };
  }
}
