'use client';

import { useTranslations } from 'next-intl';
import { Check } from 'lucide-react';
import { AskAccess } from '@/components/early-access/ask-access';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

const GETS = ['split', 'drafts', 'cost'] as const;
/** A made-up store's prompts, each with what Ansvisor would say. */
const EXAMPLES = [
  ['tent', 'earn'],
  ['waterproof', 'pay'],
  ['sleepingBag', 'earn_pay'],
] as const;
const TONES = {
  earn: 'bg-green-100 text-green-900 dark:bg-green-950/60 dark:text-green-200',
  pay: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200',
  earn_pay: 'bg-indigo-100 text-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200',
};

/**
 * Ads' early access (owner, 2026-12-05, reopened 2027-01-02): on the cloud
 * while Ads is off (ADS_ENABLED), what Ads brings in ChatGPT, an example, and
 * a button to ask for it. Nothing of Ads runs or is read here, and no other ad
 * platform is named: none is being built.
 */
export function AdsEarlyAccess({ asked }: { asked: boolean }) {
  const tAds = useTranslations('ads');
  const t = useTranslations('ads.earlyAccess');
  const tExamples = useTranslations('earlyAccess.examples');
  const tNav = useTranslations('nav');

  return (
    <div className="space-y-6" data-slot="ads-early-access">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">{tAds('title')}</h1>
          <Badge variant="secondary">{tNav('adsEarlyAccess')}</Badge>
        </div>
        <p className="text-sm text-muted-foreground">{tAds('description')}</p>
      </div>

      <div className="@container">
        <Card>
          <CardContent className="grid gap-8 @3xl:grid-cols-[1.25fr_1fr]">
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
                    <span>
                      {t.rich(`gets.${id}`, { b: (chunks) => <strong>{chunks}</strong> })}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <AskAccess area="ads_access" asked={asked} />
                {!asked && <span className="text-[13px] text-muted-foreground">{t('few')}</span>}
              </div>
            </div>
            <div>
              <h3 className="text-sm font-medium">{t('example')}</h3>
              <ul className="mt-2 divide-y border-t text-sm">
                {EXAMPLES.map(([id, decision]) => (
                  <li key={id} className="flex items-center justify-between gap-3 py-3">
                    <span className="min-w-0 break-words">{tExamples(id)}</span>
                    <span
                      className={cn(
                        'shrink-0 rounded-full px-2.5 py-0.5 text-[13px] font-medium',
                        TONES[decision],
                      )}
                    >
                      {tAds(`opportunities.decisions.${decision}`)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
