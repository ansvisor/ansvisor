'use client';

import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  ChartLine,
  FilePlus,
  FileSearch,
  ListChecks,
  MessageCircleQuestionMark,
  Minus,
  Plus,
  Radar,
  RefreshCw,
} from 'lucide-react';
import { formatDate, formatPackPrice } from '@/components/settings/add-ons-card';
import { InfoTip } from '@/components/settings/info-tip';
import { Button } from '@/components/ui/button';
import type { PlanAddOnsView } from '@/lib/actions/plan-add-ons';
import {
  MAX_PACKS_PER_SIZE,
  packEstimate,
  packSize,
  type PackCounts,
} from '@/lib/billing/content-estimate';
import { FAQ_PAGES_PER_CONTENT } from '@/lib/content-usage';
import { intlLocaleOf } from '@/lib/format';
import { cn } from '@/lib/utils';

/**
 * The AI usage top-ups (00546) as they are sold: a content pack in three
 * sizes (#3872), each with what it is roughly enough for and how many to buy.
 * The same look in Billing's add-ons, the Add pack window and the Get more window. Only the
 * presentation: the prices and grants are the catalog's.
 */

type TopUp = PlanAddOnsView['topUps'][number];

/**
 * A pack's size in words ("Medium"), its whole name ("Content pack · Medium"),
 * and that name with how many of it when more than one ("… × 2").
 */
export function usePackNames() {
  const t = useTranslations('contentPack');
  const size = (multiplier: number) => {
    const id = packSize(multiplier);
    return id ? t(`sizes.${id}`) : t('sizes.other', { multiplier });
  };
  const full = (multiplier: number) => t('named', { size: size(multiplier) });
  const counted = (multiplier: number, count: number) =>
    count > 1 ? t('counted', { pack: full(multiplier), count }) : full(multiplier);
  return { size, full, counted };
}

/** How a page is made, from the data to its results: what a pack pays for beyond the data itself. */
const STEPS = [
  { key: 'signals', Icon: Radar },
  { key: 'brief', Icon: FileSearch },
  { key: 'rules', Icon: ListChecks },
  { key: 'results', Icon: ChartLine },
] as const;

/** What a content pack is, over its sizes. `title` is the place's own heading element. */
export function ContentPackPromise({ title }: { title: ReactNode }) {
  const t = useTranslations('contentPack');
  return (
    <div className="@container min-w-0">
      {title}
      <p className="mt-1 text-lg font-semibold tracking-tight text-balance">{t('line')}</p>
      <p className="mt-0.5 text-sm text-muted-foreground">
        {t('source')} <InfoTip label={t('steps.info')} text={t('steps.infoText')} />
      </p>
      <ol
        data-slot="content-pack-steps"
        className="mt-3 grid gap-2 @md:grid-cols-2 @3xl:grid-cols-4"
      >
        {STEPS.map(({ key, Icon }, i) => (
          <li
            key={key}
            className="min-w-0 rounded-lg bg-[color-mix(in_oklab,var(--gold)_14%,var(--card))] p-3 text-sm"
          >
            <span className="flex items-center gap-2 font-medium">
              <Icon aria-hidden className="size-4 shrink-0 text-gold-foreground" />
              {i + 1}. {t(`steps.${key}.title`)}
            </span>
            <span className="mt-1 block text-xs text-muted-foreground">
              {t(`steps.${key}.text`)}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The sizes, each with − and + for how many, side by side where there is room for three. */
export function ContentPackOptions({
  topUps,
  currency,
  counts,
  onCount,
  disabled,
  showUsage = false,
}: {
  topUps: TopUp[];
  currency: string;
  counts: PackCounts;
  onCount: (multiplier: number, count: number) => void;
  disabled: boolean;
  /** Also says the AI usage it adds, where that is what ran out (the Get more window). */
  showUsage?: boolean;
}) {
  const t = useTranslations('contentPack');
  const names = usePackNames();
  return (
    <div className="@container">
      <div role="group" aria-label={t('label')} className="grid gap-3 @lg:grid-cols-3">
        {topUps.map((o) => {
          const count = counts[o.multiplier] ?? 0;
          const name = names.size(o.multiplier);
          const enough = packEstimate(o);
          const lines = [
            { key: 'pages', count: enough.pages, Icon: FilePlus },
            { key: 'optimizations', count: enough.optimizations, Icon: RefreshCw },
            { key: 'faqPages', count: enough.faqPages, Icon: MessageCircleQuestionMark },
          ] as const;
          return (
            <div
              key={o.multiplier}
              role="group"
              aria-label={names.full(o.multiplier)}
              data-slot="content-pack-size"
              className={cn(
                'flex min-w-0 flex-col rounded-xl border p-4 text-start text-sm transition-colors',
                count > 0 ? 'border-foreground bg-accent' : 'bg-card',
                disabled && 'opacity-60',
              )}
            >
              <span className="font-semibold">{name}</span>
              <span className="mt-1 text-2xl font-bold tabular-nums">
                {formatPackPrice(o.priceCents, currency)}
              </span>
              <div className="mt-2 flex items-center justify-between rounded-lg border bg-card">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t('fewer', { pack: name })}
                  disabled={disabled || count <= 0}
                  onClick={() => onCount(o.multiplier, count - 1)}
                >
                  <Minus className="h-4 w-4" />
                </Button>
                <span aria-live="polite" className="font-medium tabular-nums">
                  {count}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t('more', { pack: name })}
                  disabled={disabled || count >= MAX_PACKS_PER_SIZE}
                  onClick={() => onCount(o.multiplier, count + 1)}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
              <span className="mt-3 text-xs text-muted-foreground">{t('oneOf')}</span>
              <span className="mt-1.5 flex flex-col gap-1.5">
                {lines.map(({ key, count: pages, Icon }) => (
                  <span key={key} className="flex items-start gap-2">
                    <Icon aria-hidden className="mt-0.75 size-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0">
                      {t.rich(key, {
                        count: pages,
                        b: (chunks) => <b className="font-semibold tabular-nums">{chunks}</b>,
                      })}
                    </span>
                  </span>
                ))}
              </span>
              <span className="mt-auto w-full pt-3">
                <span className="block border-t pt-2.5 text-xs text-muted-foreground">
                  {t('also', { opportunities: o.opportunities, briefs: o.briefs })}
                  {o.siteAudits > 0 && (
                    <span className="mt-1 block">{t('audits', { count: o.siteAudits })}</span>
                  )}
                  {showUsage && (
                    <span className="mt-1 block">{t('usage', { multiplier: o.multiplier })}</span>
                  )}
                </span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** "One payment · until Jan 14, 2027 · doesn't renew", and how far a pack goes on its (i). */
export function ContentPackTerms({ until }: { until: string | null }) {
  const t = useTranslations('contentPack');
  const locale = intlLocaleOf(useLocale());
  return (
    <p className="text-xs text-muted-foreground">
      {until ? t('terms', { date: formatDate(until, locale) }) : t('termsNoDate')}{' '}
      <InfoTip label={t('info')} text={t('infoText', { per: FAQ_PAGES_PER_CONTENT })} />
    </p>
  );
}
