'use client';

import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Check, FilePlus, MessageCircleQuestionMark, RefreshCw } from 'lucide-react';
import { formatDate, formatPackPrice } from '@/components/settings/add-ons-card';
import { InfoTip } from '@/components/settings/info-tip';
import type { PlanAddOnsView } from '@/lib/actions/plan-add-ons';
import { packEstimate, packSize } from '@/lib/billing/content-estimate';
import { FAQ_PAGES_PER_CONTENT } from '@/lib/content-usage';
import { intlLocaleOf } from '@/lib/format';
import { cn } from '@/lib/utils';

/**
 * The AI usage top-ups (00546) as they are sold: a content pack in three
 * sizes (#3872), each with what it is roughly enough for. The same look in
 * Billing's add-ons, the Add pack window and the Get more window. Only the
 * presentation: the prices and grants are the catalog's.
 */

type TopUp = PlanAddOnsView['topUps'][number];

/** A pack's size in words ("Medium"), and its whole name ("Content pack · Medium"). */
export function usePackNames() {
  const t = useTranslations('contentPack');
  const size = (multiplier: number) => {
    const id = packSize(multiplier);
    return id ? t(`sizes.${id}`) : t('sizes.other', { multiplier });
  };
  return { size, full: (multiplier: number) => t('named', { size: size(multiplier) }) };
}

/** What a content pack is, over its sizes. `title` is the place's own heading element. */
export function ContentPackPromise({ title }: { title: ReactNode }) {
  const t = useTranslations('contentPack');
  return (
    <div className="min-w-0">
      {title}
      <p className="mt-1 text-lg font-semibold tracking-tight text-balance">{t('line')}</p>
      <p className="mt-0.5 text-sm text-muted-foreground">{t('source')}</p>
    </div>
  );
}

/** The sizes to pick from, side by side where there is room for three. */
export function ContentPackOptions({
  topUps,
  currency,
  picked,
  onPick,
  disabled,
  showUsage = false,
}: {
  topUps: TopUp[];
  currency: string;
  picked: number | null;
  onPick: (multiplier: number) => void;
  disabled: boolean;
  /** Also says the AI usage it adds, where that is what ran out (the Get more window). */
  showUsage?: boolean;
}) {
  const t = useTranslations('contentPack');
  const names = usePackNames();
  return (
    <div className="@container">
      <div role="radiogroup" aria-label={t('label')} className="grid gap-3 @lg:grid-cols-3">
        {topUps.map((o) => {
          const on = picked === o.multiplier;
          const enough = packEstimate(o);
          const lines = [
            { key: 'pages', count: enough.pages, Icon: FilePlus },
            { key: 'optimizations', count: enough.optimizations, Icon: RefreshCw },
            { key: 'faqPages', count: enough.faqPages, Icon: MessageCircleQuestionMark },
          ] as const;
          return (
            <button
              key={o.multiplier}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={disabled}
              onClick={() => onPick(o.multiplier)}
              className={cn(
                'flex min-w-0 flex-col rounded-xl border p-4 text-start text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60',
                on ? 'border-foreground bg-accent' : 'bg-card enabled:hover:bg-accent/50',
              )}
            >
              <span className="flex w-full items-start justify-between gap-2">
                <span className="font-semibold">{names.size(o.multiplier)}</span>
                <span
                  aria-hidden
                  className={cn(
                    'flex size-4.5 shrink-0 items-center justify-center rounded-full border',
                    on ? 'border-foreground bg-foreground text-background' : 'border-foreground/30',
                  )}
                >
                  {on && <Check className="size-3" />}
                </span>
              </span>
              <span className="mt-1 text-2xl font-bold tabular-nums">
                {formatPackPrice(o.priceCents, currency)}
              </span>
              <span className="mt-3 text-xs text-muted-foreground">{t('oneOf')}</span>
              <span className="mt-1.5 flex flex-col gap-1.5">
                {lines.map(({ key, count, Icon }) => (
                  <span key={key} className="flex items-start gap-2">
                    <Icon aria-hidden className="mt-0.75 size-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0">
                      {t.rich(key, {
                        count,
                        b: (chunks) => <b className="font-semibold tabular-nums">{chunks}</b>,
                      })}
                    </span>
                  </span>
                ))}
              </span>
              <span className="mt-auto w-full pt-3">
                <span className="block border-t pt-2.5 text-xs text-muted-foreground">
                  {t('also', { opportunities: o.opportunities, briefs: o.briefs })}
                  {showUsage && (
                    <span className="mt-1 block">{t('usage', { multiplier: o.multiplier })}</span>
                  )}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** "One payment · until Jan 14, 2027 · doesn't renew", and how far a pack goes on its (i). */
export function ContentPackTerms({ renewsOn }: { renewsOn: string | null }) {
  const t = useTranslations('contentPack');
  const locale = intlLocaleOf(useLocale());
  return (
    <p className="text-xs text-muted-foreground">
      {renewsOn ? t('terms', { date: formatDate(renewsOn, locale) }) : t('termsNoDate')}{' '}
      <InfoTip label={t('info')} text={t('infoText', { per: FAQ_PAGES_PER_CONTENT })} />
    </p>
  );
}
