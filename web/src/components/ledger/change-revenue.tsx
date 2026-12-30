'use client';

import type { ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { useGaAmount } from '@/lib/use-ga-amount';
import type { Money } from '@/lib/ai-ledger';
import {
  windowFacts,
  type AiChangeRevenue,
  type ChangeRevenue,
  type ChangeWindow,
  type WindowFact,
} from '@/lib/ai-ledger-changes';
import { cn } from '@/lib/utils';

/**
 * The words of a changed page's window (00620), shared by the Revenue
 * ledger's "AI revenue on changed pages" card and the action's Proof card:
 * each kind on its own (orders, forms, won and open deals), each amount in
 * its own currency. Nothing here adds two of them together.
 */

/** The Revenue ledger's card, where "See in Revenue ledger" goes. */
export const CHANGE_REVENUE_ANCHOR = 'change-revenue-title';
export const CHANGE_REVENUE_HREF = `/dashboard/traffic?tab=conversions#${CHANGE_REVENUE_ANCHOR}`;

function useFactWords() {
  const t = useTranslations('traffic.ledger.changes');
  const gaAmount = useGaAmount();
  const money = (m: Money) => gaAmount(m.amount, m.currency);
  return (fact: WindowFact): { what: string; amounts: string[] } => ({
    what: t(fact.kind, { count: fact.count }),
    amounts: 'money' in fact ? fact.money.map(money) : [],
  });
}

/**
 * A window as the card's cell shows it: each kind on a line, its amounts
 * under it, an open deal's gray (it isn't revenue yet); None for an empty
 * window. `days` is the after window's days so far while it fills.
 */
export function WindowCell({
  window,
  via,
  days,
  strong = false,
}: {
  window: ChangeWindow;
  via: AiChangeRevenue['via'];
  days?: number | null;
  /** The after window's figures, bold as the mockup's. */
  strong?: boolean;
}) {
  const t = useTranslations('traffic.ledger.changes');
  const words = useFactWords();
  const facts = windowFacts(window, via);
  return (
    <div className="space-y-0.5 text-end text-sm tabular-nums">
      {facts.length === 0 ? (
        <p className="text-muted-foreground">{t('none')}</p>
      ) : (
        facts.map((fact) => {
          const { what, amounts } = words(fact);
          const gray = fact.kind === 'open';
          return (
            <div
              key={fact.kind}
              data-fact={fact.kind}
              className={cn(gray && 'text-muted-foreground')}
            >
              <p className={cn(strong && !gray && 'font-medium')}>{what}</p>
              {amounts.map((amount) => (
                <p key={amount} className={cn(!gray && 'text-foreground')}>
                  {amount}
                </p>
              ))}
            </div>
          );
        })
      )}
      {days != null && (
        <p data-slot="days-so-far" className="text-xs text-muted-foreground">
          {t('daysSoFar', { count: days })}
        </p>
      )}
    </div>
  );
}

/** A window in one phrase, for a sentence: "17 orders (₺33,700) and 3 forms"; null when empty. */
export function useWindowPhrase() {
  const format = useFormatter();
  const t = useTranslations('traffic.ledger.changes');
  const words = useFactWords();
  return (window: ChangeWindow, via: AiChangeRevenue['via']): string | null => {
    const facts = windowFacts(window, via);
    if (facts.length === 0) return null;
    return format.list(
      facts.map((fact) => {
        const { what, amounts } = words(fact);
        return amounts.length > 0
          ? t('withAmount', { what, amount: format.list(amounts, { type: 'unit' }) })
          : what;
      }),
      { type: 'conjunction' },
    );
  };
}

const bold = (chunks: ReactNode) => <b className="font-semibold">{chunks}</b>;

/**
 * The Proof card's revenue line (the owner's mockup, section 2): what AI
 * visits to the change's page brought in the 30 days after it (or the days
 * so far), against the 30 days before, and a link to the Revenue ledger.
 * Said as what the visits brought, never as what the change earned.
 */
export function ProofRevenueLine({
  revenue,
}: {
  revenue: { via: AiChangeRevenue['via']; change: ChangeRevenue };
}) {
  const t = useTranslations('actionCenter.proof.revenue');
  const phrase = useWindowPhrase();
  const { change, via } = revenue;
  const after = phrase(change.after, via) ?? t('nothing');
  const before = phrase(change.before, via) ?? t('nothing');
  return (
    <p
      data-slot="action-proof-revenue"
      className="mt-3 flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200"
    >
      <span>
        {t.rich('line', { after, before, days: change.afterDays, b: bold })}{' '}
        <Link
          href={CHANGE_REVENUE_HREF}
          data-action="actionCenter.proof.openLedger"
          className="font-medium underline underline-offset-2"
        >
          {t('link')}
        </Link>
      </span>
    </p>
  );
}
