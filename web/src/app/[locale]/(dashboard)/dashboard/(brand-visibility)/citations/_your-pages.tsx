'use client';

import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { useFormatter, useTranslations } from 'next-intl';
import { ChevronDown } from 'lucide-react';
import type { CitationsFilters } from '@/lib/actions/citations';
import {
  dependentPage,
  OWN_PAGES_MIN_ANSWERS,
  ownPageName,
  type OwnCitedPages,
  type OwnPagePair,
} from '@/lib/citations/own-pages';
import { getOwnCitedPages } from '@/lib/visibility-reads';
import { readKey } from '@/components/brand-visibility/read-cache';
import { ReadError } from '@/components/brand-visibility/read-error';
import { useBrandVisibilityShell } from '@/components/brand-visibility/shell-context';
import { CardImage } from '@/components/card-image';
import {
  buildCitationDetailHref,
  type CitationsUIFilters,
} from '@/components/citations/filter-bar';
import type { DialogPreset } from '@/components/content/new-content-dialog';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { InfoTip } from '@/components/settings/info-tip';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { GOLD_BUTTON } from '@/components/ui/selected';
import { Skeleton } from '@/components/ui/skeleton';
import { Link } from '@/i18n/navigation';
import { siteTypeOf } from '@/lib/content/page-types';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';
import { picked } from './_decay-tab';

const NewContentDialog = dynamic(
  () => import('@/components/content/new-content-dialog').then((m) => m.NewContentDialog),
  { ssr: false },
);

/** The pairs listed before "Show more". */
const FIRST_PAIRS = 5;

/**
 * Citations › Summary › Your pages (#4264, #4265): the brand's own pages in
 * the answers citing its site, a notice when much of them hangs on one page,
 * and the pages that take turns on the same prompts, grouped by the two
 * pages. Read when Summary is open, under the tab's range and filters; new
 * filters keep the last figures, dimmed, until theirs are read.
 */
export function YourPagesCard({
  brandId,
  filters,
  picks,
}: {
  brandId: string;
  /** The tab's filters, as its other reads get them. */
  filters: CitationsFilters;
  /** The same, as picked, for the links to a page's own view. */
  picks: CitationsUIFilters;
}) {
  const t = useTranslations('citations.yourPages');
  const { cache } = useBrandVisibilityShell();
  const key = readKey('ownCitedPages', brandId, picked(filters));
  const [read, setRead] = useState<{
    key: string;
    brandId: string;
    data: OwnCitedPages | null;
    failed: boolean;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getOwnCitedPages(brandId, filters)
      .then((data) => {
        if (data) cache.set(key, data);
        if (!cancelled) setRead({ key, brandId, data, failed: false });
      })
      .catch(() => {
        // Figures kept from before stay.
        const kept = cache.get<OwnCitedPages>(key) ?? null;
        if (!cancelled) setRead({ key, brandId, data: kept, failed: !kept });
      });
    return () => {
      cancelled = true;
    };
    // filters are read through key, which changes with them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandId, key, attempt, cache]);

  // Read before for these filters: shown at once, while they are read again.
  const kept = read?.key === key ? null : cache.get<OwnCitedPages>(key);
  const mine = kept ? { key, data: kept, failed: false } : read?.brandId === brandId ? read : null;
  const pending = mine !== null && mine.key !== key;
  // Read, and nothing came: a database before 00808.
  if (mine && !pending && !mine.failed && !mine.data) return null;
  const data = mine?.data ?? null;
  const failed = mine !== null && !pending && mine.failed;

  return (
    <Card data-slot="your-pages">
      <CardHeader>
        <div className="flex items-center gap-1.5">
          <CardTitle className="text-base">{t('title')}</CardTitle>
          <InfoTip label={t('title')} text={t('info')} />
          {data && data.answers >= OWN_PAGES_MIN_ANSWERS && (
            <CardImage card="your-pages" stale={pending} className="ms-auto" />
          )}
        </div>
      </CardHeader>
      <CardContent
        aria-busy={pending || undefined}
        className={cn('@container', pending && data && 'opacity-60')}
      >
        {failed ? (
          <ReadError
            compact
            className="border-0 shadow-none"
            onRetry={() => {
              setRead(null);
              setAttempt((n) => n + 1);
            }}
          />
        ) : !data ? (
          <div className="space-y-4" data-testid="your-pages-loading">
            <Skeleton className="h-5 w-2/3" />
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-6 w-full" />
            ))}
            <Skeleton className="h-24 w-full" />
          </div>
        ) : data.answers < OWN_PAGES_MIN_ANSWERS ? (
          <p
            className="py-5 text-center text-sm text-muted-foreground"
            data-testid="your-pages-few"
          >
            {t('tooFew', { count: data.answers, min: OWN_PAGES_MIN_ANSWERS })}
          </p>
        ) : (
          <Figures brandId={brandId} data={data} picks={picks} />
        )}
      </CardContent>
    </Card>
  );
}

function Figures({
  brandId,
  data,
  picks,
}: {
  brandId: string;
  data: OwnCitedPages;
  picks: CitationsUIFilters;
}) {
  const t = useTranslations('citations.yourPages');
  const tActions = useTranslations('readOnly.actions');
  const format = useFormatter();
  const { guard } = useUpgradeGate();
  const brand = useBrandStore((s) => s.brands?.find((b) => b.id === brandId) ?? null);
  const [allPairs, setAllPairs] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [improving, setImproving] = useState<DialogPreset | null>(null);

  const share = (part: number, whole: number, digits = 0) =>
    format.number(whole > 0 ? part / whole : 0, {
      style: 'percent',
      maximumFractionDigits: digits,
    });
  // Paths alone, unless the pages are on several of the brand's sites.
  const sites = useMemo(
    () =>
      new Set(
        [
          ...data.pages.map((p) => p.url),
          ...data.pairs.flatMap((p) => [p.main.url, p.other.url]),
        ].map((url) => ownPageName(url).site),
      ),
    [data],
  );
  const name = (url: string) => {
    const { site, path } = ownPageName(url);
    if (path === null) return t('home', { site });
    return sites.size > 1 ? `${site}${path}` : path;
  };

  const dependent = dependentPage(data);
  const pairs = allPairs ? data.pairs : data.pairs.slice(0, FIRST_PAIRS);

  return (
    <>
      {dependent && (
        <div
          data-slot="your-pages-dependent"
          className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
        >
          <p className="min-w-[min(14rem,100%)] flex-1">
            <span className="block font-medium">
              {t('dependentTitle', { pct: share(dependent.answers, data.answers) })}
            </span>
            {t('dependentBody')}
          </p>
          <Link
            href={buildCitationDetailHref(dependent.url, picks)}
            data-card-image="skip"
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            {t('seePrompts', { count: dependent.prompts })}
          </Link>
        </div>
      )}

      <h3 className="text-sm font-medium">{t('question', { count: data.answers })}</h3>
      <ul className="mt-2">
        {data.pages.map((page) => (
          <li
            key={page.url}
            data-own-page={page.url}
            className="grid items-center gap-x-4 gap-y-1.5 py-2 @xl:grid-cols-[minmax(0,2fr)_minmax(4rem,3fr)_9rem]"
          >
            <Link
              href={buildCitationDetailHref(page.url, picks)}
              title={page.url}
              className="truncate text-sm font-medium hover:underline"
            >
              {name(page.url)}
            </Link>
            <span aria-hidden className="h-2.5 overflow-hidden rounded-full bg-muted">
              <span
                className={cn(
                  'block h-full rounded-full',
                  page === dependent ? 'bg-amber-500' : 'bg-gold',
                )}
                style={{ width: `${(page.answers / data.answers) * 100}%` }}
              />
            </span>
            <span className="text-sm whitespace-nowrap tabular-nums @xl:text-end">
              <span className="font-semibold">{share(page.answers, data.answers, 1)}</span>{' '}
              <span className="text-xs text-muted-foreground">
                {t('prompts', { count: page.prompts })}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {/* With three pages or fewer, it would always be all of them. A read
          kept from before 00812 has none. */}
      {typeof data.topThree === 'number' && data.pageCount > 3 && (
        <p data-slot="your-pages-top-three" className="mt-1 text-sm text-muted-foreground">
          {t('topThree', { pct: share(data.topThree, data.answers) })}
        </p>
      )}

      <section data-slot="your-pages-pairs" className="mt-4 border-t pt-4">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="text-sm font-medium">{t('pairsTitle')}</h3>
          <InfoTip label={t('pairsTitle')} text={t('pairsInfo')} />
          {data.pairCount > 0 && (
            <span className="text-xs text-muted-foreground tabular-nums">
              {t('pairsCount', { pairs: data.pairCount })} ·{' '}
              {t('prompts', { count: data.promptCount })}
            </span>
          )}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          {data.pairCount > 0 ? t('pairsTip') : t('noPairs')}
        </p>
        <ul className="mt-2 divide-y">
          {pairs.map((pair) => {
            const id = `${pair.main.url}|${pair.other.url}`;
            return (
              <PairRow
                key={id}
                pair={pair}
                name={name}
                share={share}
                open={open === id}
                onOpen={() => setOpen(open === id ? null : id)}
                onImprove={guard(() => setImproving({ kind: 'page', url: pair.other.url }), {
                  action: tActions('optimizeContent'),
                })}
              />
            );
          })}
        </ul>
        {data.pairs.length > pairs.length && (
          <Button
            variant="outline"
            size="sm"
            className="mt-2"
            data-card-image="skip"
            onClick={() => setAllPairs(true)}
          >
            {t('morePairs', { count: data.pairs.length - pairs.length })}
          </Button>
        )}
      </section>

      {improving && (
        <NewContentDialog
          open
          onOpenChange={(isOpen) => !isOpen && setImproving(null)}
          brandId={brandId}
          siteType={siteTypeOf(brand ?? {})}
          preset={improving}
        />
      )}
    </>
  );
}

/** Two pages that take turns: their shares, how often they are cited together, and the prompts. */
function PairRow({
  pair,
  name,
  share,
  open,
  onOpen,
  onImprove,
}: {
  pair: OwnPagePair;
  name: (url: string) => string;
  share: (part: number, whole: number) => string;
  open: boolean;
  onOpen: () => void;
  onImprove: () => void;
}) {
  const t = useTranslations('citations.yourPages');
  const hidden = pair.promptCount - pair.prompts.length;
  return (
    <li data-own-pair="" className="py-3">
      <div className="flex flex-col gap-3 @2xl:flex-row @2xl:items-center">
        <div className="min-w-0 flex-1 space-y-1">
          {[pair.main, pair.other].map((page) => (
            <div
              key={page.url}
              className="grid grid-cols-[minmax(0,1fr)_2.75rem] items-center gap-x-2.5 gap-y-1 text-sm @md:grid-cols-[minmax(0,1fr)_minmax(2.5rem,5.5rem)_2.75rem]"
            >
              <span className="col-span-2 truncate @md:col-span-1" title={page.url}>
                {name(page.url)}
              </span>
              <span aria-hidden className="h-2.5 overflow-hidden rounded-full bg-muted">
                <span
                  className="block h-full rounded-full bg-gold"
                  style={{ width: `${(page.answers / pair.answers) * 100}%` }}
                />
              </span>
              <span className="text-end font-semibold tabular-nums">
                {share(page.answers, pair.answers)}
              </span>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="me-1 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
            {pair.together > 0
              ? t('together', { pct: share(pair.together, pair.answers) })
              : t('neverTogether')}
          </span>
          <Button
            variant="outline"
            size="sm"
            aria-expanded={open}
            data-card-image="skip"
            onClick={onOpen}
          >
            {t('prompts', { count: pair.promptCount })}
            <ChevronDown
              className={cn('h-3.5 w-3.5 transition-transform', open && 'rotate-180')}
              aria-hidden
            />
          </Button>
          <Button
            variant="outline"
            size="sm"
            className={GOLD_BUTTON}
            title={t('improvePage', { page: name(pair.other.url) })}
            data-card-image="skip"
            onClick={onImprove}
          >
            {t('improve')}
          </Button>
        </div>
      </div>
      {open && (
        <ul className="mt-3 divide-y rounded-lg border bg-muted/30 px-3 text-sm">
          {pair.prompts.map((prompt) => (
            <li
              key={prompt.id}
              className="flex flex-col gap-x-4 gap-y-0.5 py-2 @lg:flex-row @lg:items-baseline @lg:justify-between"
            >
              <Link href={`/dashboard/prompts/${prompt.id}`} className="min-w-0 hover:underline">
                {prompt.text}
              </Link>
              <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                {t('promptAnswers', { main: prompt.main, other: prompt.other })}
              </span>
            </li>
          ))}
          {hidden > 0 && (
            <li className="py-2 text-xs text-muted-foreground">
              {t('morePrompts', { count: hidden })}
            </li>
          )}
        </ul>
      )}
    </li>
  );
}
