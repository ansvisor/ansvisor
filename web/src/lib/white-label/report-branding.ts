import type { SupabaseClient } from '@supabase/supabase-js';
import { hasFeature } from '@/config/plans';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import {
  WHITE_LABEL_BUCKET,
  kitInUse,
  logoTypeOf,
  type ReportBranding,
} from '@/lib/white-label/kit';

/**
 * A report's white label, read on the server: the workspace's kit and the
 * brand's client logo, as data URLs the page and the PDF draw without
 * another request. Null while the plan has no white label or the kit isn't
 * in use (kitInUse), and the report then looks like Ansvisor's own.
 *
 * Settings › White label's getReportBranding reads it for a member, with
 * their session; a shared report's page (share/report/[token]) reads it with
 * the service role, for the workspace the shared report belongs to. Logos
 * always come from storage with the service role (`storage`), which the
 * caller hands in.
 */

type Db = SupabaseClient;

/** A logo in white-label storage as a data URL; null for none. */
export async function logoDataUrl(storage: Db, path: string | null): Promise<string | null> {
  if (!path) return null;
  const type = logoTypeOf(path);
  const { data, error } = await storage.storage.from(WHITE_LABEL_BUCKET).download(path);
  if (error || !data || !type) throw new Error(`Could not read a logo: ${error?.message ?? path}`);
  return `data:${type};base64,${Buffer.from(await data.arrayBuffer()).toString('base64')}`;
}

export async function readReportBranding(
  db: Db,
  storage: Db,
  organizationId: string,
  brandId: string,
): Promise<ReportBranding | null> {
  const plan = await getOrgPlan(organizationId, db as Parameters<typeof getOrgPlan>[1]);
  if (!hasFeature(plan, 'white_label')) return null;
  const [read, brand] = await Promise.all([
    db
      .from('white_label_kits')
      .select('company_name, accent_color, footer_text, logo_path')
      .eq('organization_id', organizationId)
      .maybeSingle(),
    db
      .from('brands')
      .select('client_logo_path')
      .eq('id', brandId)
      .eq('organization_id', organizationId)
      .maybeSingle(),
  ]);
  if (read.error) throw new Error(`Could not read the kit: ${read.error.message}`);
  if (brand.error) throw new Error(`Could not read the brand: ${brand.error.message}`);
  const kit = read.data;
  if (!kit || !kitInUse({ companyName: kit.company_name, logoPath: kit.logo_path }, true)) {
    return null;
  }
  const [logo, clientLogo] = await Promise.all([
    logoDataUrl(storage, kit.logo_path),
    logoDataUrl(storage, (brand.data?.client_logo_path as string | null | undefined) ?? null),
  ]);
  return {
    companyName: kit.company_name,
    accentColor: kit.accent_color,
    footerText: kit.footer_text,
    logo,
    clientLogo,
  };
}
