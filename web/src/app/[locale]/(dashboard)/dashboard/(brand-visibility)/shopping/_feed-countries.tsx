'use client';

import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { AlertTriangle, ChevronDown, HelpCircle, Info, X } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { CardImage } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { InfoTip } from '@/components/settings/info-tip';
import { CATALOG_SETTINGS_PATH } from '@/lib/content/feed-match';
import { numberFormat } from '@/lib/number-format';
import { regionLabel } from '@/lib/region';
import type { FeedCountries } from '@/lib/shopping/feed-countries';

/** Countries named in the card at most; the rest are counted. */
const COUNTRIES_SHOWN = 8;
/** Wrong codes named at most. */
const CODES_SHOWN = 5;

const FAIL = <X className="h-4 w-4 text-red-600 dark:text-red-400" aria-hidden />;
const WARN = <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden />;
const UNKNOWN = <HelpCircle className="h-4 w-4 text-muted-foreground" aria-hidden />;

/** A feed's own word: a field's name or a value, always written left to right. */
function Code({ children }: { children: ReactNode }) {
  return (
    <code
      dir="ltr"
      className="rounded bg-muted px-1 py-0.5 font-mono text-[0.92em] whitespace-nowrap text-foreground"
    >
      {children}
    </code>
  );
}

/** One problem: what it is, how to fix it, and a few of its products behind "Examples". */
function Problem({
  icon,
  title,
  fix,
  more,
  children,
}: {
  icon: ReactNode;
  title: string;
  fix: ReactNode;
  /** How many products aren't among the examples, in words. */
  more?: string;
  children: ReactNode;
}) {
  const t = useTranslations('shopping.feedCountries');
  return (
    <li className="px-6 py-3">
      <details open className="group/examples">
        <summary className="flex cursor-pointer list-none items-start gap-3 rounded-sm focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
          <span className="mt-0.5 shrink-0">{icon}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">{title}</span>
            <span className="block text-xs text-muted-foreground">{fix}</span>
          </span>
          <span
            data-card-image="skip"
            className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground"
          >
            {t('examples')}
            <ChevronDown
              className="h-3.5 w-3.5 transition-transform group-open/examples:rotate-180"
              aria-hidden
            />
          </span>
        </summary>
        <ul className="ms-7 mt-2 divide-y rounded-lg border px-3 py-1 text-xs">
          {children}
          {more && <li className="py-1.5 text-muted-foreground">{more}</li>}
        </ul>
      </details>
    </li>
  );
}

function Example({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-0.5 py-1.5">
      <Link
        href={`/dashboard/shopping/products/${id}`}
        title={title}
        className="max-w-full min-w-0 truncate font-medium underline-offset-4 hover:underline"
      >
        {title}
      </Link>
      <span className="text-muted-foreground">{children}</span>
    </li>
  );
}

function NotChecked({ title, detail, action }: { title: string; detail: string; action: string }) {
  return (
    <li className="flex items-start gap-3 px-6 py-3">
      <span className="mt-0.5 shrink-0">{UNKNOWN}</span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-muted-foreground">{detail}</p>
      </div>
      <Link
        href={CATALOG_SETTINGS_PATH}
        data-card-image="skip"
        className="inline-flex h-7 shrink-0 items-center rounded-md border px-3 text-xs font-medium hover:bg-muted"
      >
        {action}
      </Link>
    </li>
  );
}

/**
 * Readiness's card on the countries products are sold in (#3856): what the
 * brand's feed says in `target_countries`, which products name none, which
 * codes are wrong, and prices in a currency the country doesn't use. It has
 * no part in the readiness score, and never says a country the feed doesn't.
 */
export function FeedCountriesCard({ read, capped }: { read: FeedCountries; capped?: number }) {
  const t = useTranslations('shopping.feedCountries');
  const locale = useLocale();
  const f = numberFormat(locale);
  const name = (code: string) => regionLabel(code, locale);
  const { checked, ok, countries, missing, invalid, mismatched, unread, notGiven } = read;
  if (!checked && !unread && !notGiven) return null;

  const moreOf = (products: number, shown: number) =>
    products > shown ? t('more', { count: products - shown }) : undefined;
  const lead = !checked
    ? t('lead.none')
    : missing.products === checked
      ? t('lead.allMissing', { count: checked })
      : ok === checked
        ? t('lead.ok', { count: checked })
        : t('lead.some', { total: checked, ok: f.number(ok), left: f.number(checked - ok) });

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex flex-wrap items-center gap-2 text-base">
            {t('title')}
            <InfoTip label={t('aboutLabel')} text={t('about')} />
          </CardTitle>
          <CardImage card="product-countries" range="" />
        </div>
        <p className="text-sm text-muted-foreground">{lead}</p>
        {capped !== undefined && (
          <p className="text-xs text-muted-foreground">{t('capped', { count: capped })}</p>
        )}
      </CardHeader>
      <CardContent className="space-y-4 px-0">
        {countries.length > 0 && (
          <ul className="flex flex-wrap gap-1.5 px-4" aria-label={t('countriesLabel')}>
            {countries.slice(0, COUNTRIES_SHOWN).map(({ code, products }) => (
              <li
                key={code}
                className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs"
              >
                {name(code)}
                <span className="font-semibold tabular-nums">{f.number(products)}</span>
              </li>
            ))}
            {countries.length > COUNTRIES_SHOWN && (
              <li className="px-1 py-0.5 text-xs text-muted-foreground">
                {t('moreCountries', { count: countries.length - COUNTRIES_SHOWN })}
              </li>
            )}
          </ul>
        )}
        {checked > 0 && (
          <p className="mx-4 flex items-start gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            <Info className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
            {t('usOnly')}
          </p>
        )}
        <ul className="divide-y border-t empty:hidden">
          {missing.products > 0 && (
            <Problem
              icon={FAIL}
              title={t('missing.title', { count: missing.products })}
              fix={t.rich('missing.fix', {
                field: () => <Code>target_countries</Code>,
                example: () => <Code>{'["US"]'}</Code>,
              })}
              more={moreOf(missing.products, missing.examples.length)}
            >
              {missing.examples.map((product) => (
                <Example key={product.id} {...product}>
                  {t('missing.none')}
                </Example>
              ))}
            </Problem>
          )}
          {invalid.products > 0 && (
            <Problem
              icon={FAIL}
              title={t('invalid.title', { count: invalid.products })}
              fix={t('invalid.fix')}
              more={
                invalid.codes.length > CODES_SHOWN
                  ? t('invalid.more', { count: invalid.codes.length - CODES_SHOWN })
                  : undefined
              }
            >
              {invalid.codes.slice(0, CODES_SHOWN).map(({ code, meant, products, example }) => (
                <Example key={code} {...example}>
                  <Code>{code}</Code>
                  {meant ? (
                    <>
                      {' → '}
                      <Code>{meant}</Code>
                    </>
                  ) : (
                    ` ${t('invalid.unknown')}`
                  )}
                  {` · ${t('products', { count: products })}`}
                </Example>
              ))}
            </Problem>
          )}
          {mismatched.products > 0 && (
            <Problem
              icon={WARN}
              title={t('mismatched.title', { count: mismatched.products })}
              fix={t('mismatched.fix')}
              more={moreOf(mismatched.products, mismatched.examples.length)}
            >
              {mismatched.examples.map(({ countries: where, price, currency, ...product }) => (
                <Example key={product.id} {...product}>
                  {where.slice(0, 2).map(name).join(', ')}
                  {where.length > 2 && ` +${where.length - 2}`}
                  {' · '}
                  <bdi>{price === null ? currency : `${f.number(price, 2)} ${currency}`}</bdi>
                </Example>
              ))}
            </Problem>
          )}
          {unread > 0 && (
            <NotChecked
              title={t('unread.title', { count: unread })}
              detail={t('unread.detail')}
              action={t('update')}
            />
          )}
          {notGiven > 0 && (
            <NotChecked
              title={t('notGiven.title', { count: notGiven })}
              detail={t('notGiven.detail')}
              action={t('connect')}
            />
          )}
        </ul>
      </CardContent>
    </Card>
  );
}
