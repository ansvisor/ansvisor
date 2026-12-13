'use client';

import { ArrowRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { useUserRole } from '@/hooks/use-user-role';
import { track } from '@/lib/analytics';
import {
  CONVERSION_SETUP_HREF,
  showsConversionGuidance,
  type ConversionSetup,
} from '@/lib/conversion-setup';
import type { TodayRevenue } from '@/lib/today-revenue';
import { useTodayPart } from './use-today';

/**
 * Today's conversion set-up line (conversion setup, part 5; owner
 * 2026-12-13): "31 AI visits in the last 7 days, 0 measured conversions ·
 * Set up", for an admin or manager of a brand whose snippet has seen AI
 * visits and that has no way of measuring customers ready
 * (showsConversionGuidance). Set up opens AI Traffic › Revenue ledger, where
 * every way is listed. Gone once a source is ready, with no AI visit in the
 * last 7 days (a line about none says nothing), or when the read fails.
 * Never beside the AI revenue line (AiRevenueLine): it waits for yesterday's
 * revenue (`revenue`) and steps aside when there is some to say.
 */
export function ConversionSetupLine({
  read,
  revenue,
}: {
  read: Promise<ConversionSetup | null> | null;
  revenue: Promise<TodayRevenue | null> | null;
}) {
  const t = useTranslations('actionCenter.today.conversionSetup');
  const { canManage } = useUserRole();
  const load = useTodayPart(read);
  // Failed: no revenue to say (null) or none read; loading or ready: not this line.
  const revenueLoad = useTodayPart(revenue);
  if (load.status !== 'ready' || revenueLoad.status !== 'failed') return null;
  const setup = load.data;
  if (!showsConversionGuidance(setup, canManage) || setup.visits7d === 0) return null;
  return (
    <p
      data-today-part="conversion-setup"
      className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-dashed px-5 py-3 text-sm"
    >
      <span>{t('line', { count: setup.visits7d })}</span>
      <span aria-hidden="true" className="text-muted-foreground">
        ·
      </span>
      <Link
        href={CONVERSION_SETUP_HREF}
        onClick={() => track('today_conversion_setup_clicked', { visits: setup.visits7d })}
        className="inline-flex items-center gap-1 font-medium underline underline-offset-2 hover:text-foreground"
      >
        {t('setUp')}
        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
      </Link>
    </p>
  );
}
