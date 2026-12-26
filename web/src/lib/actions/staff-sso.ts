'use server';

import { revalidatePath } from 'next/cache';
import { hasFeature } from '@/config/plans';
import { isChatStaff } from '@/lib/chat/staff';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { isSsoDefaultRole, parseDomains, parseMetadata } from '@/lib/sso';
import {
  createSamlProvider,
  deleteSamlProvider,
  updateSamlProvider,
  type SamlProviderInput,
} from '@/lib/sso-management';
import { isUuid } from '@/lib/staff-accounts';
import { detailText, recordActivity } from '@/lib/activity-log/record';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * A workspace's company sign-in (SAML SSO, 00639), from Ansvisor staff's
 * page for its account. Saving adds the provider to Supabase Auth through
 * the Management API (lib/sso-management.ts) and ties it to the workspace;
 * saving again changes its domains, its metadata when new metadata is
 * pasted, and the role and brands new people get. Removing takes the
 * provider out of Supabase and the workspace; its people keep their
 * accounts and can sign in another way.
 *
 * Only for a plan with SSO (sso_saml, Enterprise). A domain belongs to one
 * workspace, and never a public mail domain. Each change is logged with the
 * workspace's other staff changes (staff_account_changes).
 *
 * Staff only (STAFF_EMAILS, lib/chat/staff.ts): anyone else is told nothing
 * is there. A refusal comes back as a reason the card words; an error from
 * the database is thrown.
 */

export interface SsoSaveInput {
  /** The identity provider's metadata: an https URL or the XML. Optional when changing. */
  metadata: string;
  /** E-mail domains, separated by commas, spaces or lines. */
  domains: string;
  defaultRole: string;
  brandScope: string;
  brandIds: string[];
}

export type SsoSaveResult =
  | { ok: true }
  | {
      ok: false;
      reason:
        | 'invalid'
        | 'not_found'
        | 'plan'
        | 'metadata'
        | 'domains_empty'
        | 'domains_invalid'
        | 'domains_too_many'
        | 'domains_public'
        | 'domain_taken'
        | 'brands'
        | 'not_configured'
        | 'rejected'
        | 'unreachable';
      domain?: string;
      message?: string;
    };

/** The staff member's e-mail; anyone else is told nothing is there. */
async function staffEmail(): Promise<string> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) throw new Error('Not found');
  return (user.email ?? '').trim().toLowerCase();
}

interface ConnectionRow {
  id: string;
  provider_id: string;
  default_role: string;
  brand_scope: string;
  brand_ids: string[] | null;
  sso_domains: { domain: string }[] | null;
}

async function connectionOf(organizationId: string): Promise<ConnectionRow | null> {
  const { data, error } = await supabaseAdmin
    .from('sso_connections')
    .select(
      'id, provider_id, default_role, brand_scope, brand_ids, sso_domains!sso_domains_connection_id_fkey(domain)',
    )
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as ConnectionRow | null) ?? null;
}

async function log(
  organizationId: string,
  email: string,
  action: 'sso_connected' | 'sso_changed' | 'sso_disconnected',
  before: Record<string, unknown>,
  after: Record<string, unknown>,
) {
  const { error } = await supabaseAdmin.from('staff_account_changes').insert({
    organization_id: organizationId,
    staff_email: email,
    action,
    details: { before, after },
  });
  // The change stays; a failed log line is said in the server's log.
  if (error)
    console.error('[staff-sso] Could not log the change for account', organizationId, error);
  // The workspace's own log says it too: that Ansvisor did it, not which person.
  const domains = (after.domains ?? before.domains) as string[] | undefined;
  await recordActivity({
    organizationId,
    actorId: null,
    action: `security.${action}`,
    target: { type: 'sso_connection' },
    details: { domains: detailText(domains?.join(', ')), byAnsvisor: true },
  });
}

/** Adds the workspace's company sign-in, or changes it. */
export async function saveSsoConnection(
  organizationId: string,
  input: SsoSaveInput,
): Promise<SsoSaveResult> {
  const email = await staffEmail();
  if (!isUuid(organizationId) || !input || typeof input !== 'object') {
    return { ok: false, reason: 'invalid' };
  }
  if (!isSsoDefaultRole(input.defaultRole)) return { ok: false, reason: 'invalid' };
  if (input.brandScope !== 'all' && input.brandScope !== 'selected') {
    return { ok: false, reason: 'invalid' };
  }
  const brandIds = Array.isArray(input.brandIds) ? input.brandIds.filter(isUuid) : [];

  const { data: org, error: orgError } = await supabaseAdmin
    .from('organizations')
    .select('id')
    .eq('id', organizationId)
    .maybeSingle();
  if (orgError) throw new Error(orgError.message);
  if (!org) return { ok: false, reason: 'not_found' };
  const plan = await getOrgPlan(organizationId, supabaseAdmin as never);
  if (!hasFeature(plan, 'sso_saml')) return { ok: false, reason: 'plan' };

  const parsed = parseDomains(String(input.domains ?? ''));
  if (!parsed.ok) {
    return { ok: false, reason: `domains_${parsed.reason}` as const, domain: parsed.domain };
  }
  const domains = parsed.domains;

  // The brands named must be this workspace's (never the demo brand).
  let brands: string[] = [];
  if (input.brandScope === 'selected') {
    if (brandIds.length === 0) return { ok: false, reason: 'brands' };
    const { data: own, error: brandError } = await supabaseAdmin
      .from('brands')
      .select('id')
      .eq('organization_id', organizationId)
      .eq('is_demo', false)
      .in('id', brandIds);
    if (brandError) throw new Error(brandError.message);
    brands = (own ?? []).map((b) => b.id as string);
    if (brands.length !== new Set(brandIds).size) return { ok: false, reason: 'brands' };
  }

  const existing = await connectionOf(organizationId);

  const { data: taken, error: takenError } = await supabaseAdmin
    .from('sso_domains')
    .select('domain, connection_id')
    .in('domain', domains);
  if (takenError) throw new Error(takenError.message);
  const elsewhere = (taken ?? []).find(
    (row) => (row.connection_id as string) !== (existing?.id ?? ''),
  );
  if (elsewhere) return { ok: false, reason: 'domain_taken', domain: elsewhere.domain as string };

  const metadataText = String(input.metadata ?? '').trim();
  const metadata = parseMetadata(metadataText);
  if (!existing && !metadata.ok) return { ok: false, reason: 'metadata' };
  if (existing && metadataText !== '' && !metadata.ok) return { ok: false, reason: 'metadata' };

  const provider: SamlProviderInput = {
    domains,
    ...(metadata.ok && 'metadataUrl' in metadata ? { metadataUrl: metadata.metadataUrl } : {}),
    ...(metadata.ok && 'metadataXml' in metadata ? { metadataXml: metadata.metadataXml } : {}),
  };
  const settings = {
    default_role: input.defaultRole,
    brand_scope: input.brandScope,
    brand_ids: input.brandScope === 'selected' ? brands : [],
  };

  if (!existing) {
    const created = await createSamlProvider(provider);
    if (!created.ok) return { ok: false, reason: created.reason, message: created.message };

    const { data: row, error: insertError } = await supabaseAdmin
      .from('sso_connections')
      .insert({
        organization_id: organizationId,
        provider_id: created.value.id,
        ...settings,
        created_by: email,
      })
      .select('id')
      .single();
    const domainError = insertError
      ? null
      : (
          await supabaseAdmin
            .from('sso_domains')
            .insert(domains.map((domain) => ({ domain, connection_id: row.id as string })))
        ).error;
    if (insertError || domainError) {
      // Leave nothing half made: the provider and the row go again.
      if (row)
        await supabaseAdmin
          .from('sso_connections')
          .delete()
          .eq('id', row.id as string);
      await deleteSamlProvider(created.value.id);
      throw new Error((insertError ?? domainError)!.message);
    }
    await log(organizationId, email, 'sso_connected', {}, { domains, ...settings });
  } else {
    const before = {
      domains: (existing.sso_domains ?? []).map((d) => d.domain).sort(),
      default_role: existing.default_role,
      brand_scope: existing.brand_scope,
      brand_ids: existing.brand_ids ?? [],
    };
    const domainsChanged = before.domains.join(',') !== [...domains].sort().join(',');
    if (domainsChanged || metadata.ok) {
      const updated = await updateSamlProvider(existing.provider_id, provider);
      if (!updated.ok) return { ok: false, reason: updated.reason, message: updated.message };
    }
    const { error: updateError } = await supabaseAdmin
      .from('sso_connections')
      .update({ ...settings, updated_at: new Date().toISOString() })
      .eq('id', existing.id);
    if (updateError) throw new Error(updateError.message);
    if (domainsChanged) {
      const { error: deleteError } = await supabaseAdmin
        .from('sso_domains')
        .delete()
        .eq('connection_id', existing.id);
      if (deleteError) throw new Error(deleteError.message);
      const { error: insertError } = await supabaseAdmin
        .from('sso_domains')
        .insert(domains.map((domain) => ({ domain, connection_id: existing.id })));
      if (insertError) throw new Error(insertError.message);
    }
    await log(organizationId, email, 'sso_changed', before, {
      domains,
      ...settings,
      metadata_changed: metadata.ok,
    });
  }

  revalidatePath(`/dashboard/admin/accounts/${organizationId}`);
  return { ok: true };
}

/** Removes the workspace's company sign-in; its people keep their accounts. */
export async function removeSsoConnection(organizationId: string): Promise<SsoSaveResult> {
  const email = await staffEmail();
  if (!isUuid(organizationId)) return { ok: false, reason: 'invalid' };
  const existing = await connectionOf(organizationId);
  if (!existing) return { ok: false, reason: 'not_found' };

  const removed = await deleteSamlProvider(existing.provider_id);
  if (!removed.ok) return { ok: false, reason: removed.reason, message: removed.message };

  const { error } = await supabaseAdmin.from('sso_connections').delete().eq('id', existing.id);
  if (error) throw new Error(error.message);
  await log(
    organizationId,
    email,
    'sso_disconnected',
    { domains: (existing.sso_domains ?? []).map((d) => d.domain).sort() },
    {},
  );

  revalidatePath(`/dashboard/admin/accounts/${organizationId}`);
  return { ok: true };
}
