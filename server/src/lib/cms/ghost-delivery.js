import * as cheerio from 'cheerio';
import supabaseAdmin from '../../config/supabase.js';
import { logger } from '../logger.js';
import { markDeliveryPublished } from '../content-published.js';
import { readCmsCredentials } from './credentials.js';
import { GhostError, LIMITS, createPost, parseAdminKey, readPost, updatePost } from './ghost.js';

/**
 * Send to CMS to Ghost (#2157; 00698): a page goes to the brand's Ghost
 * site as a draft post, or updates the post its last Ghost send made on that
 * site while that post is still a draft.
 *
 * As WordPress, Ghost has no draft of a live post: a published post written
 * to is live at once. Send to CMS sends drafts only, so a page whose post is
 * live (or scheduled, or sent as a newsletter) goes as a new draft post, and
 * the send says so. content-delivery.js reserves, writes and batches the
 * deliveries as it does for the webhook.
 *
 * The page's JSON-LD goes in the post's head code injection, where Ghost
 * keeps a <script> as it is, instead of its body.
 */

/** A post still a draft: written to, it stays one. */
const DRAFT_STATUSES = new Set(['draft']);

/** The post the page's last Ghost send made on this site, if any, whatever became of that send. */
async function lastPost(draftId, site, deliveryId) {
  const { data, error } = await supabaseAdmin
    .from('content_draft_deliveries')
    .select('id, draft_id, status, published_url, external_id')
    .eq('draft_id', draftId)
    .eq('target', 'ghost')
    .eq('target_collection', site)
    .not('external_id', 'is', null)
    .neq('id', deliveryId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.external_id ? data : null;
}

/**
 * The last send's post, found live by this send before the published check
 * saw it: that send is marked published at the post's address. Best effort.
 */
async function keepPublished(last, post) {
  if (post.status !== 'published' || !/^https?:\/\//i.test(post.url ?? '')) return;
  try {
    await markDeliveryPublished(last, post.url);
  } catch (err) {
    logger.warn(
      { err: { name: err?.name }, deliveryId: last.id },
      '[content-delivery] publish not kept',
    );
  }
}

/** The key the send was refused with: Settings asks for a new one (the connection as the send read it). */
async function markRefused(connection) {
  const { error } = await supabaseAdmin
    .from('brand_cms_connections')
    .update({ status: 'auth_failed', updated_at: new Date().toISOString() })
    .eq('id', connection.id)
    .eq('provider', 'ghost')
    .eq('updated_at', connection.updated_at);
  if (error) logger.warn({ err: error }, '[content-delivery] ghost refusal not kept');
}

/**
 * The page's HTML as Ghost takes it: its JSON-LD blocks out of the body,
 * kept for the post's head (`codeinjection_head`), as they were.
 */
export function toGhostHtml(html) {
  const $ = cheerio.load(html, null, false);
  const jsonLd = $('script').filter(
    (_, el) => String($(el).attr('type') ?? '').toLowerCase() === 'application/ld+json',
  );
  const head = jsonLd
    .toArray()
    .map((el) => $.html(el))
    .join('\n');
  const count = jsonLd.length;
  jsonLd.remove();
  return { html: count ? $.html() : html, head, jsonLd: count };
}

const cut = (text, max) => String(text ?? '').slice(0, max);

/** The post's fields from the page: Ghost's own limits kept, empty ones left out. */
export function ghostPost(page, html) {
  const { html: body, head } = toGhostHtml(html);
  const image = page.featuredImage;
  return {
    title: cut(page.title, LIMITS.title),
    html: body,
    // Empty, Ghost makes one from the title.
    ...(page.slug ? { slug: cut(page.slug, LIMITS.slug) } : {}),
    ...(page.metaDescription
      ? {
          custom_excerpt: cut(page.metaDescription, LIMITS.excerpt),
          meta_description: cut(page.metaDescription, LIMITS.metaDescription),
        }
      : {}),
    ...(page.metaTitle ? { meta_title: cut(page.metaTitle, LIMITS.metaTitle) } : {}),
    ...(image?.src
      ? {
          feature_image: image.src,
          ...(image.alt ? { feature_image_alt: cut(image.alt, 191) } : {}),
        }
      : {}),
    ...(head ? { codeinjection_head: head } : {}),
  };
}

/**
 * Sends one page to the brand's Ghost site. What went wrong is said in our
 * words.
 *
 * @param {{ delivery: { id: string }, page: object, html: string,
 *   connection: { id: string, site_url: string, updated_at: string }, request?: Function }} input
 * @returns {Promise<{ taken: boolean, failure?: string, refused?: boolean, externalId?: string,
 *   collectionId?: string, updated?: boolean, live?: boolean }>}
 *   live: the page's post was live, so a new draft was made
 */
export async function sendToGhost({ delivery, page, html, connection, request }) {
  const site = connection.site_url;
  const post = ghostPost(page, html);
  try {
    const credentials = await readCmsCredentials(connection.id);
    let key = null;
    try {
      key = credentials?.adminKey ? parseAdminKey(credentials.adminKey) : null;
    } catch {
      key = null;
    }
    if (!key) {
      await markRefused(connection);
      return {
        taken: false,
        failure: 'The Ghost key can’t be read. Connect Ghost again.',
        refused: true,
      };
    }
    const last = await lastPost(page.draftId, site, delivery.id);
    const before = last?.external_id ?? null;
    const current = before ? await readPost(site, key, before, { request }) : null;
    const live = Boolean(current && !DRAFT_STATUSES.has(current.status));
    if (live) await keepPublished(last, current);
    let written = null;
    if (current && !live && current.updatedAt) {
      try {
        written = await updatePost(site, key, before, current.updatedAt, post, { request });
      } catch (err) {
        if (!(err instanceof GhostError && err.code === 'not_found')) throw err;
      }
    }
    const updated = Boolean(written);
    written ??= await createPost(site, key, post, { request });
    return {
      taken: true,
      externalId: String(written.id ?? before),
      collectionId: site,
      updated,
      live,
    };
  } catch (err) {
    if (err instanceof GhostError) {
      if (err.code === 'auth_failed') {
        await markRefused(connection);
        return { taken: false, failure: err.message, refused: true };
      }
      return { taken: false, failure: err.message };
    }
    logger.warn(
      { err: { name: err?.name }, deliveryId: delivery.id },
      '[content-delivery] ghost send failed',
    );
    return { taken: false, failure: 'Ghost could not be reached' };
  }
}
