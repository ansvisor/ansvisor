'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Menu as MenuPrimitive } from '@base-ui/react/menu';
import { Search } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
} from '@/components/ui/dropdown-menu';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { InfoTip } from '@/components/settings/info-tip';
import { SUGGESTION_STAGES, type SuggestionStage } from '@/lib/funnel-stages';
import { cn } from '@/lib/utils';

/** Mixed first, then the stages from the first question to the purchase. */
const CHOICES = [...SUGGESTION_STAGES].sort(
  (a, b) => Number(b === 'balanced') - Number(a === 'balanced'),
);

/**
 * Find New Prompts' last part: which prompts to find, one row of choices
 * (owner, 2026-12-26: the menu fits a laptop's screen), the picked one's
 * meaning under it, what the stages are behind the (i), how many to find, and
 * the button that starts the search. All of it stays in view when a short window makes the menu
 * scroll: the sources scroll behind it. Only a very short one leaves the
 * button alone in view.
 */
export function FindStage({
  stage,
  onStage,
  count,
  onFind,
}: {
  stage: SuggestionStage;
  onStage: (stage: SuggestionStage) => void;
  /** How many to find: the row under the stages. */
  count: ReactNode;
  onFind: () => void;
}) {
  const t = useTranslations('prompts.suggestions.stage');
  const tFunnel = useTranslations('insights.funnel');
  return (
    <div
      data-slot="find-prompts-foot"
      className="-mx-1 border-t bg-popover px-1 pt-1 [@media(min-height:620px)]:sticky [@media(min-height:620px)]:-bottom-1"
    >
      <DropdownMenuGroup data-slot="find-prompts-stage">
        <DropdownMenuLabel className="flex items-center justify-between gap-2">
          {t('menuTitle')}
          <InfoTip label={t('aboutLabel')} text={[t('about'), t('sources')]} />
        </DropdownMenuLabel>
        <div className="px-1.5 pb-1.5">
          <MenuPrimitive.RadioGroup
            aria-label={t('menuTitle')}
            value={stage}
            onValueChange={onStage}
            className="flex h-8 rounded-lg border bg-transparent p-0.5 text-[13px] dark:bg-muted/40"
          >
            {CHOICES.map((choice) => (
              <MenuPrimitive.RadioItem
                key={choice}
                value={choice}
                data-stage={choice}
                // Picking a stage leaves the menu open, for the button below.
                closeOnClick={false}
                title={
                  choice === 'balanced'
                    ? undefined
                    : tFunnel('stageLabel', {
                        name: tFunnel(`stage.${choice}.name`),
                        code: tFunnel(`stage.${choice}.code`),
                      })
                }
                className={cn(
                  'flex min-w-0 flex-1 cursor-default items-center justify-center rounded-md px-1.5 outline-none transition-colors select-none focus-visible:ring-2 focus-visible:ring-ring',
                  stage === choice ? SEGMENT_ON + ' font-medium' : SEGMENT_OFF,
                )}
              >
                <span className="truncate">
                  {choice === 'balanced' ? t('balanced') : tFunnel(`stage.${choice}.code`)}
                </span>
              </MenuPrimitive.RadioItem>
            ))}
          </MenuPrimitive.RadioGroup>
          {/* Two lines kept for it, so picking another moves nothing. */}
          <p
            className="mt-1.5 min-h-8 text-xs text-muted-foreground"
            data-slot="find-stage-meaning"
          >
            {stage === 'balanced' ? (
              <>
                {t('balancedHint')}{' '}
                <Badge variant="secondary" className="h-4 px-1.5 text-[11px] font-medium">
                  {t('recommended')}
                </Badge>
              </>
            ) : (
              <>
                {t(`who.${stage}`)}{' '}
                <span className="italic text-foreground/80">{t(`example.${stage}`)}</span>
              </>
            )}
          </p>
        </div>
      </DropdownMenuGroup>
      {count}
      {/* Stays in reach when a short window makes the menu scroll. */}
      <div className="sticky -bottom-1 bg-popover px-1.5 pb-1.5 pt-1">
        <DropdownMenuItem
          data-action="suggestions.startFind"
          onClick={onFind}
          className="h-8 justify-center gap-2 bg-primary text-[13px] font-medium text-primary-foreground not-data-[variant=destructive]:focus:bg-primary/90 not-data-[variant=destructive]:focus:**:text-primary-foreground focus:text-primary-foreground"
        >
          <Search className="h-3.5 w-3.5 text-primary-foreground" />
          {t('find')}
        </DropdownMenuItem>
      </div>
    </div>
  );
}
