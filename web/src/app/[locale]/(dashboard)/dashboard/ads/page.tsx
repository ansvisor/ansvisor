import { notFound } from 'next/navigation';
import { EarlyAccess } from '@/components/early-access/early-access';
import { ExampleWords } from '@/components/early-access/example-words';
import { isCloud } from '@/config/plans';
import { askedForAccess } from '@/lib/access-requests';
import { adsEnabled } from '@/lib/ads/flag';
import { AdsView } from './_ads-view';

// ADS_ENABLED is read for each request, never kept from the build.
export const dynamic = 'force-dynamic';

/**
 * Ads (ADS-01): the area's page with its tabs, with ADS_ENABLED on
 * (lib/ads/flag.ts). Off, the cloud shows the same tabs in early access (owner,
 * 2027-01-02): filled with an example, every button asking for access;
 * self-hosted the page isn't there, for anyone, whatever their plan or role.
 */
export default async function AdsPage() {
  if (adsEnabled()) return <AdsView />;
  if (isCloud()) {
    return (
      <EarlyAccess area="ads_access" asked={await askedForAccess('ads_access')}>
        <ExampleWords area="ads">
          <AdsView />
        </ExampleWords>
      </EarlyAccess>
    );
  }
  notFound();
}
