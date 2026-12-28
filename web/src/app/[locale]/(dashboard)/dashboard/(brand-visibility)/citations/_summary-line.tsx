'use client';

import { Fragment } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Sparkles } from 'lucide-react';
import { AskWhyInChat } from '@/components/brand-visibility/ask-why-in-chat';
import { GoalCard } from '@/components/ui/goal-card';
import { numberFormat } from '@/lib/number-format';

/** A fact of the line: its message and values. */
interface Fact {
  key: 'citations' | 'citationsOf' | 'domains' | 'topSource';
  values: Record<string, string | number>;
}

/**
 * The Citations tab's summary strip, as in the redesign's mockup: the
 * citations (within the source choice, out of all of them) and the tracked
 * results they come from, the cited domains, and
 * the source cited most, from the figures the cards below show (the domains
 * and the top source within the source choice, as Unique Domains counts
 * them). At its end, "Ask why in Chat" opens Chat's side panel with the
 * question and this line in its box, unsent. Nothing while there are no
 * citations to sum up. It sits on the dark goal card, as Mentions' and
 * Visibility's summaries do (the owner's call, 5 Dec 2026).
 */
export function CitationsSummaryLine({
  citations,
  allCitations,
  results,
  domains,
  topSource,
}: {
  /** Within the source choice. */
  citations: number;
  allCitations: number;
  results: number;
  domains: number;
  /** The domain cited most, with the share of tracked results citing it (0–100). */
  topSource: { domain: string; usagePct: number } | null;
}) {
  const t = useTranslations('citations.summary');
  const f = numberFormat(useLocale());
  if (allCitations === 0) return null;

  const facts: Fact[] = [
    citations === allCitations
      ? { key: 'citations', values: { count: citations, results } }
      : { key: 'citationsOf', values: { count: citations, total: allCitations, results } },
    { key: 'domains', values: { count: domains } },
    ...(topSource
      ? [
          {
            key: 'topSource' as const,
            values: { domain: topSource.domain, share: f.percent(topSource.usagePct, 1) },
          },
        ]
      : []),
  ];
  const b = (chunks: React.ReactNode) => <b className="font-semibold">{chunks}</b>;
  const text = facts
    .map((fact) => t.markup(fact.key, { ...fact.values, b: (chunks) => chunks }))
    .join(' · ');

  return (
    <GoalCard
      aria-label={t('label')}
      data-slot="citations-summary"
      className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 px-3.5 py-2.5 text-[13.5px] sm:px-3.5 sm:py-2.5"
    >
      <Sparkles className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1 tabular-nums">
        {facts.map((fact, i) => (
          <Fragment key={fact.key}>
            {i > 0 && ' · '}
            {t.rich(fact.key, { ...fact.values, b })}
          </Fragment>
        ))}
      </span>
      <AskWhyInChat action="citations.askWhy" question={t('askWhyText', { summary: text })} />
    </GoalCard>
  );
}
