'use client';

import { useTranslations } from 'next-intl';
import { FUNNEL_STAGES, type FunnelStage } from '@/lib/funnel-stages';
import { cn } from '@/lib/utils';

/**
 * The Overview's funnel stage filter (development plan 03): All, Learn ·
 * TOFU, Compare · MOFU and Choose · BOFU, named as the Share of funnel card
 * names them. A stage narrows every card to the prompts of its intents
 * (lib/funnel-stages), the Share of funnel card aside: that one compares the
 * stages. Buttons rather than a select, as the date range is: four short
 * choices, all on show.
 */
export function StageFilter({
  value,
  onChange,
}: {
  /** The stage chosen; empty for all. */
  value: FunnelStage | '';
  onChange: (stage: FunnelStage | '') => void;
}) {
  const t = useTranslations('insights.funnel');
  const tCommon = useTranslations('common');
  const choices: { stage: FunnelStage | ''; label: string; hint?: string }[] = [
    { stage: '', label: tCommon('all') },
    ...FUNNEL_STAGES.map((stage) => ({
      stage,
      label: t('stageLabel', { name: t(`stage.${stage}.name`), code: t(`stage.${stage}.code`) }),
      hint: t(`stage.${stage}.hint`),
    })),
  ];
  return (
    <div
      role="group"
      aria-label={t('filter')}
      data-slot="stage-filter"
      className="flex h-8 overflow-hidden rounded-md border"
    >
      <span aria-hidden className="flex items-center bg-card px-3 text-xs text-muted-foreground">
        {t('filter')}
      </span>
      {choices.map(({ stage, label, hint }) => (
        <button
          key={stage || 'all'}
          type="button"
          aria-pressed={value === stage}
          title={hint}
          onClick={() => onChange(stage)}
          className={cn(
            'border-s px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors',
            value === stage
              ? 'bg-primary text-primary-foreground'
              : 'bg-card text-foreground hover:bg-muted',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
