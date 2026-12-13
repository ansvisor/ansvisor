'use client';

import { Lightbulb } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { siteConfig } from '@/config/site';
import { CheckpointStrip } from '@/components/reports/checkpoint-strip';
import { ProofRevenueLine } from '@/components/ledger/change-revenue';
import { OUTCOME_PILL, PILL, outcomeLabel, signedIn } from '@/components/reports/impact-parts';
import { intlLocaleOf } from '@/lib/format';
import { proofHint, proofLine, type ActionProof } from '@/lib/impact/proof';
import type { AiChangeRevenue, ChangeRevenue } from '@/lib/ai-ledger-changes';
import { cn } from '@/lib/utils';

/** How Ansvisor measures impact, on the docs site (docs/concepts/measuring-impact.mdx). */
export const HOW_WE_MEASURE_URL = `${siteConfig.links.docs}/concepts/measuring-impact`;

/** Reasons Reports words (reports.impact.reasons); any other reads as "other". */
const REASONS = new Set([
  'too_few_runs',
  'too_few_controls',
  'too_few_prompts',
  'targets_removed',
  'engine_not_on_plan',
  'overlapping_change',
  'no_targets',
  'plan_inactive',
  'taken_down',
]);

/** A YYYY-MM-DD day at midday UTC: the same day in the reader's zone, as ICU's date takes it. */
const dayDate = (day: string) => new Date(`${day}T12:00:00Z`);

/**
 * An action's Proof card (Proof Engine PR 3), at the top of its Overview:
 * the change it shipped, in one sentence, and the numbers behind it — its
 * target prompts and the similar untouched prompts before and after, the
 * net effect and its 90% interval — with the 7 · 14 · 30 · 90 day strip.
 * A change that can't be measured says why, and how the next one can be.
 * When the change's page had AI orders, forms or deals (00620), one more
 * line says what AI visits there brought after it against before, with a
 * link to the Revenue ledger; without them the card is as it was.
 * Every sentence is a template over the nightly job's numbers.
 */
export function ProofCard({
  proof,
  revenue = null,
}: {
  proof: ActionProof;
  /** The change's page's AI orders, forms and deals before and after it; null for none. */
  revenue?: { via: AiChangeRevenue['via']; change: ChangeRevenue } | null;
}) {
  const t = useTranslations('actionCenter.proof');
  const tImpact = useTranslations('reports.impact');
  const locale = intlLocaleOf(useLocale());
  const signed = (value: number) => signedIn(value, locale);
  const { row, interval, controlPrompts } = proof;
  const line = proofLine(row);
  const hint = proofHint(row);
  const percent = (value: number | null) => (value === null ? '–' : tImpact('percent', { value }));

  const sentence = (() => {
    switch (line.key) {
      case 'improved':
      case 'declined':
        return t(`line.${line.key}`, { points: line.points, metric: line.metric });
      case 'flat':
        return t('line.flat', { metric: line.metric });
      case 'early':
        return t('line.early', {
          direction: tImpact(`direction.${line.direction}`),
          date: dayDate(line.verdictOn),
        });
      case 'waiting':
        return t('line.waiting', {
          early: dayDate(line.earlyOn),
          verdict: dayDate(line.verdictOn),
        });
      case 'notMeasurable':
        return tImpact(`reasons.${REASONS.has(line.reason) ? line.reason : 'other'}`);
    }
  })();

  const numbers = row.outcome !== 'not_measurable' && row.before !== null && row.after !== null;

  return (
    <section data-slot="action-proof" data-outcome={row.outcome} className="rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs font-medium text-muted-foreground">{t('title')}</p>
        <span className={cn(PILL, OUTCOME_PILL[row.outcome])}>
          {row.confidence
            ? tImpact('drawer.outcomeWithConfidence', {
                outcome: outcomeLabel(row, tImpact),
                confidence: tImpact(`confidence.${row.confidence}`),
              })
            : outcomeLabel(row, tImpact)}
        </span>
      </div>
      <p className="mt-1.5 text-sm font-medium">{sentence}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">
        {[
          interval
            ? t('interval', { low: signed(interval.low), high: signed(interval.high) })
            : null,
          t('shipped', { date: new Date(row.shippedAt) }),
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>

      {numbers && (
        <dl className="mt-3 grid grid-cols-[minmax(0,1fr)_auto_auto] items-baseline gap-x-3 gap-y-1.5 rounded-md bg-muted/50 px-3 py-2 text-sm">
          <dt className="text-muted-foreground">{t('targets')}</dt>
          <dd className="m-0 tabular-nums">
            {percent(row.before)} → {percent(row.after)}
          </dd>
          <dd className="m-0 text-xs text-muted-foreground">
            {t('prompts', { count: row.targetPrompts })}
          </dd>
          {row.controlBefore !== null && row.controlAfter !== null && (
            <>
              <dt className="text-muted-foreground">{t('control')}</dt>
              <dd className="m-0 tabular-nums">
                {percent(row.controlBefore)} → {percent(row.controlAfter)}
              </dd>
              <dd className="m-0 text-xs text-muted-foreground">
                {controlPrompts !== null ? t('prompts', { count: controlPrompts }) : ''}
              </dd>
            </>
          )}
          {row.effect !== null && (
            <>
              <dt className="font-medium">{t('net')}</dt>
              <dd className="m-0 font-semibold tabular-nums">
                {tImpact('lift', { value: signed(row.effect) })}
              </dd>
              <dd className="m-0" />
            </>
          )}
        </dl>
      )}

      {row.outcome !== 'not_measurable' && (
        <div className="mt-3">
          <CheckpointStrip marks={row.checkpoints} />
        </div>
      )}

      {revenue && <ProofRevenueLine revenue={revenue} />}

      {hint && (hint.key === 'morePrompts' || hint.key === 'fix') ? (
        <p
          data-slot="action-proof-hint"
          className="mt-3 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
        >
          <Lightbulb aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0" />
          <span>
            {hint.key === 'morePrompts'
              ? t('hint.morePrompts', { count: hint.count, needed: hint.needed })
              : t(`hint.fix.${hint.reason}`)}
            {hint.key === 'morePrompts' && (
              <>
                {' '}
                <Link
                  href="/dashboard/prompts/suggestions"
                  className="font-medium underline underline-offset-2"
                >
                  {t('promptIdeas')}
                </Link>
              </>
            )}
          </span>
        </p>
      ) : null}

      <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {hint?.key === 'highNeeds' && <span>{t('hint.highNeeds', { needed: hint.needed })}</span>}
        <a
          href={HOW_WE_MEASURE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2 hover:text-foreground"
        >
          {tImpact('method.howWeMeasure')}
        </a>
        <Link
          href="/dashboard/reports/impact"
          className="underline underline-offset-2 hover:text-foreground"
        >
          {t('inReports')}
        </Link>
        <span title={tImpact('method.correlationHelp')}>{tImpact('method.correlation')}</span>
      </p>
    </section>
  );
}
