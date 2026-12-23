import { NextResponse } from 'next/server';
import { hasFeature } from '@/config/plans';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { hitMcpRateLimit } from '@/lib/mcp/rate-limit';
import { subscriptionActiveFor } from '@/lib/mcp/subscription-gate';
import { scimError } from '@/lib/scim/http';
import { hashScimToken, SCIM_TOKEN_PREFIX } from '@/lib/scim/token';
import { supabaseAdmin } from '@/lib/supabase/admin';

/**
 * Who a SCIM request is for (#3483 part 6): the workspace whose token in use
 * (00674) it carries, looked up by the token's SHA-256. Nothing in the
 * request names the workspace.
 *
 * Every request also needs the workspace's company sign-in connected, as the
 * token did. A plan without company sign-in (a downgrade) or a read-only
 * workspace (its subscription ended) may still read and turn people off,
 * which only takes access away; adding or turning someone back on needs the
 * plan and an active subscription ('give').
 */
export type ScimAccess = 'read' | 'take' | 'give';

export interface ScimContext {
  organizationId: string;
  tokenId: string;
  /** The workspace's company sign-in domains: a SCIM User's e-mail is on one. */
  domains: string[];
}

/** How often the token's "last request" is written: once a minute is enough to show. */
const LAST_USED_EVERY_MS = 60_000;

export async function authenticateScim(
  req: Request,
  access: ScimAccess,
): Promise<ScimContext | NextResponse> {
  const header = req.headers.get('authorization') ?? '';
  const token = /^bearer /i.test(header) ? header.slice(7).trim() : '';
  if (!token.startsWith(SCIM_TOKEN_PREFIX) || token.length > 200) {
    return scimError(401, 'Send the workspace’s SCIM token as a Bearer token.', undefined, {
      'WWW-Authenticate': 'Bearer',
    });
  }

  const { data: row, error } = await supabaseAdmin
    .from('scim_tokens')
    .select('id, organization_id, last_used_at')
    .eq('token_hash', hashScimToken(token))
    .is('revoked_at', null)
    .maybeSingle();
  if (error) return scimError(500, 'The token could not be checked. Try again.');
  if (!row) {
    return scimError(401, 'This SCIM token is not in use. Create one in Ansvisor.', undefined, {
      'WWW-Authenticate': 'Bearer error="invalid_token"',
    });
  }
  const found = row as { id: string; organization_id: string; last_used_at: string | null };

  // The request limit, before any other read.
  const rate = await hitMcpRateLimit(`scim:${found.id}`);
  if (!rate.ok) {
    return scimError(429, 'Too many requests. Try again shortly.', undefined, {
      'Retry-After': String(rate.retryAfterSeconds),
    });
  }

  const { data: connection, error: connectionError } = await supabaseAdmin
    .from('sso_connections')
    .select('id, sso_domains!sso_domains_connection_id_fkey(domain)')
    .eq('organization_id', found.organization_id)
    .maybeSingle();
  if (connectionError) return scimError(500, 'The workspace could not be read. Try again.');
  if (!connection) {
    return scimError(403, 'Company sign-in is not connected for this workspace in Ansvisor.');
  }

  if (access === 'give' && !(await scimPlanGives(found.organization_id))) return planRefusal();

  if (
    !found.last_used_at ||
    Date.now() - new Date(found.last_used_at).getTime() > LAST_USED_EVERY_MS
  ) {
    await supabaseAdmin
      .from('scim_tokens')
      .update({ last_used_at: new Date().toISOString() })
      .eq('id', found.id)
      .eq('organization_id', found.organization_id);
  }

  const domains = (
    (connection as { sso_domains: { domain: string }[] | null }).sso_domains ?? []
  ).map((d) => d.domain);
  return { organizationId: found.organization_id, tokenId: found.id, domains };
}

/**
 * Whether SCIM may add people or turn them back on: a plan with company
 * sign-in, and a workspace that isn't read-only.
 */
export async function scimPlanGives(organizationId: string): Promise<boolean> {
  const plan = await getOrgPlan(organizationId, supabaseAdmin as never);
  return hasFeature(plan, 'sso_saml') && (await subscriptionActiveFor(organizationId));
}

export function planRefusal() {
  return scimError(
    403,
    'Adding people by SCIM needs the Enterprise plan, active. Turning people off still works.',
  );
}
