import { knownAppName } from '@/lib/mcp-oauth/known-apps';
import { admin, detailText, recordActivity } from './record';

/**
 * API keys, apps connected through MCP, webhooks, other integrations and
 * share links in the workspace's activity log (#3891). Server only. A key is
 * named by its own label, an app by its name, a webhook or a feed by its
 * host: never a key, a token, a secret or a full address, a share link's
 * included. Like recordActivity, none of these throws.
 */

/** A person's API key created or revoked. */
export async function logApiKey(
  change: 'created' | 'revoked',
  key: { id: string; name: string | null; userId: string },
): Promise<void> {
  try {
    const { data, error } = await (await admin())
      .from('profiles')
      .select('organization_id')
      .eq('id', key.userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    // Someone without a workspace has no log to write to.
    if (!data?.organization_id) return;
    await recordActivity({
      organizationId: data.organization_id,
      actorId: key.userId,
      action: `api_key.${change}`,
      target: { type: 'api_key', id: key.id },
      details: { name: detailText(key.name) },
    });
  } catch (err) {
    console.error(`Activity log: could not write api_key.${change}:`, err);
  }
}

/** Why a connection ended. `reuse`: a code or token used twice, which ends it for safety. */
export type McpEnd = 'person' | 'app' | 'member_left' | 'reuse';

/**
 * An app connected through MCP, or its connection ended, by the connection's
 * id (the server's own, from a code or token it checked).
 */
export async function logMcpConnection(
  grantId: string,
  change: { connected: true } | { connected: false; ended: McpEnd },
): Promise<void> {
  try {
    const { data, error } = await (await admin())
      .from('oauth_grants')
      .select('id, user_id, organization_id, client_name, redirect_host, scopes')
      .eq('id', grantId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return;
    const grant = data as {
      id: string;
      user_id: string;
      organization_id: string;
      client_name: string | null;
      redirect_host: string;
      scopes: string[] | null;
    };
    await recordActivity({
      organizationId: grant.organization_id,
      actorId: grant.user_id,
      action: change.connected ? 'connection.mcp_connected' : 'connection.mcp_disconnected',
      target: { type: 'mcp_connection', id: grant.id },
      details: {
        app: detailText(
          knownAppName(grant.redirect_host) ?? grant.client_name ?? grant.redirect_host,
        ),
        ...(change.connected
          ? { canChange: (grant.scopes ?? []).includes('mcp:write') }
          : { ended: change.ended }),
      },
    });
  } catch (err) {
    console.error('Activity log: could not write an MCP connection:', err);
  }
}

/** An address's host, the only part of it that is kept. */
function hostOf(url: string): string | undefined {
  try {
    return detailText(new URL(url).host);
  } catch {
    return undefined;
  }
}

/** The workspace a brand is in, or null for a brand that is gone. */
async function organizationOf(brandId: string): Promise<string | null> {
  const { data, error } = await (await admin())
    .from('brands')
    .select('organization_id')
    .eq('id', brandId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.organization_id ?? null;
}

/** A brand's webhook set up or changed, by the brand's own workspace. */
export async function logWebhookSaved(webhook: {
  id: string;
  brandId: string;
  actorId: string | null;
  url: string;
  events: string[];
  active: boolean;
  /** Whether the brand had none before. */
  added: boolean;
}): Promise<void> {
  try {
    const organizationId = await organizationOf(webhook.brandId);
    if (!organizationId) return;
    await recordActivity({
      organizationId,
      brandId: webhook.brandId,
      actorId: webhook.actorId,
      action: webhook.added ? 'connection.webhook_added' : 'connection.webhook_changed',
      target: { type: 'webhook', id: webhook.id },
      details: {
        host: hostOf(webhook.url),
        events: webhook.events.length,
        active: webhook.active,
      },
    });
  } catch (err) {
    console.error('Activity log: could not write a webhook change:', err);
  }
}

/** What a share link opens. */
export type SharedKind = 'report' | 'dashboard' | 'content';

/**
 * A public link to something of a brand's made or turned off: what it opens
 * and its title, never the link's address or token. The caller has read the
 * brand for the person and checked they may.
 */
export async function logShareLink(
  change: 'created' | 'revoked',
  link: {
    id: string;
    brandId: string;
    actorId: string | null;
    kind: SharedKind;
    title: string | null | undefined;
    /** How long a new link works. */
    days?: number;
    /** Whether a new link's viewers may download a CSV. */
    csv?: boolean;
  },
): Promise<void> {
  try {
    const organizationId = await organizationOf(link.brandId);
    if (!organizationId) return;
    await recordActivity({
      organizationId,
      brandId: link.brandId,
      actorId: link.actorId,
      action: `share.link_${change}`,
      target: { type: 'share_link', id: link.id },
      details: {
        kind: link.kind,
        title: detailText(link.title),
        days: link.days,
        csv: link.csv || undefined,
      },
    });
  } catch (err) {
    console.error(`Activity log: could not write share.link_${change}:`, err);
  }
}

/** A product feed added to a brand's catalog or removed from it, by its host. */
export async function logFeed(
  change: 'connected' | 'disconnected',
  feed: { brandId: string; actorId: string | null; url: string | null },
): Promise<void> {
  try {
    const organizationId = await organizationOf(feed.brandId);
    if (!organizationId) return;
    await recordActivity({
      organizationId,
      brandId: feed.brandId,
      actorId: feed.actorId,
      action: `integration.${change}`,
      target: { type: 'integration' },
      details: { provider: 'feed_url', name: feed.url ? hostOf(feed.url) : undefined },
    });
  } catch (err) {
    console.error(`Activity log: could not write a feed ${change}:`, err);
  }
}
