'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check, Mail } from 'lucide-react';
import { toast } from 'sonner';
import { useUpgradeDialog } from '@/components/providers/upgrade-gate';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { AdsApiError, requestAdsEarlyAccess } from '@/lib/ads/api';
import { useBrandStore } from '@/stores/use-brand-store';

/** ChatGPT Ads comes first; the others are only named, nothing of theirs is offered. */
const LATER = ['google', 'microsoft', 'meta', 'linkedin'] as const;
const GETS = ['split', 'drafts', 'cost'] as const;

/**
 * Ads' early access (owner, 2026-12-05): on the cloud while Ads is off
 * (ADS_ENABLED), what Ads brings, ChatGPT Ads first and the other platforms
 * "Coming later", and Contact us. Nothing of Ads runs or is read here. The
 * request is logged once per person and e-mailed to the team; the demo brand
 * and a lapsed plan open the plan dialog, as Ads' other writes do.
 */
export function AdsEarlyAccess() {
  const tAds = useTranslations('ads');
  const t = useTranslations('ads.earlyAccess');
  const tPlatforms = useTranslations('ads.connections.platforms');
  const brandId = useBrandStore((s) => s.activeBrandId);
  const upgrade = useUpgradeDialog();
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');

  const ask = async () => {
    if (!brandId) return;
    setState('busy');
    try {
      await requestAdsEarlyAccess(brandId);
      setState('done');
    } catch (err) {
      setState('idle');
      const code = err instanceof AdsApiError ? err.code : null;
      if (code === 'demo_brand' || code === 'subscription_inactive') upgrade?.openUpgrade();
      else toast.error(t('failed'));
    }
  };

  return (
    <div className="space-y-6" data-slot="ads-early-access">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">{tAds('title')}</h1>
          <Badge variant="secondary">{t('badge')}</Badge>
        </div>
        <p className="text-sm text-muted-foreground">{tAds('description')}</p>
      </div>

      <Card>
        <CardContent className="grid gap-8 lg:grid-cols-[1.25fr_1fr]">
          <div>
            <h2 className="text-xl font-semibold">{t('title')}</h2>
            <p className="mt-2 text-sm text-muted-foreground">{t('lead')}</p>
            <ul className="mt-4 space-y-2.5" data-guide="ads-gets">
              {GETS.map((id) => (
                <li key={id} className="flex gap-2.5 text-sm">
                  <Check
                    aria-hidden
                    className="mt-0.5 size-4 shrink-0 text-green-600 dark:text-green-400"
                  />
                  <span>{t.rich(`gets.${id}`, { b: (chunks) => <strong>{chunks}</strong> })}</span>
                </li>
              ))}
            </ul>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              {state === 'done' ? (
                <span className="flex items-center gap-2 text-sm" data-slot="ads-early-access-done">
                  <Check aria-hidden className="size-4 text-green-600 dark:text-green-400" />
                  {t('done')}
                </span>
              ) : (
                <>
                  <Button
                    data-action="ads.earlyAccess.contact"
                    disabled={state === 'busy' || !brandId}
                    onClick={() => void ask()}
                  >
                    <Mail aria-hidden />
                    {t('contact')}
                  </Button>
                  <span className="text-xs text-muted-foreground">{t('few')}</span>
                </>
              )}
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
              {t('platforms')}
            </p>
            <div className="flex items-center justify-between gap-3 rounded-md border p-3">
              <div>
                <p className="text-sm font-medium">{tPlatforms('chatgpt.name')}</p>
                <p className="text-xs text-muted-foreground">{t('chatgptNote')}</p>
              </div>
              <Badge className="bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-300">
                {t('first')}
              </Badge>
            </div>
            {LATER.map((id) => (
              <div
                key={id}
                data-platform={id}
                className="flex items-center justify-between gap-3 rounded-md border p-3"
              >
                <p className="text-sm text-muted-foreground">{tPlatforms(`${id}.name`)}</p>
                <Badge variant="outline">{t('later')}</Badge>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
