'use client';

import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { Link } from '@/i18n/navigation';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';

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

/** The accounts' views and the customers' requests, each a tab, and the address it opens. */
const VIEWS = [
  ['search', '/dashboard/admin/accounts'],
  ['requests', '/dashboard/admin/requests'],
  ['handMade', '/dashboard/admin/accounts?view=hand-made'],
  ['starter', '/dashboard/admin/accounts?view=starter'],
  ['growth', '/dashboard/admin/accounts?view=growth'],
  ['trial', '/dashboard/admin/accounts?view=trial'],
] as const;

export type StaffView = (typeof VIEWS)[number][0];

const LINKS = [
  ['sentimentLink', '/dashboard/admin/sentiment'],
  ['trackingHealthLink', '/dashboard/admin/tracking-health'],
  ['promptDataSetsLink', '/dashboard/admin/prompt-data-sets'],
] as const;

/**
 * The staff area's head, on the accounts and the Requests page: its title, the
 * other staff pages, and the tabs. Requests says how many wait (owner,
 * 2027-01-02), so that they are seen on opening it.
 */
export function StaffHeader({
  view,
  openRequests,
}: {
  view: StaffView;
  /** Null when they couldn't be counted. */
  openRequests?: number | null;
}) {
  const t = useTranslations('staffAccounts');
  return (
    <>
      <StaffTitle title={t('title')}>
        <p className="mt-1 text-sm text-muted-foreground">
          {t('description')}{' '}
          {LINKS.map(([key, href], i) => (
            <span key={key}>
              {i > 0 && ' · '}
              <Link href={href} className="text-foreground underline-offset-4 hover:underline">
                {t(key)}
              </Link>
            </span>
          ))}
        </p>
      </StaffTitle>

      <nav
        aria-label={t('views.label')}
        className="inline-flex w-fit max-w-full flex-wrap gap-1 rounded-lg bg-transparent p-0.5 dark:bg-muted/40"
        data-slot="staff-account-views"
      >
        {VIEWS.map(([id, href]) => {
          const waiting = id === 'requests' && openRequests ? openRequests : 0;
          return (
            <Link
              key={id}
              href={href}
              aria-current={view === id ? 'page' : undefined}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-sm transition-colors',
                view === id ? SEGMENT_ON : SEGMENT_OFF,
                waiting > 0 && 'font-medium text-foreground',
              )}
            >
              {t(`views.${id}`)}
              {waiting > 0 && (
                <span
                  data-slot="staff-requests-waiting"
                  className="inline-flex min-w-5 justify-center rounded-full bg-gold px-1.5 text-xs leading-5 font-medium text-black tabular-nums"
                >
                  {formatNumber(waiting)}
                  <span className="sr-only"> {t('requestsWaiting')}</span>
                </span>
              )}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
