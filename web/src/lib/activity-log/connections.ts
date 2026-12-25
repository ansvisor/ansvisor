import { supabaseAdmin } from '@/lib/supabase/admin';
import { knownAppName } from '@/lib/mcp-oauth/known-apps';
import { detailText, recordActivity } from './record';

/**
 * API keys, apps connected through MCP and webhooks in the workspace's
 * activity log (#3891). Server only. A key is named by its own label, an app
 * by its name, a webhook by its host: never a key, a token, a secret or a
 * full address. Like recordActivity, none of these throws.
 */

/** A person's API key created or revoked. */
export async function logApiKey(
  change: 'created' | 'revoked',
  key: { id: string; name: string | null; userId: string },
): Promise<void> {
  try {
    const { data, error } = await supabaseAdmin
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
    const { data, error } = await supabaseAdmin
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
    const { data, error } = await supabaseAdmin
      .from('brands')
      .select('organization_id')
      .eq('id', webhook.brandId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data?.organization_id) return;
    await recordActivity({
      organizationId: data.organization_id,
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
