'use client';

import { ArrowRight, Coins } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { track } from '@/lib/analytics';
import { REVENUE_LEDGER_HREF, revenueFacts, type TodayRevenue } from '@/lib/today-revenue';
import { useGaAmount } from '@/lib/use-ga-amount';
import { useTodayPart } from './use-today';

/**
 * Today's AI revenue line (AI Revenue Ledger PR 5; owner's mockup of 12
 * Dec, §4): "Yesterday AI brought 3 orders, ₺5,630", then the forms and
 * HubSpot deals on their own (lib/today-revenue.ts). The whole line opens AI
 * Traffic › Revenue ledger. Shown to anyone who can see the brand; gone
 * when yesterday has nothing, while it reads and when the read fails. The
 * conversion set-up line (ConversionSetupLine) steps aside for it.
 */
export function AiRevenueLine({ read }: { read: Promise<TodayRevenue | null> | null }) {
  const t = useTranslations('actionCenter.today.revenue');
  const gaAmount = useGaAmount();
  const load = useTodayPart(read);
  if (load.status !== 'ready') return null;
  const revenue = load.data;
  const facts = revenueFacts(revenue, gaAmount)
    .map((fact) => t(fact.key, fact.values))
    .join(' · ');
  return (
    <Link
      href={REVENUE_LEDGER_HREF}
      data-today-part="ai-revenue"
      onClick={() =>
        track('today_ai_revenue_clicked', {
          orders: revenue.orders?.count ?? 0,
          forms: revenue.forms ?? revenue.keyEvents ?? 0,
        })
      }
      className="group flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border bg-card px-5 py-3 text-sm transition-colors hover:bg-muted/50"
    >
      <Coins
        className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
        aria-hidden="true"
      />
      <span className="min-w-0 flex-1 tabular-nums">{t('line', { facts })}</span>
      <span className="inline-flex items-center gap-1 font-medium text-muted-foreground group-hover:text-foreground">
        {t('open')}
        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
      </span>
    </Link>
  );
}
