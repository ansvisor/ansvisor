import { redirect } from 'next/navigation';
import { brandSettingsPath } from '@/lib/brand-path';

/**
 * A brand's settings moved into Settings › Brands (2026-12-01). Links to the
 * old route land there, on the tab they named (?tab=tracking, ?tab=facts).
 */
export default async function OldBrandSettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const [{ id }, { tab }] = await Promise.all([params, searchParams]);
  redirect(brandSettingsPath(id, typeof tab === 'string' ? tab : null));
}
