import supabaseAdmin from '../config/supabase.js';
import logger from './logger.js';
import { secretIn } from './ads/activity.js';
import { hasFeature } from '../config/plans.js';
import { clientAddressOf } from './client-address.js';
import { getOrgPlan } from './plan-guard.js';

/**
 * The workspace's activity log (00602): who changed what, and when. The web
 * app writes the team's, brands' and prompts' changes
 * (web/src/lib/activity-log/record.ts); the API server writes what runs
 * here: a brand deleted, a page sent or published to a CMS, a CMS,
 * another integration or a store connected or disconnected. Rows are only
 * ever inserted, by the service role.
 *
 * recordActivity never throws: a change that went through is not undone,
 * or answered as failed, because its log row wasn't written. details is
 * short and safe, as Ads' log is (secretIn): one with a secret, a person's
 * details or an e-mail address is left out, { redacted: true } in its
 * place, and the row still written.
 */

/** The changes the API server logs; the web app logs the rest (lib/activity-log/actions.ts). */
export const SERVER_ACTIVITY_ACTIONS = [
  'brand.deleted',
  'cms.draft_sent',
  'cms.connected',
  'cms.disconnected',
  // A dashboard request refused by the workspace's IP allowlist (00684).
  'security.ip_refused',
  // A webhook delivery sent again by a person (#3891).
  'connection.webhook_resent',
  // Any other integration, a store or a log source (#3891): connected, changed, disconnected.
  'integration.connected',
  'integration.changed',
  'integration.disconnected',
  // How the workspace is used (#3891, activity-usage.js), on the plans with the log.
  'content.written',
  'suggestion.accepted',
  'suggestion.dismissed',
  'site_audit.started',
  'export.sent',
  'import.added',
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DETAILS_MAX_BYTES = 2048;
const DETAIL_TEXT_MAX = 120;

/** A text kept short for details: on one line, at most 120 characters. */
export function detailText(value) {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  if (!text) return undefined;
  return text.length > DETAIL_TEXT_MAX ? `${text.slice(0, DETAIL_TEXT_MAX - 1)}…` : text;
}

/**
 * The row an entry is written as, or null when it can't be (an unknown
 * action, no workspace).
 * @param {{ orgId: string, brandId?: string | null, actorId?: string | null, action: string,
 *   target?: { type: string, id?: string | null }, details?: object }} entry
 */
export function activityRow(entry) {
  const uuid = (value) => (typeof value === 'string' && UUID.test(value) ? value : null);
  if (!uuid(entry?.orgId) || !SERVER_ACTIVITY_ACTIONS.includes(entry.action)) return null;
  let details = JSON.parse(JSON.stringify(entry.details ?? {}));
  const unsafe =
    secretIn(details) ||
    (Buffer.byteLength(JSON.stringify(details)) > DETAILS_MAX_BYTES ? 'size' : null);
  if (unsafe) details = { redacted: true };
  return {
    row: {
      organization_id: entry.orgId,
      brand_id: uuid(entry.brandId),
      actor_id: uuid(entry.actorId),
      action: entry.action,
      target_type: entry.target?.type ?? null,
      target_id: uuid(entry.target?.id),
      details,
    },
    redacted: unsafe,
  };
}

/**
 * Where the person was (00842): the address of the request being answered,
 * for a row with a person, on the plans with the log alone. Null when it
 * isn't known or the plan can't be read; the row is written without it.
 */
async function addressFor(row) {
  const address = clientAddressOf(row.actor_id);
  if (!address) return null;
  try {
    return hasFeature(await getOrgPlan(row.organization_id), 'audit_log') ? address : null;
  } catch {
    return null;
  }
}

/**
 * Logs one change. The caller passes the organization (and brand) it read
 * for the person making the change, never an id from a model's tool input.
 * @returns {Promise<boolean>} whether the row was written
 */
export async function recordActivity(entry) {
  try {
    const built = activityRow(entry);
    if (!built) {
      logger.error(
        { action: entry?.action },
        '[activity-log] not written: unknown action or workspace',
      );
      return false;
    }
    if (built.redacted) {
      logger.warn({ action: entry.action, at: built.redacted }, '[activity-log] details left out');
    }
    const address = await addressFor(built.row);
    const { error } = await supabaseAdmin
      .from('workspace_activity_log')
      .insert(address ? { ...built.row, ip_address: address } : built.row);
    if (error) {
      logger.error({ action: entry.action, err: error.message }, '[activity-log] write failed');
      return false;
    }
    return true;
  } catch (err) {
    logger.error({ action: entry?.action, err }, '[activity-log] write failed');
    return false;
  }
}

/**
 * Pages sent to a CMS (Send to CMS, mode 'draft') or put live there
 * (mode 'live'), as one row: the page's title for one, the count for more.
 * Only what went or is queued: a failed delivery is no change. `agentRunId`:
 * an agent's run sent them, acting as `actorId`.
 * @param {{ orgId: string, brandId: string, actorId: string | null, provider: string,
 *   mode: 'draft' | 'live', pages: { draftId: string, title?: string }[],
 *   deliveries: ({ draftId?: string, status?: string } | null)[], agentRunId?: string | null }} send
 */
export async function logCmsSend({
  orgId,
  brandId,
  actorId,
  provider,
  mode,
  pages,
  deliveries,
  agentRunId = null,
}) {
  const went = (deliveries ?? []).filter((d) => d && d.status !== 'failed');
  if (went.length === 0) return false;
  const one = went.length === 1 && pages.length === 1 ? pages[0] : null;
  return recordActivity({
    orgId,
    brandId,
    actorId,
    action: 'cms.draft_sent',
    target: { type: 'draft', id: one?.draftId ?? null },
    details: {
      provider,
      mode,
      ...(one ? { title: detailText(one.title) } : { count: went.length }),
      ...(agentRunId ? { agentRunId } : {}),
    },
  });
}

/**
 * A CMS connected to a brand, or disconnected from it: its provider and
 * site's name, never a key.
 * @param {{ orgId: string | null, brandId: string, actorId: string | null,
 *   provider: string, connected: boolean, site?: string | null }} change
 */
export async function logCmsConnection({ orgId, brandId, actorId, provider, connected, site }) {
  return recordActivity({
    orgId,
    brandId,
    actorId,
    action: connected ? 'cms.connected' : 'cms.disconnected',
    target: { type: 'cms', id: null },
    details: { provider, ...(site ? { site: detailText(site) } : {}) },
  });
}

/**
 * An integration that isn't a CMS connected, changed or disconnected: a
 * Google product, Slack, a store, a log source. Its provider's key and what
 * names it (a store, a Slack channel), never a key or an address.
 * @param {{ orgId: string | null | undefined, brandId?: string | null, actorId: string | null,
 *   provider: string, change: 'connected' | 'changed' | 'disconnected', name?: string | null }} entry
 */
export async function logIntegration({ orgId, brandId = null, actorId, provider, change, name }) {
  return recordActivity({
    orgId,
    brandId,
    actorId,
    action: `integration.${change}`,
    target: { type: 'integration', id: null },
    details: { provider, name: detailText(name) },
  });
}

/**
 * A brand's store (or its account on a platform) connected, its sign-in
 * replaced, or removed: by the store's name.
 * @param {{ brand_id: string, kind: string, label?: string | null, account?: string | null }} source
 * @param {{ orgId: string, actorId: string, change: 'connected' | 'changed' | 'disconnected' }} by
 */
export async function logStore(source, { orgId, actorId, change }) {
  return logIntegration({
    orgId,
    brandId: source.brand_id,
    actorId,
    provider: source.kind,
    change,
    name: source.label ?? source.account,
  });
}

/**
 * The retention purge (00602): rows older than 18 months, oldest first, a
 * batch at a time, for the daily run. Answers how many went.
 * @param {{ now?: Date, batch?: number, maxBatches?: number }} [options]
 */
export async function pruneWorkspaceActivity({
  now = new Date(),
  batch = 5000,
  maxBatches = 20,
} = {}) {
  const before = new Date(now);
  before.setUTCMonth(before.getUTCMonth() - 18);
  // A day past 18 months, so the database's own check (18 months to the
  // second, its clock) never refuses the cut-off.
  before.setUTCDate(before.getUTCDate() - 1);
  let deleted = 0;
  for (let i = 0; i < maxBatches; i++) {
    const { data, error } = await supabaseAdmin.rpc('purge_workspace_activity_log', {
      p_before: before.toISOString(),
      p_limit: batch,
    });
    if (error) throw new Error(`workspace activity purge failed: ${error.message}`);
    const count = Number(data) || 0;
    deleted += count;
    if (count < batch) break;
  }
  return deleted;
}

/**
 * Empties the log's IP addresses older than 90 days (00842), a batch at a
 * time, for the daily run; the rows stay. Answers how many went.
 * @param {{ now?: Date, batch?: number, maxBatches?: number }} [options]
 */
export async function clearOldActivityAddresses({
  now = new Date(),
  batch = 5000,
  maxBatches = 20,
} = {}) {
  // A minute past 90 days, so the database's own clock never refuses the cut-off.
  const before = new Date(now.getTime() - 90 * 24 * 60 * 60_000 - 60_000);
  let cleared = 0;
  for (let i = 0; i < maxBatches; i++) {
    const { data, error } = await supabaseAdmin.rpc('clear_workspace_activity_ips', {
      p_before: before.toISOString(),
      p_limit: batch,
    });
    if (error) throw new Error(`workspace activity address clearing failed: ${error.message}`);
    const count = Number(data) || 0;
    cleared += count;
    if (count < batch) break;
  }
  return cleared;
}
