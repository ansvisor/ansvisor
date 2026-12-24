import { createHash, randomBytes } from 'node:crypto';
import supabaseAdmin from '../../config/supabase.js';

/**
 * The OAuth `state` of a Shopify install started in Ansvisor (#1266, 00697):
 * a random value the browser carries to Shopify and back. Only its sha-256
 * is kept, with the person, workspace, brand and shop it was made for; it is
 * used once, within STATE_TTL_MS. A callback whose state isn't found, is
 * old, or names another shop connects nothing.
 */

/** How long a started install may take. */
export const STATE_TTL_MS = 10 * 60 * 1000;

/** The sha-256 of a one-time value, as kept. */
export function hashToken(value) {
  return createHash('sha256').update(String(value), 'utf8').digest('hex');
}

/** A fresh one-time value: 32 random bytes, url-safe. */
export function newToken() {
  return randomBytes(32).toString('base64url');
}

/**
 * A new state for an install the person starts.
 *
 * @param {{ userId: string, organizationId: string, brandId: string, shop: string }} who
 * @returns {Promise<string>} the state to send to Shopify
 */
export async function createState(
  { userId, organizationId, brandId, shop },
  { db = supabaseAdmin, now = new Date() } = {},
) {
  const state = newToken();
  const { error } = await db.from('shopify_oauth_states').insert({
    state_hash: hashToken(state),
    user_id: userId,
    organization_id: organizationId,
    brand_id: brandId,
    shop,
    expires_at: new Date(now.getTime() + STATE_TTL_MS).toISOString(),
  });
  if (error) throw new Error(`shopify_oauth_states write: ${error.code ?? 'error'}`);
  // Old ones go as new ones come: the table never grows.
  await db.from('shopify_oauth_states').delete().lt('expires_at', now.toISOString());
  return state;
}

/**
 * The state's install, used up: deleted whatever it says, so it never
 * works twice. Null when it isn't known, has expired, or was made for
 * another shop.
 *
 * @returns {Promise<{ user_id: string, organization_id: string, brand_id: string, shop: string } | null>}
 */
export async function consumeState(state, shop, { db = supabaseAdmin, now = new Date() } = {}) {
  if (typeof state !== 'string' || state.length < 20 || state.length > 200) return null;
  const { data, error } = await db
    .from('shopify_oauth_states')
    .delete()
    .eq('state_hash', hashToken(state))
    .select('user_id, organization_id, brand_id, shop, expires_at');
  if (error) throw new Error(`shopify_oauth_states delete: ${error.code ?? 'error'}`);
  const row = Array.isArray(data) ? data[0] : null;
  if (!row || row.shop !== shop || Date.parse(row.expires_at) <= now.getTime()) return null;
  return {
    user_id: row.user_id,
    organization_id: row.organization_id,
    brand_id: row.brand_id,
    shop: row.shop,
  };
}
