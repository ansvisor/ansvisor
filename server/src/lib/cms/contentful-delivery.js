import supabaseAdmin from '../../config/supabase.js';
import { logger } from '../logger.js';
import { readCmsCredentials } from './credentials.js';
import {
  ContentfulError,
  SYMBOL_MAX,
  createEntry,
  readEntry,
  regionOf,
  updateEntry,
} from './contentful.js';
import { htmlToRichText } from './contentful-richtext.js';
import { htmlToMarkdown } from './github-markdown.js';

/**
 * Send to CMS to Contentful (#2158; 00699): a page goes to the brand's
 * space as a draft entry of the content type picked in Settings, its title,
 * body, slug, excerpt and meta in the fields mapped there; or updates the
 * entry its last Contentful send made in that space and environment.
 *
 * Contentful keeps an entry's published version apart from its draft: an
 * update to a published entry changes nothing people read until someone
 * publishes it in Contentful, so the same entry is always written (the send
 * says when it's a published one). Nothing here publishes.
 *
 * The body goes as Rich Text, or as Markdown to a Long text field. The
 * page's JSON-LD stays out: a headless CMS's site renders its own.
 */

/** A Long text field's own limit. */
const TEXT_MAX = 50_000;

/** Where the connection's entries live, as the deliveries keep it (target_collection). */
export const collectionOf = (connection) =>
  `${connection.site_id}/${connection.field_map?.environment ?? 'master'}`;

/** The connection's space, environment and region, as contentful.js takes them. */
export const targetOf = (connection) => ({
  region: regionOf(connection.field_map?.region),
  space: connection.site_id,
  environment: connection.field_map?.environment ?? 'master',
});

/** Whether a connection has a content type with its title and body fields picked. */
export const readyMap = (connection) =>
  Boolean(
    connection?.collection_id &&
    connection.field_map?.locale &&
    connection.field_map?.fields?.title?.id &&
    connection.field_map?.fields?.body?.id,
  );

const cut = (value, type) =>
  String(value ?? '').slice(0, type === 'Symbol' ? SYMBOL_MAX : TEXT_MAX);

/**
 * The entry's fields from the page, each under the locale: only the mapped
 * ones, empty values left out. `images`: the images Rich Text didn't take.
 *
 * @returns {{ fields: Record<string, Record<string, unknown>>, images: number }}
 */
export function contentfulFields(page, html, fieldMap) {
  const { locale, fields: map } = fieldMap;
  const fields = {};
  let images = 0;
  const put = (spec, value) => {
    if (!spec?.id || value == null || value === '') return;
    fields[spec.id] = { [locale]: value };
  };
  put(map.title, cut(page.title, map.title.type));
  if (map.body.type === 'RichText') {
    const rich = htmlToRichText(html);
    images = rich.images;
    put(map.body, rich.document);
  } else {
    put(map.body, cut(htmlToMarkdown(html), 'Text'));
  }
  put(map.slug, page.slug ? cut(page.slug, map.slug?.type) : '');
  put(map.excerpt, page.metaDescription ? cut(page.metaDescription, map.excerpt?.type) : '');
  put(map.metaTitle, cut(page.metaTitle || page.title, map.metaTitle?.type));
  put(
    map.metaDescription,
    page.metaDescription ? cut(page.metaDescription, map.metaDescription?.type) : '',
  );
  return { fields, images };
}

/** The entry the page's last Contentful send made in this space and environment, if any. */
async function lastEntry(draftId, collection, deliveryId) {
  const { data, error } = await supabaseAdmin
    .from('content_draft_deliveries')
    .select('id, external_id')
    .eq('draft_id', draftId)
    .eq('target', 'contentful')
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
    .eq('provider', 'contentful')
    .eq('updated_at', connection.updated_at);
  if (error) logger.warn({ err: error }, '[content-delivery] contentful refusal not kept');
}

/**
 * Sends one page to the brand's Contentful space. What went wrong is said
 * in our words.
 *
 * @returns {Promise<{ taken: boolean, failure?: string, refused?: boolean, externalId?: string,
 *   collectionId?: string, updated?: boolean, live?: boolean, changed?: { images: number } }>}
 *   live: the entry is published, so the change waits for a publish in Contentful
 */
export async function sendToContentful({ delivery, page, html, connection, request }) {
  if (!readyMap(connection)) {
    return {
      taken: false,
      failure: 'Pick a content type and its fields for Contentful in Settings › Integrations.',
    };
  }
  const target = targetOf(connection);
  const collection = collectionOf(connection);
  const { fields, images } = contentfulFields(page, html, connection.field_map);
  try {
    const credentials = await readCmsCredentials(connection.id);
    if (!credentials?.token) {
      await markRefused(connection);
      return {
        taken: false,
        failure: 'The Contentful token can’t be read. Connect Contentful again.',
        refused: true,
      };
    }
    const { token } = credentials;
    const before = await lastEntry(page.draftId, collection, delivery.id);
    const current = before ? await readEntry(target, token, before, { request }) : null;
    let written = null;
    if (current && !current.archived && current.version != null) {
      try {
        // A PUT replaces every field: the ones the page doesn't fill stay as they are.
        written = await updateEntry(
          target,
          token,
          before,
          current.version,
          { ...current.fields, ...fields },
          { request },
        );
      } catch (err) {
        if (!(err instanceof ContentfulError && err.code === 'not_found')) throw err;
      }
    }
    const updated = Boolean(written);
    written ??= await createEntry(target, token, connection.collection_id, fields, { request });
    return {
      taken: true,
      externalId: String(written.id ?? before),
      collectionId: collection,
      updated,
      live: Boolean(updated && current?.published),
      changed: { images },
    };
  } catch (err) {
    if (err instanceof ContentfulError) {
      if (err.code === 'auth_failed') {
        await markRefused(connection);
        return { taken: false, failure: err.message, refused: true };
      }
      return { taken: false, failure: err.message };
    }
    logger.warn(
      { err: { name: err?.name }, deliveryId: delivery.id },
      '[content-delivery] contentful send failed',
    );
    return { taken: false, failure: 'Contentful could not be reached' };
  }
}
