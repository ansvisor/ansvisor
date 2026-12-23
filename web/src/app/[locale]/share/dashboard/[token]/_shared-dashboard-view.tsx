'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { siteConfig } from '@/config/site';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { DashboardGrid } from '@/components/dashboards/dashboard-grid';
import type { DashboardFilters, DashboardRange, DashboardWidget } from '@/lib/dashboards/schema';
import type { SharedReadState } from '@/lib/dashboards/share-link';
import type { ReportBranding } from '@/lib/white-label/kit';
import { cn } from '@/lib/utils';

/**
 * A shared dashboard as its viewer sees it (#3643): the dashboard's name,
 * the date ranges the link allows, and the same cards as in the app, with
 * nothing that needs a sign-in. With a white label it carries the kit's
 * logo and footer; without one it says it was made with Ansvisor.
 */
export function SharedDashboardView({
  name,
  ranges,
  range,
  widgets,
  bar,
  reads,
  allowCsv,
  branding,
}: {
  name: string;
  ranges: DashboardRange[];
  range: DashboardRange;
  widgets: DashboardWidget[];
  bar: DashboardFilters;
  reads: Record<string, SharedReadState>;
  allowCsv: boolean;
  branding: ReportBranding | null;
}) {
  const t = useTranslations('dashboards');
  const router = useRouter();

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6 md:p-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-center gap-3">
          {branding?.logo && (
            // eslint-disable-next-line @next/next/no-img-element -- the kit's logo itself, as a data URL
            <img src={branding.logo} alt={branding.companyName ?? ''} className="h-8 w-auto" />
          )}
          <h1 className="text-2xl font-bold tracking-tight">{name}</h1>
        </div>
        {ranges.length > 1 && (
          <div
            role="group"
            aria-label={t('range')}
            className="flex overflow-hidden rounded-lg border bg-transparent text-xs dark:bg-muted/40"
            data-slot="shared-ranges"
          >
            {ranges.map((r) => (
              <Link
                key={r}
                href={{ query: { range: r } }}
                scroll={false}
                aria-current={range === r ? 'true' : undefined}
                className={cn('px-3 py-1.5', range === r ? SEGMENT_ON : SEGMENT_OFF)}
              >
                {t(`ranges.${r}`)}
              </Link>
            ))}
          </div>
        )}
      </header>

      {widgets.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">{t('noWidgets')}</p>
      ) : (
        <DashboardGrid
          brandId=""
          dashboardName={name}
          widgets={widgets}
          bar={bar}
          reads={reads}
          onRetry={() => router.refresh()}
          shared={{ allowCsv }}
        />
      )}

      <footer className="border-t pt-4 text-xs text-muted-foreground">
        {branding ? (
          branding.footerText
        ) : (
          <a
            href={`${siteConfig.url}/?ref=shared-dashboard`}
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-foreground hover:underline"
          >
            {t('public.byAnsvisor')}
          </a>
        )}
      </footer>
    </div>
  );
}
