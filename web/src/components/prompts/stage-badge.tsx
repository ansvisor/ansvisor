'use client';

import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import type { FunnelStage } from '@/lib/funnel-stages';
import { STAGE_TONE } from '@/lib/label-tones';
import { cn } from '@/lib/utils';

/**
 * A funnel stage's label on a prompt written for it (prompt suggestions by
 * funnel stage, owner 2026-12-11): "Learn · TOFU", named as the Visibility
 * page's stage filter names it, the stage's intents on hover. `count`
 * shows how many prompts are at the stage instead of its code
 * ("Learn · 3"); `short`, the name alone.
 */
export function StageBadge({
  stage,
  count,
  short = false,
  className,
}: {
  stage: FunnelStage;
  count?: number;
  short?: boolean;
  className?: string;
}) {
  const t = useTranslations('insights.funnel');
  const tStage = useTranslations('prompts.suggestions.stage');
  const name = t(`stage.${stage}.name`);
  const label =
    count !== undefined
      ? tStage('countLabel', { name, count })
      : short
        ? name
        : t('stageLabel', { name, code: t(`stage.${stage}.code`) });
  return (
    <Badge
      variant="outline"
      data-stage={stage}
      title={t(`stage.${stage}.hint`)}
      className={cn('shrink-0 text-xs font-normal', STAGE_TONE[stage], className)}
    >
      {label}
    </Badge>
  );
}
