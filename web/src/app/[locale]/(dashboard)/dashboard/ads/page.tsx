import { notFound } from 'next/navigation';
import { isCloud } from '@/config/plans';
import { adsEnabled } from '@/lib/ads/flag';
import { AdsEarlyAccess } from './_early-access';
import { AdsView } from './_ads-view';

// ADS_ENABLED is read for each request, never kept from the build.
export const dynamic = 'force-dynamic';

/**
 * Ads (ADS-01): the area's page with its tabs, with ADS_ENABLED on
 * (lib/ads/flag.ts). Off, the cloud shows its early access instead (owner,
 * 2026-12-05): what Ads brings, ChatGPT Ads first, and Contact us; self-hosted
 * the page isn't there, for anyone, whatever their plan or role.
 */
export default function AdsPage() {
  if (adsEnabled()) return <AdsView />;
  if (isCloud()) return <AdsEarlyAccess />;
  notFound();
}
