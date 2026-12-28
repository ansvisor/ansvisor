'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { TableCell, TableRow } from '@/components/ui/table';
import type { TrafficEngagement, TrafficSummary } from '@/lib/actions/traffic';
import { formatNumber } from '@/lib/format';
import { LOW_SAMPLE_VISITS } from '@/lib/traffic-change';
import { formatShare } from '@/lib/traffic-kpis';
import { getPlatformName, platformsWithoutVisits } from '@/lib/traffic-platforms';
import { cn } from '@/lib/utils';

/**
 * Referrals by Platform's Google Analytics columns (AT-005, spec §3.4): what
 * each platform's visitors did. Engagement and key events are rates and
 * counts of Analytics' own sessions, so they read Analytics alone, whichever
 * origin counted the platform's visits; a platform Analytics never saw
 * shows "—".
 */

const NONE = <span className="text-muted-foreground">—</span>;

/** The share of the platform's sessions Analytics counts as engaged. */
export function EngagedCell({ analytics }: { analytics: TrafficEngagement | null }) {
  const t = useTranslations('traffic.platforms');
  const share = analytics ? formatShare(analytics.engagedSessions, analytics.sessions) : null;
  if (!analytics || share === null) return NONE;
  // A rate on a handful of sessions says more about chance (§5.4): shown,
  // but muted, with the session count on hover.
  const low = analytics.sessions < LOW_SAMPLE_VISITS;
  return (
    <span
      className={cn('tabular-nums', low && 'text-muted-foreground')}
      title={low ? t('lowSample', { sessions: analytics.sessions }) : undefined}
    >
      {share}
    </span>
  );
}

/** The key events Analytics recorded in the platform's sessions. */
export function KeyEventsCell({ analytics }: { analytics: TrafficEngagement | null }) {
  if (!analytics) return NONE;
  return <span className="tabular-nums">{formatNumber(analytics.keyEvents)}</span>;
}

/** Under the table while Analytics has no data for the brand (§3.8b's partial note). */
export function PlatformValueNote() {
  const t = useTranslations('traffic.platforms');
  return <p className="px-6 py-3 text-xs text-muted-foreground">{t('needsAnalytics')}</p>;
}

/**
 * The table's last rows: the counted assistants that sent nothing, in one
 * row; the total; and the AI visits nobody can count apart, each with why.
 * So a platform that isn't in the list above is either a real zero or named
 * as not measurable, never left out without a word.
 */
export function PlatformCoverageRows({
  breakdown,
  total,
  snippet,
  children,
}: {
  breakdown: TrafficSummary['platformBreakdown'];
  /** Every AI visit in the range. */
  total: number;
  /** The tracking snippet counts on the site: Bing's AI answers show apart. */
  snippet: boolean;
  /** The total's change cell. */
  children?: ReactNode;
}) {
  const t = useTranslations('traffic.platforms.coverage');
  const zeros = platformsWithoutVisits(breakdown, { snippet });
  const apart = (['google', ...(snippet ? [] : (['bing'] as const)), 'direct'] as const).map(
    (id) => ({ id, name: t(`apart.${id}.name`), why: t(`apart.${id}.why`) }),
  );
  return (
    <>
      {zeros.length > 0 && (
        <TableRow data-slot="platforms-zero" className="text-muted-foreground">
          <TableCell className="ps-6 text-sm whitespace-normal">
            {zeros.map(getPlatformName).join(' · ')}
          </TableCell>
          <TableCell className="text-end tabular-nums">{formatNumber(0)}</TableCell>
          <TableCell colSpan={3} />
        </TableRow>
      )}
      <TableRow data-slot="platforms-total" className="font-medium">
        <TableCell className="ps-6 text-sm">{t('total')}</TableCell>
        <TableCell className="text-end tabular-nums">{formatNumber(total)}</TableCell>
        <TableCell className="text-end">
          <div className="flex justify-end">{children}</div>
        </TableCell>
        <TableCell colSpan={2} />
      </TableRow>
      <TableRow className="bg-muted/40 hover:bg-muted/40">
        <TableCell colSpan={5} className="ps-6 text-xs font-medium text-muted-foreground">
          {t('apartTitle')}
        </TableCell>
      </TableRow>
      {apart.map((row) => (
        <TableRow key={row.id} data-slot="platforms-apart" data-platform={row.id}>
          <TableCell colSpan={5} className="px-6 text-xs whitespace-normal">
            <span className="font-medium">{row.name}</span>{' '}
            <span className="text-muted-foreground">{row.why}</span>
          </TableCell>
        </TableRow>
      ))}
    </>
  );
}
