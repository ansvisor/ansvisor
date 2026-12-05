'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button-variants';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Link } from '@/i18n/navigation';
import {
  readAdsAccounts,
  readAdsAnalytics,
  type AdsAccount,
  type AdsAnalytics,
  type AdsLaterPlatform,
} from '@/lib/ads/api';
import { GOOGLE_ADS_LIVE } from '@/lib/ads/channels';
import { useBrandStore } from '@/stores/use-brand-store';
import { ChatGptAdsAccounts } from './_chatgpt-ads';
import { GoogleAdsAccounts } from './_google-ads';

/** Where Google Analytics is connected and managed, as Chat's Connections opens it. */
const INTEGRATIONS_GA = '/dashboard/settings/integrations#google-analytics';
// Microsoft waits for its API access (owner, 2026-11-21), so it comes later too,
// and Google Ads while it isn't live (lib/ads/channels.ts: ChatGPT Ads only at launch).
const LATER: AdsLaterPlatform[] = ['microsoft', 'meta', 'linkedin'];
type PlatformId = 'chatgpt' | 'google' | AdsLaterPlatform | 'analytics';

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
  const [read, setRead] = useState<{ brandId: string; analytics: AdsAnalytics | null }>();
  useEffect(() => {
    let live = true;
    const done = (analytics: AdsAnalytics | null) => live && setRead({ brandId, analytics });
    readAdsAnalytics(brandId).then(done, () => done(null));
    return () => {
      live = false;
    };
  }, [brandId]);
  if (read?.brandId !== brandId) return <Skeleton className="h-7 w-full" />;
  const status = read.analytics?.status ?? 'unknown';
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
  const [read, setRead] = useState<{ brandId: string; accounts: AdsAccount[] | null }>();
  useEffect(() => {
    if (!brandId) return;
    let live = true;
    const done = (accounts: AdsAccount[] | null) => live && setRead({ brandId, accounts });
    readAdsAccounts(brandId).then(done, () => done(null));
    return () => {
      live = false;
    };
  }, [brandId]);
  const accounts = brandId && read?.brandId === brandId ? read.accounts : undefined;
  const change = (next: AdsAccount[]) => brandId && setRead({ brandId, accounts: next });
  return [accounts, change] as const;
}

/**
 * Ads' Connections (ADS-01 §3.5, mockup `#con`): ChatGPT Ads connects with
 * the customer's own Ads API key (Phase 1, C2); Google Ads through the
 * brand's Google Ads sign-in (G2) once it is live (lib/ads/channels.ts), and
 * until then "Coming later" with Microsoft Advertising, Meta and LinkedIn:
 * a badge only, nothing to ask for (owner, 2026-12-05). Google Analytics is
 * the app's own, connected anywhere means connected here. Each platform
 * keeps its own billing: said, never shown.
 */
export function AdsConnections() {
  const t = useTranslations('ads.connections');
  const brandId = useBrandStore((s) => s.activeBrandId);
  const [accounts, setAccounts] = useAdsAccounts(brandId);
  return (
    <div data-slot="ads-connections" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <Platform id="chatgpt">
        {brandId &&
          (accounts === undefined ? (
            <Skeleton className="h-7 w-full" />
          ) : (
            <ChatGptAdsAccounts brandId={brandId} accounts={accounts} onChange={setAccounts} />
          ))}
      </Platform>
      {GOOGLE_ADS_LIVE && (
        <Platform id="google">
          {brandId &&
            (accounts === undefined ? (
              <Skeleton className="h-7 w-full" />
            ) : (
              <GoogleAdsAccounts brandId={brandId} accounts={accounts} onChange={setAccounts} />
            ))}
        </Platform>
      )}
      {[...(GOOGLE_ADS_LIVE ? [] : (['google'] as const)), ...LATER].map((id) => (
        <Platform key={id} id={id}>
          <Badge variant="outline" data-slot="ads-later">
            {t('later')}
          </Badge>
        </Platform>
      ))}
      <Platform id="analytics">{brandId && <Analytics brandId={brandId} />}</Platform>
    </div>
  );
}
