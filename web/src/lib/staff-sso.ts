import { getOrgPlan } from '@/lib/guards/plan-guard';
import { hasFeature } from '@/config/plans';
import { samlEndpoints, type SsoDefaultRole } from '@/lib/sso';
import { ssoManagementConfigured } from '@/lib/sso-management';
import { supabaseAdmin } from '@/lib/supabase/admin';

/**
 * A workspace's company sign-in (00639) as the staff account page shows it.
 * Read with the admin client, keyed by the page's account id; the page is
 * staff only.
 */
export interface SsoConnectionState {
  /** Whether the workspace's plan has SSO (sso_saml, Enterprise). */
  allowed: boolean;
  /** Whether this server can add company sign-ins (Management API settings). */
  configured: boolean;
  acsUrl: string;
  entityId: string;
  connection: {
    providerId: string;
    domains: string[];
    defaultRole: SsoDefaultRole;
    brandScope: 'all' | 'selected';
    brandIds: string[];
    enforce: boolean;
    createdAt: string;
  } | null;
}

export async function loadSsoConnection(organizationId: string): Promise<SsoConnectionState> {
  const plan = await getOrgPlan(organizationId, supabaseAdmin as never);
  const { acsUrl, entityId } = samlEndpoints(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '');
  const base = {
    allowed: hasFeature(plan, 'sso_saml'),
    configured: ssoManagementConfigured(),
    acsUrl,
    entityId,
  };

  const { data, error } = await supabaseAdmin
    .from('sso_connections')
    .select(
      'id, provider_id, default_role, brand_scope, brand_ids, enforce, created_at, sso_domains!sso_domains_connection_id_fkey(domain)',
    )
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return { ...base, connection: null };

  const row = data as {
    provider_id: string;
    default_role: SsoDefaultRole;
    brand_scope: 'all' | 'selected';
    brand_ids: string[] | null;
    enforce: boolean;
    created_at: string;
    sso_domains: { domain: string }[] | null;
  };

  return {
    ...base,
    connection: {
      providerId: row.provider_id,
      domains: (row.sso_domains ?? []).map((d) => d.domain).sort(),
      defaultRole: row.default_role,
      brandScope: row.brand_scope,
      brandIds: row.brand_ids ?? [],
      enforce: row.enforce,
      createdAt: row.created_at,
    },
  };
}
