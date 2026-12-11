'use client';

import { useTranslations } from 'next-intl';
import { InfoTip } from '@/components/settings/info-tip';
import { StageBadge } from '@/components/prompts/stage-badge';
import { FUNNEL_STAGES } from '@/lib/funnel-stages';
import type { TopicPromptPicks } from '@/lib/onboarding-prompt-picks';

/**
 * Above a setup's prompt list (owner, 11 Dec 2026): the three funnel stages
 * its prompts are written for, labelled as each prompt is, with what they
 * mean behind the (i). Nothing while no prompt has a stage. The sentence has
 * its own line and the three badges sit together under it, so none is left
 * at the end of the sentence's line (owner, 12 Dec 2026).
 */
export function PromptStagesLine({ groups }: { groups: TopicPromptPicks[] }) {
  const t = useTranslations('onboarding.prompts');
  const tStage = useTranslations('prompts.suggestions.stage');
  if (!groups.some((group) => group.prompts.some((p) => p.stage))) return null;
  return (
    <div data-slot="prompt-stages" className="mb-3 text-xs text-muted-foreground">
      <p>{t('stagesLine')}</p>
      <div data-slot="prompt-stage-badges" className="mt-1.5 flex flex-wrap items-center gap-1.5">
        {FUNNEL_STAGES.map((stage) => (
          <StageBadge key={stage} stage={stage} />
        ))}
        <InfoTip label={tStage('aboutLabel')} text={tStage('about')} />
      </div>
    </div>
  );
}
