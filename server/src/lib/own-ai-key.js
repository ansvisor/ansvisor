import { createDecipheriv } from 'node:crypto';
import { APICallError, RetryError } from 'ai';
import Anthropic from '@anthropic-ai/sdk';
import supabaseAdmin from '../config/supabase.js';
import { isCloud } from '../config/plans.js';
import { logger } from './logger.js';
import { notifyOwnKeyFailure } from './chat-notices/own-key.js';

/**
 * A workspace's own AI provider keys (organization_ai_keys, 00188), for the
 * server's calls. They are saved, tested and removed in the web app
 * (web/src/lib/agent/key-encryption.ts, /api/settings/ai-providers); here one is
 * only read, with the same master key (ANSVISOR_ENCRYPTION_KEY), and marked
 * when its provider turns it down. A key is never logged or sent anywhere but
 * to its provider.
 */

/** The master key; null when it isn't set, or isn't one. */
function masterKey(env = process.env) {
  const key = Buffer.from(env.ANSVISOR_ENCRYPTION_KEY ?? '', 'base64');
  return key.length === 32 ? key : null;
}

/** Whether this server can read own keys at all. */
export const canReadOwnKeys = (env = process.env) => masterKey(env) !== null;

/** A saved envelope's key; null when it can't be read. */
export function decryptApiKey(envelope, env = process.env) {
  const key = masterKey(env);
  if (!key || !envelope) return null;
  try {
    const { v, iv, tag, ct } = JSON.parse(envelope);
    if (v !== 1) return null;
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'), {
      authTagLength: 16,
    });
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(ct, 'base64')), decipher.final()]).toString(
      'utf8',
    );
  } catch {
    return null;
  }
}

/**
 * Own keys come with Enterprise (web lib/chat/key.ts ownKeyInPlan, held to it
 * by its test): an agency contract is an Enterprise row without them.
 */
export const ownKeyInPlan = (org) => isCloud() && org?.plan === 'enterprise' && !org.contract_plan;

/** The workspace's saved keys, without the keys themselves. */
export async function listOwnKeys(orgId, { db = supabaseAdmin } = {}) {
  const { data, error } = await db
    .from('organization_ai_keys')
    .select('provider, key_last4, settings, active, checked_at, failing_since, failure_class')
    .eq('organization_id', orgId);
  if (error) throw new Error(`own AI keys not read: ${error.message}`);
  return (data ?? []).map((row) => ({
    provider: row.provider,
    last4: row.key_last4,
    settings: row.settings ?? {},
    active: row.active === true,
    checkedAt: row.checked_at ?? null,
    failure: row.failing_since ? (row.failure_class ?? 'invalid') : null,
  }));
}

/** One provider's key, to call it with: null when none is saved; `apiKey` null when it can't be read. */
export async function readOwnKey(orgId, provider, { db = supabaseAdmin } = {}) {
  const { data, error } = await db
    .from('organization_ai_keys')
    .select('key_encrypted, settings')
    .eq('organization_id', orgId)
    .eq('provider', provider)
    .maybeSingle();
  if (error) throw new Error(`own AI key not read: ${error.message}`);
  if (!data?.key_encrypted) return null;
  return { apiKey: decryptApiKey(data.key_encrypted), settings: data.settings ?? {} };
}

const says = (words, ...needles) => needles.some((needle) => words.includes(needle));

/**
 * What a failed call says about the key (web lib/agent/key-errors.ts): its
 * class and the provider's status, or null when the failure isn't the key's.
 *
 * @returns {{ class: 'invalid' | 'no_credit' | 'model', status: number } | null}
 */
export function keyFailureOf(provider, error) {
  const cause = RetryError.isInstance(error) ? error.lastError : error;
  let status;
  let words;
  if (APICallError.isInstance(cause)) {
    status = cause.statusCode;
    words = `${cause.responseBody ?? JSON.stringify(cause.data ?? '')} ${cause.message}`;
  } else if (cause instanceof Anthropic.APIError) {
    status = cause.status;
    words = `${JSON.stringify(cause.error ?? '')} ${cause.message}`;
  }
  if (!status) return null;
  words = words.toLowerCase();
  if (status === 402) return { class: 'no_credit', status };
  // OpenRouter's 403 is its moderation of what was asked.
  if (status === 401 || (status === 403 && provider !== 'openrouter'))
    return { class: 'invalid', status };
  if (says(words, 'insufficient_quota', 'billing_error', 'credit balance is too low'))
    return { class: 'no_credit', status };
  if (status === 400 && says(words, 'api_key_invalid', 'api key not valid'))
    return { class: 'invalid', status };
  // A model that keeps requests for 30 days, on an account that lets none be kept.
  if (status === 400 && says(words, 'data retention')) return { class: 'model', status };
  if (status === 404 || says(words, 'deploymentnotfound', 'model_not_found'))
    return { class: 'model', status };
  return null;
}

/**
 * Marks a key its provider turned down (00440). Chat runs on the active one,
 * so its Admins are told as when Chat finds it; true when that notice covers
 * it. Never throws.
 */
export async function markOwnKeyFailing(
  orgId,
  provider,
  failure,
  { db = supabaseAdmin, notify = notifyOwnKeyFailure } = {},
) {
  const since = new Date().toISOString();
  try {
    const { data, error } = await db
      .from('organization_ai_keys')
      .update({
        failing_since: since,
        failure_class: failure.class,
        failure_status: failure.status ?? null,
      })
      .eq('organization_id', orgId)
      .eq('provider', provider)
      .is('failing_since', null)
      .select('active');
    if (error) throw new Error(error.message);
    if (!data?.[0]?.active) return false;
    await notify({ orgId, provider, since });
    return true;
  } catch (err) {
    logger.error({ err, orgId, provider }, 'own AI key not marked failing');
    return false;
  }
}
