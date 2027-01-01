'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Search } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { DOT_CLASS } from '@/components/ui/dot-badge';
import { Input } from '@/components/ui/input';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Link, useRouter } from '@/i18n/navigation';
import { formatNumber } from '@/lib/format';
import type { AccountSummary, BrandState, PlanTab } from '@/lib/staff-accounts';
import { USAGE_DAYS } from '@/lib/staff-usage';
import { cn } from '@/lib/utils';
import { AccountStatusBadge, usePlanName } from './_account-status';
import { Count, EstCost } from './_usage';

/** The page's title with the Staff mark, on the list and an account's page. */
export function StaffTitle({ title, children }: { title: string; children?: React.ReactNode }) {
  const t = useTranslations('staffAccounts');
  return (
    <div>
      <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold">
        {title}
        <Badge variant="secondary" className="uppercase tracking-wide">
          {t('badge')}
        </Badge>
      </h1>
      {children}
    </div>
  );
}

/** The list's views, each a tab, and the address it opens. */
const VIEWS = [
  ['search', '/dashboard/admin/accounts'],
  ['handMade', '/dashboard/admin/accounts?view=hand-made'],
  ['starter', '/dashboard/admin/accounts?view=starter'],
  ['growth', '/dashboard/admin/accounts?view=growth'],
  ['trial', '/dashboard/admin/accounts?view=trial'],
] as const;

type View = (typeof VIEWS)[number][0];

const isPlanTab = (view: View): view is PlanTab =>
  view === 'starter' || view === 'growth' || view === 'trial';

/** A plan tab's page of accounts: which page, of how many accounts in all. */
export interface Paging {
  page: number;
  total: number;
  pageSize: number;
}

/** An account's brands by name, each with a dot: running, paused or stopped. */
function BrandNames({ brands }: { brands: BrandState[] }) {
  const t = useTranslations('staffAccounts.brands');
  if (brands.length === 0) return null;
  return (
    <ul className="mt-1 flex max-w-64 flex-wrap gap-x-2.5 gap-y-0.5" data-slot="staff-brand-names">
      {brands.map((brand) => {
        const state = brand.stoppedAt ? 'stopped' : brand.active ? 'running' : 'paused';
        return (
          <li
            key={brand.id}
            data-state={state}
            title={t(state)}
            className="inline-flex items-center gap-1 text-xs text-muted-foreground"
          >
            <span
              aria-hidden
              className={cn(
                'size-1.5 shrink-0 rounded-full',
                DOT_CLASS[state === 'stopped' ? 'red' : state === 'running' ? 'green' : 'muted'],
              )}
            />
            {brand.name}
            <span className="sr-only">: {t(state)}</span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The staff's account search (00618): the box, then at most `limit`
 * accounts, each opening its page. Before a search, a line on what it finds.
 * Or the Enterprise accounts set up by hand, the most costly first (00623).
 * Or every account on Starter, on Growth or in its free trial, the newest
 * first, a page at a time. Each row names the account's brands and says
 * what it used in the last USAGE_DAYS days and what that cost us.
 */
export function AccountsList({
  view,
  query,
  accounts,
  limit,
  hasRate,
  openRequests,
  paging,
}: {
  view: View;
  query: string;
  accounts: AccountSummary[] | null;
  limit: number;
  /** Whether the server has an answer rate, so each row has an estimate. */
  hasRate: boolean;
  /** Customers' requests to buy more still to be dealt with; null when they couldn't be counted. */
  openRequests?: number | null;
  /** A plan tab's page. */
  paging?: Paging;
}) {
  const t = useTranslations('staffAccounts');
  const planName = usePlanName();
  const router = useRouter();
  const [text, setText] = useState(query);

  const limitText = (n: number) => (n < 0 ? t('unlimited') : formatNumber(n));

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5 p-6">
      <StaffTitle title={t('title')}>
        <p className="mt-1 text-sm text-muted-foreground">
          {t('description')}{' '}
          <Link
            href="/dashboard/admin/sentiment"
            className="text-foreground underline-offset-4 hover:underline"
          >
            {t('sentimentLink')}
          </Link>
          {' · '}
          <Link
            href="/dashboard/admin/tracking-health"
            className="text-foreground underline-offset-4 hover:underline"
          >
            {t('trackingHealthLink')}
          </Link>
          {' · '}
          <Link
            href="/dashboard/admin/prompt-data-sets"
            className="text-foreground underline-offset-4 hover:underline"
          >
            {t('promptDataSetsLink')}
          </Link>
          {' · '}
          <Link
            href="/dashboard/admin/requests"
            className="text-foreground underline-offset-4 hover:underline"
          >
            {openRequests ? t('requestsOpen', { count: openRequests }) : t('requestsLink')}
          </Link>
        </p>
      </StaffTitle>

      <nav
        aria-label={t('views.label')}
        className="inline-flex w-fit gap-1 rounded-lg bg-transparent p-0.5 dark:bg-muted/40"
        data-slot="staff-account-views"
      >
        {VIEWS.map(([id, href]) => (
          <Link
            key={id}
            href={href}
            aria-current={view === id ? 'page' : undefined}
            className={cn(
              'rounded-md px-3 py-1 text-sm transition-colors',
              view === id ? SEGMENT_ON : SEGMENT_OFF,
            )}
          >
            {t(`views.${id}`)}
          </Link>
        ))}
      </nav>

      {view === 'handMade' ? (
        <p className="text-sm text-muted-foreground">{t('handMadeIntro', { days: USAGE_DAYS })}</p>
      ) : isPlanTab(view) ? (
        <p className="text-sm text-muted-foreground" data-slot="staff-plan-tab-intro">
          {t(`planTabs.intro.${view}`)}
          {paging && paging.total > 0 && <> {t('planTabs.total', { count: paging.total })}</>}
        </p>
      ) : (
        <form
          role="search"
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const q = text.trim();
            router.push(
              q
                ? `/dashboard/admin/accounts?q=${encodeURIComponent(q)}`
                : '/dashboard/admin/accounts',
            );
          }}
        >
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute start-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              name="q"
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder={t('searchPlaceholder')}
              aria-label={t('searchLabel')}
              className="ps-8"
            />
          </div>
          <Button type="submit" size="sm">
            {t('search')}
          </Button>
        </form>
      )}

      {accounts === null ? (
        <p className="text-sm text-muted-foreground">{t('searchFirst')}</p>
      ) : accounts.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {view === 'handMade'
            ? t('handMadeEmpty')
            : isPlanTab(view)
              ? t(`planTabs.empty.${view}`)
              : t('noResults', { query })}
        </p>
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('columns.account')}</TableHead>
                <TableHead>{t('columns.plan')}</TableHead>
                <TableHead>{t('columns.status')}</TableHead>
                <TableHead>{t('columns.brands')}</TableHead>
                <TableHead className="text-end">{t('columns.prompts')}</TableHead>
                <TableHead className="text-end">{t('columns.answers')}</TableHead>
                <TableHead className="text-end">{t('columns.aiUses')}</TableHead>
                <TableHead className="text-end">{t('columns.estCost')}</TableHead>
                <TableHead>{t('columns.stripeCustomer')}</TableHead>
                <TableHead>{t('columns.agencyPlans')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {accounts.map((account) => (
                <TableRow key={account.id} data-account-id={account.id}>
                  <TableCell>
                    <Link
                      href={`/dashboard/admin/accounts/${account.id}`}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {account.name}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {account.ownerEmail ?? t('none')}
                    </span>
                  </TableCell>
                  <TableCell>{planName(account.planId, account.contractPlan)}</TableCell>
                  <TableCell>
                    <span className="inline-flex flex-wrap items-center gap-1">
                      <AccountStatusBadge
                        status={account.status}
                        endsAt={account.subscriptionEndsAt}
                        stoppedAt={account.stoppedAt}
                      />
                      {account.noCardTrial && (
                        <Badge variant="outline" data-slot="staff-no-card">
                          {t('noCard')}
                        </Badge>
                      )}
                    </span>
                  </TableCell>
                  <TableCell>
                    <span className="tabular-nums">
                      {t('usedOfLimit', {
                        used: formatNumber(account.brandsUsed),
                        limit: limitText(account.brandLimit),
                      })}
                    </span>
                    <BrandNames brands={account.brandStates} />
                  </TableCell>
                  <TableCell
                    className="whitespace-nowrap text-end tabular-nums"
                    data-slot="staff-prompts"
                  >
                    {t('usedOfLimit', {
                      used: formatNumber(account.promptsUsed),
                      limit: limitText(account.promptLimit),
                    })}
                  </TableCell>
                  <TableCell className="text-end">
                    <Count value={account.usage.answers} />
                  </TableCell>
                  <TableCell className="text-end">
                    <Count value={account.usage.aiUses} />
                  </TableCell>
                  <TableCell className="text-end" data-slot="staff-est-cost">
                    <EstCost value={account.usage.estCostUsd} strong />
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {account.stripeCustomerId ?? (
                      <span className="text-muted-foreground">{t('none')}</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant={account.agencyPlans ? 'default' : 'outline'}>
                      {account.agencyPlans ? t('on') : t('off')}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="text-xs text-muted-foreground">
            {t('usage.note', { days: USAGE_DAYS })} {!hasRate && t('usage.noRate')}{' '}
            {!paging && t('limitNote', { count: limit })}
          </p>
        </>
      )}

      {paging && isPlanTab(view) && <PlanTabPages view={view} paging={paging} />}
    </div>
  );
}

/** A plan tab's pages: which accounts this one shows, of all, and the way to the others. */
function PlanTabPages({ view, paging }: { view: PlanTab; paging: Paging }) {
  const t = useTranslations('staffAccounts.planTabs');
  const { page, total, pageSize } = paging;
  if (total <= pageSize && page === 1) return null;
  const from = Math.min(total, (page - 1) * pageSize + 1);
  const to = Math.min(total, page * pageSize);
  const href = (n: number) => `/dashboard/admin/accounts?view=${view}&page=${n}`;
  return (
    <nav
      aria-label={t('pages')}
      className="flex items-center justify-between gap-3 text-sm"
      data-slot="staff-plan-tab-pages"
    >
      <span className="text-muted-foreground tabular-nums">
        {t('range', {
          from: formatNumber(from),
          to: formatNumber(to),
          total: formatNumber(total),
        })}
      </span>
      <span className="flex gap-2">
        {page > 1 && (
          <Link
            href={href(page - 1)}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
            data-action="staff-plan-tab.previous"
          >
            {t('previous')}
          </Link>
        )}
        {page * pageSize < total && (
          <Link
            href={href(page + 1)}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
            data-action="staff-plan-tab.next"
          >
            {t('next')}
          </Link>
        )}
      </span>
    </nav>
  );
}
