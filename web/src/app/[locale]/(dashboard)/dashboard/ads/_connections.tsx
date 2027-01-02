'use client';

import { type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button-variants';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { PageLoading } from '@/components/ui/page-loading';
import { Link } from '@/i18n/navigation';
import type { AdsAccount } from '@/lib/ads/api';
import { useKeptRead } from '@/hooks/use-kept-read';
import { GOOGLE_ADS_LIVE } from '@/lib/ads/channels';
import { useAdsReads } from '@/lib/ads/use-ads-reads';
import { useBrandStore } from '@/stores/use-brand-store';
import { ChatGptAdsAccounts } from './_chatgpt-ads';
import { GoogleAdsAccounts } from './_google-ads';

/** Where Google Analytics is connected and managed, as Chat's Connections opens it. */
const INTEGRATIONS_GA = '/dashboard/settings/integrations#google-analytics';
type PlatformId = 'chatgpt' | 'google' | 'analytics';

function Platform({ id, children }: { id: PlatformId; children: ReactNode }) {
  const t = useTranslations('ads.connections.platforms');
  return (
    <Card size="sm" data-slot="ads-connection" data-platform={id}>
      <CardContent className="flex h-full flex-col gap-3">
        <div>
          <p className="font-medium">{t(`${id}.name`)}</p>
          <p className="text-xs text-muted-foreground">{t(`${id}.note`)}</p>
        </div>
        <div className="mt-auto flex items-center justify-between gap-2">{children}</div>
      </CardContent>
    </Card>
  );
}

/** Google Analytics' status from the one read of the brand's connections; Settings manages it. */
function Analytics({ brandId }: { brandId: string }) {
  const t = useTranslations('ads.connections');
  const { readAdsAnalytics } = useAdsReads();
  const { value, failed } = useKeptRead('ads-analytics', readAdsAnalytics, [brandId]);
  if (!value && !failed) return <PageLoading className="min-h-7" />;
  const status = value?.status ?? 'unknown';
  const connect = status === 'not_connected';
  return (
    <>
      <Badge variant={status === 'connected' ? 'secondary' : 'outline'}>
        {t(`status.${status}`)}
      </Badge>
      <Link
        href={INTEGRATIONS_GA}
        data-action={connect ? 'conn.connect' : 'conn.manage'}
        className={buttonVariants({ variant: connect ? 'default' : 'outline', size: 'sm' })}
      >
        {t(connect ? 'connect' : 'manage')}
      </Link>
    </>
  );
}

/**
 * The brand's ad accounts, read once for the platforms' cards: undefined
 * while it reads, null when it failed. A card's change is kept as given.
 */
function useAdsAccounts(brandId: string | null) {
  const { readAdsAccounts } = useAdsReads();
  const { value, failed, update } = useKeptRead(
    'ads-accounts',
    readAdsAccounts,
    brandId ? [brandId] : null,
  );
  const accounts = failed ? null : value;
  const change = (next: AdsAccount[]) => update(() => next);
  return [accounts, change] as const;
}

/**
 * Ads' Connections (ADS-01 §3.5, mockup `#con`): ChatGPT Ads connects with
 * the customer's own Ads API key (Phase 1, C2); Google Ads through the
 * brand's Google Ads sign-in (G2) once it is live (lib/ads/channels.ts). What
 * doesn't work yet isn't named (owner, 2027-01-02). Google Analytics is
 * the app's own, connected anywhere means connected here. Each platform
 * keeps its own billing: said, never shown.
 */
export function AdsConnections() {
  const brandId = useBrandStore((s) => s.activeBrandId);
  const [accounts, setAccounts] = useAdsAccounts(brandId);
  return (
    <div
      data-slot="ads-connections"
      className={cn('grid gap-3 sm:grid-cols-2', GOOGLE_ADS_LIVE && 'lg:grid-cols-3')}
    >
      <Platform id="chatgpt">
        {brandId &&
          (accounts === undefined ? (
            <PageLoading className="min-h-7" />
          ) : (
            <ChatGptAdsAccounts brandId={brandId} accounts={accounts} onChange={setAccounts} />
          ))}
      </Platform>
      {GOOGLE_ADS_LIVE && (
        <Platform id="google">
          {brandId &&
            (accounts === undefined ? (
              <PageLoading className="min-h-7" />
            ) : (
              <GoogleAdsAccounts brandId={brandId} accounts={accounts} onChange={setAccounts} />
            ))}
        </Platform>
      )}
      <Platform id="analytics">{brandId && <Analytics brandId={brandId} />}</Platform>
    </div>
  );
}
