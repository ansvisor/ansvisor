import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { LinkIcon } from 'lucide-react';
import {
  readSharedDashboard,
  readSharedWidgets,
  type SharedDashboard,
  type SharedReadState,
} from '@/lib/dashboards/share-link';
import { pickRange, sharedWidgets } from '@/lib/dashboards/share-policy';
import type { DashboardFilters, DashboardRange, DashboardWidget } from '@/lib/dashboards/schema';
import { readReportBranding } from '@/lib/white-label/report-branding';
import type { ReportBranding } from '@/lib/white-label/kit';
import { SharedDashboardView } from './_shared-dashboard-view';

/**
 * A shared dashboard (#3643): read-only, opened by anyone with the link, no
 * sign-in, with live data. The link is read fresh on every visit, so one
 * turned off or past its date stops working at once; the data behind it is
 * kept a quarter hour (share-link.ts). The viewer picks a date range among
 * those the link allows (`?range=`); nothing else they send is read. Never
 * indexed, and the address (it holds the token) is never sent on as a
 * referrer.
 */
export const dynamic = 'force-dynamic';

type Params = Promise<{ token: string; locale: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'dashboards.public' });
  return {
    title: t('metaTitle'),
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
  };
}

export default async function SharedDashboardPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { token, locale } = await params;
  const t = await getTranslations({ locale, namespace: 'dashboards.public' });

  let shared: SharedDashboard | null;
  let branding: ReportBranding | null = null;
  let range: DashboardRange = '30d';
  let widgets: DashboardWidget[] = [];
  let bar: DashboardFilters = {};
  let reads: Record<string, SharedReadState> = {};
  try {
    shared = await readSharedDashboard(token);
    if (shared) {
      range = pickRange(shared.policy, (await searchParams).range);
      widgets = sharedWidgets(shared.widgets, shared.policy, range);
      bar = { ...shared.filters, range };
      const { supabaseAdmin } = await import('@/lib/supabase/admin');
      [branding, reads] = await Promise.all([
        readReportBranding(supabaseAdmin, supabaseAdmin, shared.organizationId, shared.brandId),
        readSharedWidgets(shared, widgets, bar),
      ]);
    }
  } catch (err) {
    // A kit that couldn't be read is a failure too: an agency's client must
    // not get the dashboard in Ansvisor's look by mistake.
    console.error('Shared dashboard: could not open it:', err);
    return <Notice title={t('failedTitle')} body={t('failedBody')} />;
  }

  if (!shared) return <Notice title={t('unavailableTitle')} body={t('unavailableBody')} />;
  return (
    <SharedDashboardView
      name={shared.name}
      ranges={shared.policy.ranges}
      range={range}
      widgets={widgets}
      bar={bar}
      reads={reads}
      allowCsv={shared.allowCsv}
      branding={branding}
    />
  );
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex min-h-svh items-center justify-center p-6">
      <div
        data-testid="shared-dashboard-notice"
        className="flex max-w-md flex-col items-center gap-3 text-center"
      >
        <LinkIcon className="h-8 w-8 text-muted-foreground" />
        <h1 className="text-lg font-semibold">{title}</h1>
        <p className="text-sm text-muted-foreground">{body}</p>
      </div>
    </div>
  );
}
