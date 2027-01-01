import { recordActivity } from '@/lib/activity-log/record';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { matchingRange } from './cidr';

/**
 * Whether a signed-in request may reach a workspace from where it comes
 * (the IP allowlist, 00684, #3491). The web proxy (pages, server actions,
 * the app's own /api routes) and the Public API / MCP auth (lib/mcp-auth.ts)
 * ask here.
 *
 * A workspace's list is in force while organizations.ip_allowlist_enabled is
 * on, whatever its plan: the plan decides who may turn it on, and turning it
 * off stays open on every plan, so a workspace that leaves Enterprise isn't
 * left with a rule it can't change, nor silently opened up.
 *
 * Each server instance keeps a workspace's list, and a person's workspace,
 * for CACHE_MS, so a request doesn't wait on the database each time; a change
 * reaches every instance within that time (the instance that saved it at
 * once). A read that fails keeps the last list known; with none known, the
 * request goes through and the failure is logged: a database hiccup must not
 * sign every workspace out, and the read fails for the page's own data too.
 */

export const CACHE_MS = 30_000;

/** A workspace's list in force, or null when it has none on. */
export type ActiveIpAllowlist = readonly string[] | null;

const lists = new Map<string, { at: number; value: ActiveIpAllowlist }>();
const workspaces = new Map<string, { at: number; value: string | null }>();
/** When a refusal was last written to the activity log, by workspace, person and way in. */
const loggedRefusals = new Map<string, number>();

/** A refusal is written to the activity log at most this often per workspace, person and way in. */
export const REFUSAL_LOG_EVERY_MS = 60 * 60_000;

/** Forgets what this instance holds for a workspace: after its list changed. */
export function forgetIpAllowlist(organizationId: string): void {
  lists.delete(organizationId);
}

/** For tests: forget everything. */
export function resetIpAllowlistCache(): void {
  lists.clear();
  workspaces.clear();
  loggedRefusals.clear();
}

/** The ranges in force for a workspace, or null when its list is off. */
export async function activeIpAllowlist(organizationId: string): Promise<ActiveIpAllowlist> {
  const held = lists.get(organizationId);
  if (held && Date.now() - held.at < CACHE_MS) return held.value;
  try {
    const { data, error } = await supabaseAdmin
      .from('organizations')
      .select(
        'ip_allowlist_enabled, organization_ip_rules!organization_ip_rules_organization_id_fkey(cidr)',
      )
      .eq('id', organizationId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const row = data as {
      ip_allowlist_enabled: boolean | null;
      organization_ip_rules: { cidr: string }[] | null;
    } | null;
    const value: ActiveIpAllowlist = row?.ip_allowlist_enabled
      ? (row.organization_ip_rules ?? []).map((r) => r.cidr)
      : null;
    lists.set(organizationId, { at: Date.now(), value });
    return value;
  } catch (err) {
    console.error('IP allowlist: could not read the list of', organizationId, err);
    return held?.value ?? null;
  }
}

/** The workspace a person belongs to, or null. */
async function workspaceOf(userId: string): Promise<string | null> {
  const held = workspaces.get(userId);
  if (held && Date.now() - held.at < CACHE_MS) return held.value;
  try {
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .select('organization_id')
      .eq('id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const value = (data as { organization_id: string | null } | null)?.organization_id ?? null;
    workspaces.set(userId, { at: Date.now(), value });
    return value;
  } catch (err) {
    console.error('IP allowlist: could not read the workspace of', userId, err);
    return held?.value ?? null;
  }
}

export type IpAccess =
  | { allowed: true }
  /** Refused: the workspace's list doesn't hold the address (null when it couldn't be read). */
  | { allowed: false; organizationId: string; ip: string | null };

/** Whether a request from `ip` may reach the workspace. */
export async function ipAccessForOrganization(
  organizationId: string | null,
  ip: string | null,
): Promise<IpAccess> {
  if (!organizationId) return { allowed: true };
  const ranges = await activeIpAllowlist(organizationId);
  if (!ranges) return { allowed: true };
  // An unknown address is refused, never guessed (client-ip.ts).
  if (ip && matchingRange(ip, ranges)) return { allowed: true };
  return { allowed: false, organizationId, ip };
}

/** Whether a request from `ip` by this person may reach their workspace. */
export async function ipAccessForUser(userId: string, ip: string | null): Promise<IpAccess> {
  return ipAccessForOrganization(await workspaceOf(userId), ip);
}

/**
 * Writes a refused request to the workspace's activity log, at most once an
 * hour per person and way in (dashboard, API, MCP), so a page that keeps
 * retrying doesn't fill the log. The address goes in the row's own column for
 * the dashboard, where it is the person's; an API call's or an AI app's may
 * be a server's, so it is left out. Never throws.
 */
export async function logIpRefusal(
  refusal: Extract<IpAccess, { allowed: false }>,
  entry: { userId: string | null; via: 'dashboard' | 'api' | 'mcp' },
): Promise<void> {
  const key = `${refusal.organizationId}:${entry.userId ?? '-'}:${entry.via}`;
  const last = loggedRefusals.get(key);
  if (last !== undefined && Date.now() - last < REFUSAL_LOG_EVERY_MS) return;
  loggedRefusals.set(key, Date.now());
  await recordActivity({
    organizationId: refusal.organizationId,
    actorId: entry.userId,
    action: 'security.ip_refused',
    details: { via: entry.via },
    address: entry.via === 'dashboard' ? refusal.ip : null,
  });
}
