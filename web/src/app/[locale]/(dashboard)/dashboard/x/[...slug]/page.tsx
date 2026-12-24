import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { isCloud, toPlanId } from '@/config/plans';
import type { TeamRole } from '@/components/providers/role-provider';
import { extensionsAvailable, resolveExtensionPage } from '@/lib/extensions/server';

// The flags are read for each request, never kept from the build.
export const dynamic = 'force-dynamic';

/**
 * The reserved route for extension pages (src/extensions):
 * /dashboard/x/<extension id>/<page path>/…. Not found unless that
 * extension is listed, on for the workspace (lib/extensions/flag.ts), and
 * has that page for the viewer's plan and role. With nothing listed, every
 * address here is not found, before anything is read.
 */
export default async function ExtensionPageRoute({
  params,
}: {
  params: Promise<{ slug: string[] }>;
}) {
  const { slug } = await params;
  // No listed extension is on anywhere: nothing to read.
  if (!extensionsAvailable()) notFound();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) notFound();
  const { data: profile } = await supabase
    .from('profiles')
    .select('organization_id, role')
    .eq('id', user.id)
    .single();
  const organizationId = (profile?.organization_id as string | null) ?? null;
  if (!organizationId) notFound();
  const { data: org } = await supabase
    .from('organizations')
    .select('plan')
    .eq('id', organizationId)
    .single();

  const found = resolveExtensionPage(slug ?? [], organizationId, {
    plan: isCloud() ? toPlanId(org?.plan as string | null | undefined) : 'self_hosted',
    role: ((profile?.role as string | null) ?? 'analyst') as TeamRole,
  });
  if (!found) notFound();
  const { page, rest } = found;
  const Page = page.component;
  return <Page rest={rest} />;
}
