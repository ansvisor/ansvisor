'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Search } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
import type { AccountSummary } from '@/lib/staff-accounts';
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

/**
 * The staff's account search (00618): the box, then at most `limit`
 * accounts, each opening its page. Before a search, a line on what it finds.
 * Or the Enterprise accounts set up by hand, the most costly first (00623).
 * Each row says what the account used in the last USAGE_DAYS days and what
 * that cost us.
 */
export function AccountsList({
  view,
  query,
  accounts,
  limit,
  hasRate,
}: {
  view: 'search' | 'handMade';
  query: string;
  accounts: AccountSummary[] | null;
  limit: number;
  /** Whether the server has an answer rate, so each row has an estimate. */
  hasRate: boolean;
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
        </p>
      </StaffTitle>

      <nav
        aria-label={t('views.label')}
        className="inline-flex w-fit gap-1 rounded-lg bg-transparent p-0.5 dark:bg-muted/40"
        data-slot="staff-account-views"
      >
        {(
          [
            ['search', '/dashboard/admin/accounts'],
            ['handMade', '/dashboard/admin/accounts?view=hand-made'],
          ] as const
        ).map(([id, href]) => (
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
          {view === 'handMade' ? t('handMadeEmpty') : t('noResults', { query })}
        </p>
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('columns.account')}</TableHead>
                <TableHead>{t('columns.plan')}</TableHead>
                <TableHead>{t('columns.status')}</TableHead>
                <TableHead className="text-end">{t('columns.brands')}</TableHead>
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
                    <AccountStatusBadge
                      status={account.status}
                      endsAt={account.subscriptionEndsAt}
                      stoppedAt={account.stoppedAt}
                    />
                  </TableCell>
                  <TableCell className="text-end tabular-nums">
                    {t('usedOfLimit', {
                      used: formatNumber(account.brandsUsed),
                      limit: limitText(account.brandLimit),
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
            {t('limitNote', { count: limit })}
          </p>
        </>
      )}
    </div>
  );
}
