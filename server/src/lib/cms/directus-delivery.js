import * as cheerio from 'cheerio';
import supabaseAdmin from '../../config/supabase.js';
import { logger } from '../logger.js';
import { markDeliveryPublished } from '../content-published.js';
import { readCmsCredentials } from './credentials.js';
import { DirectusError, createItem, readItem, readTarget, updateItem } from './directus.js';
import { htmlToMarkdown, liveUrlOf } from './github-markdown.js';
import { jsonLdText } from './webflow-items.js';

/**
 * Send to CMS to Directus (#2163; 00736): a page goes to the brand's
 * Directus as an item of the collection picked in Settings, with the status
 * picked there as draft, its title, body, slug, excerpt, meta and JSON-LD in
 * the fields mapped; or updates the item its last Directus send made in that
 * collection, while that item is still a draft.
 *
 * Each send first reads that the status field still has the values picked
 * (directus.js, readTarget): a field can be changed after Settings checked
 * it. Directus keeps no draft of a published item, so as in Ghost, a page
 * whose item is no longer a draft goes as a new one, and the send says so.
 * Nothing here publishes.
 */

/** Where the connection's items live, as the deliveries keep it (target_collection). */
export const collectionOf = (connection) =>
  `${connection.site_url}/items/${connection.collection_id}`;

/** Whether a connection has a collection with its title, body and status fields picked. */
export const readyMap = (connection) =>
  Boolean(
    connection?.collection_id &&
    connection.field_map?.fields?.title?.id &&
    connection.field_map?.fields?.body?.id &&
    connection.field_map?.status?.field &&
    connection.field_map.status.draft &&
    connection.field_map.status.published,
  );

/** The page's live address from the brand's pattern, or null without one (or a bad one). */
export function liveUrl(pattern, send) {
  if (!pattern || !send.slug) return null;
  try {
    return liveUrlOf(pattern, { slug: send.slug, date: String(send.sent_at).slice(0, 10) });
  } catch {
    return null;
  }
}

/** The page's HTML without its JSON-LD, which has a field of its own. */
function withoutJsonLd(html) {
  const $ = cheerio.load(html, null, false);
  const scripts = $('script');
  if (!scripts.length) return html;
  scripts.remove();
  return $.html();
}

/**
 * The item's fields from the page: only the mapped ones, empty values left
 * out; but the JSON-LD goes empty when the page has none, so an item sent
 * again loses what the page no longer says. The body goes as HTML to a
 * WYSIWYG field, else as Markdown.
 *
 * @returns {Record<string, unknown>}
 */
export function directusFields(page, html, jsonLd, map) {
  const fields = {};
  const put = (spec, value) => {
    if (!spec?.id || !value) return;
    fields[spec.id] = spec.max ? String(value).slice(0, spec.max) : String(value);
  };
  put(map.title, page.title);
  // Never cut: a body cut short would read as a whole one.
  fields[map.body.id] = map.body.type === 'html' ? withoutJsonLd(html) : htmlToMarkdown(html);
  put(map.slug, page.slug);
  put(map.excerpt, page.metaDescription);
  put(map.metaTitle, page.metaTitle || page.title);
  put(map.metaDescription, page.metaDescription);
  if (map.jsonLd?.id) {
    const text = jsonLd?.length ? jsonLdText(jsonLd) : '';
    fields[map.jsonLd.id] =
      map.jsonLd.type === 'json' ? (text ? JSON.parse(text) : null) : text || null;
  }
  return fields;
}

/** The page's last Directus send that made an item in this collection, if any. */
async function lastSend(draftId, collection, deliveryId) {
  const { data, error } = await supabaseAdmin
    .from('content_draft_deliveries')
    .select('id, draft_id, status, published_url, external_id, slug, sent_at')
    .eq('draft_id', draftId)
    .eq('target', 'directus')
    .eq('target_collection', collection)
    .not('external_id', 'is', null)
    .neq('id', deliveryId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.external_id ? data : null;
}

/**
 * The last send's item, found published by this send before the published
 * check saw it: that send is marked published at its live address. Best effort.
 */
async function keepPublished(last, connection) {
  const url = liveUrl(connection.field_map.liveUrl, last);
  if (!url || last.status === 'published') return;
  try {
    await markDeliveryPublished(last, url);
  } catch (err) {
    logger.warn(
      { err: { name: err?.name }, deliveryId: last.id },
      '[content-delivery] publish not kept',
    );
  }
}

/** The token the send was refused with: Settings asks for a new one (the connection as read). */
async function markRefused(connection) {
  const { error } = await supabaseAdmin
    .from('brand_cms_connections')
    .update({ status: 'auth_failed', updated_at: new Date().toISOString() })
    .eq('id', connection.id)
    .eq('provider', 'directus')
    .eq('updated_at', connection.updated_at);
  if (error) logger.warn({ err: error }, '[content-delivery] directus refusal not kept');
}

/**
 * Sends one page to the brand's Directus. What went wrong is said in our
 * words.
 *
 * @returns {Promise<{ taken: boolean, failure?: string, refused?: boolean, externalId?: string,
 *   collectionId?: string, updated?: boolean, live?: boolean }>}
 *   live: the page's item was no longer a draft, so a new one was made beside it
 */
export async function sendToDirectus({ delivery, page, html, jsonLd, connection, request }) {
  if (!readyMap(connection)) {
    return {
      taken: false,
      failure:
        'Pick a collection, its fields and its draft status for Directus in Settings › Integrations.',
    };
  }
  const { site_url: site, collection_id: name, field_map: map } = connection;
  const collection = collectionOf(connection);
  let live = false;
  try {
    const token = (await readCmsCredentials(connection.id))?.token;
    if (!token) {
      await markRefused(connection);
      return {
        taken: false,
        failure: 'The Directus token can’t be read. Connect Directus again.',
        refused: true,
      };
    }
    const target = await readTarget(site, token, name, map, { request });
    const fields = directusFields(page, html, jsonLd, target.fields);
    const { field, draft, published } = target.status;
    const last = await lastSend(page.draftId, collection, delivery.id);
    const current = last
      ? await readItem(
          site,
          token,
          name,
          { key: target.key, field, id: last.external_id },
          { request },
        )
      : null;
    // Whatever isn't the draft status may be live: only a draft is written to.
    live = Boolean(current && current.status !== draft);
    if (current?.status === published) await keepPublished(last, connection);
    const updated = Boolean(current && !live);
    const written = updated
      ? await updateItem(site, token, name, target, current.id, fields, { request })
      : await createItem(site, token, name, target, fields, { request });
    return { taken: true, externalId: written.id, collectionId: collection, updated, live };
  } catch (err) {
    if (err instanceof DirectusError) {
      if (err.code === 'auth_failed') {
        await markRefused(connection);
        return { taken: false, failure: err.message, refused: true };
      }
      return {
        taken: false,
        failure:
          live && err.code === 'refused'
            ? 'This page’s item in Directus is no longer a draft, so the page went as a new item, and Directus refused it. If the slug must be unique there, set the item back to draft, then send again.'
            : err.message,
        ...(err.itemId ? { externalId: err.itemId, collectionId: collection } : {}),
      };
    }
    logger.warn(
      { err: { name: err?.name }, deliveryId: delivery.id },
      '[content-delivery] directus send failed',
    );
    return { taken: false, failure: 'Directus could not be reached' };
  }
}
