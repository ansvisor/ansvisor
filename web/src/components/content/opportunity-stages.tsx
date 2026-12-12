'use client';

import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { StageBadge } from '@/components/prompts/stage-badge';
import { InfoTip } from '@/components/settings/info-tip';
import {
  opportunityStage,
  stageChips,
  type OpportunityStage,
  type OpportunityStageCounts,
} from '@/lib/content/opportunity-stage';
import type { ContentOpportunity } from '@/types';
import { cn } from '@/lib/utils';

/**
 * An opportunity's funnel stage, as Tracked Prompts labels a prompt's
 * ("Choose · BOFU", its questions on hover); nothing without one.
 */
export function OpportunityStageBadge({
  opportunity,
  className,
}: {
  opportunity: Pick<ContentOpportunity, 'sourceData'>;
  className?: string;
}) {
  const stage = opportunityStage(opportunity);
  return stage ? <StageBadge stage={stage} className={className} /> : null;
}

/** No stage, in a quiet tone beside the stages' colours. */
function NoStageBadge({ count }: { count: number }) {
  const t = useTranslations('content.stage');
  return (
    <Badge
      variant="outline"
      data-stage="none"
      title={t('noneHint')}
      className="shrink-0 border-border bg-muted text-xs font-normal text-muted-foreground"
    >
      {t('noneCount', { count })}
    </Badge>
  );
}

/**
 * Over the list (owner, 12 Dec 2026): how many opportunities each funnel
 * stage holds under the other filters, "Learn · 14". A chip shows its stage
 * only; picked again, it shows them all.
 */
export function OpportunityStageRow({
  counts,
  picked,
  onPick,
}: {
  counts: OpportunityStageCounts;
  picked: OpportunityStage | 'all';
  onPick: (stage: OpportunityStage | 'all') => void;
}) {
  const t = useTranslations('content.stage');
  return (
    <div
      data-slot="opportunity-stages"
      role="group"
      aria-label={t('label')}
      className="flex flex-wrap items-center gap-1.5"
    >
      {stageChips(counts, picked).map(({ stage, count }) => {
        const on = picked === stage;
        return (
          <button
            key={stage}
            type="button"
            data-stage={stage}
            aria-pressed={on}
            // Nothing to show at 0, unless it is the one picked.
            disabled={count === 0 && !on}
            onClick={() => onPick(on ? 'all' : stage)}
            className={cn(
              'rounded-4xl outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60',
              on && 'ring-2 ring-foreground/60',
            )}
          >
            {stage === 'none' ? (
              <NoStageBadge count={count} />
            ) : (
              <StageBadge stage={stage} count={count} />
            )}
          </button>
        );
      })}
      <InfoTip label={t('infoLabel')} text={t('info')} />
    </div>
  );
}
