'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowLeft, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { GoalCard, GoalEyebrow } from '@/components/ui/goal-card';
import { phaseMessages, playbookFor, PLAYBOOK_PHASES } from '@/lib/playbooks/definitions';
import type { PlaybookRecommendation } from '@/lib/playbooks/recommend';
import type { SiteType } from '@/lib/content/page-types';
import { cn } from '@/lib/utils';

/**
 * The reason a recommendation shows: what the biggest share of the prompts'
 * searches asks, or that the data didn't pick it yet. The share itself picks
 * the goal and isn't shown (owner, 2026-12-14: no AI search figures to a user).
 */
export function RecommendationReason({
  recommendation,
}: {
  recommendation: PlaybookRecommendation;
}) {
  const t = useTranslations('playbooks.reasons');
  return <>{t(recommendation.share === null ? 'default' : recommendation.option)}</>;
}

/**
 * Before a playbook starts (mockup Seçim): what the 14 days hold, then the
 * site type's three goals, the recommended one first with the measured
 * reason, each with its first wins and a button to start with it (admins
 * and managers). The steps under it are the recommended goal's, as the
 * brand's data has them. "See all steps" lists any goal's steps, phase by
 * phase, without starting it (owner, 6 Dec 2026).
 *
 * Opened again from a started playbook ("See all goals"), `current` is the
 * goal in progress: its card says so and leads back to it, and the others
 * switch to themselves, the steps done kept.
 */
export function PlaybookChooser({
  type,
  brandName,
  recommendation,
  canStart,
  busy,
  onStart,
  current,
  onBack,
}: {
  type: SiteType;
  brandName: string | null;
  recommendation: PlaybookRecommendation;
  canStart: boolean;
  busy: boolean;
  onStart: (option: string) => void;
  /** The goal in progress, when a started playbook opens the goals again. */
  current?: string;
  /** Back to the started playbook. */
  onBack?: () => void;
}) {
  const t = useTranslations('playbooks');
  const [open, setOpen] = useState<string | null>(null);
  const typeName = t(`types.${type}`);
  const options = [...playbookFor(type).options].sort(
    (a, b) => Number(b.key === recommendation.option) - Number(a.key === recommendation.option),
  );
  return (
    <div className="space-y-4" data-playbook-chooser={current ? 'browse' : 'start'}>
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          data-playbook-back
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          {t('page.backToPlaybook')}
        </button>
      )}
      <GoalCard aria-labelledby="playbook-choose-title" className="space-y-2 p-5 sm:p-5">
        <GoalEyebrow className="uppercase">
          {brandName
            ? t('page.eyebrowBrand', { type: typeName, brand: brandName })
            : t('page.eyebrow', { type: typeName })}
        </GoalEyebrow>
        <h2 id="playbook-choose-title" className="text-xl font-bold tracking-tight">
          {brandName ? t('page.chooseTitle', { brand: brandName }) : t('page.chooseTitleNoBrand')}
        </h2>
        <p className="text-sm font-semibold" data-playbook-outcome>
          {t('page.goalLine', { goal: t(`outcomes.${playbookFor(type).outcome}.name`) })}
        </p>
        <p className="max-w-3xl text-sm leading-relaxed text-foreground/75">
          {t('page.chooseAbout')}
        </p>
        <ol className="flex flex-wrap items-center gap-x-2 gap-y-2 pt-2 text-sm text-muted-foreground">
          {PLAYBOOK_PHASES.map((phase, index) => (
            <li key={phase} className="inline-flex items-center gap-2">
              {index > 0 && <span aria-hidden="true">→</span>}
              <span className="rounded-full border bg-muted/40 px-2.5 py-1 font-medium text-foreground/80">
                {t('page.phase', { n: index + 1, name: t(phaseMessages(type, phase).name) })}
              </span>
            </li>
          ))}
        </ol>
      </GoalCard>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13.5rem),1fr))] gap-4">
        {options.map((option) => {
          const recommended = option.key === recommendation.option;
          const inProgress = option.key === current;
          const wins = option.steps.filter((s) => s.phase === 'win');
          const showSteps = open === option.key;
          return (
            <section
              key={option.key}
              data-option={option.key}
              aria-labelledby={`playbook-option-${option.key}`}
              className={cn(
                'flex flex-col gap-4 rounded-xl border bg-card p-5',
                // The pick has the thin gold frame of the item you're on, not a heavy one.
                recommended && 'border-gold/60 ring-1 ring-gold/40',
              )}
            >
              <p className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                {inProgress && (
                  <span
                    className="inline-flex h-5 items-center rounded-full bg-emerald-100 px-2 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                    data-in-progress
                  >
                    {t('page.inProgress')}
                  </span>
                )}
                {recommended ? (
                  <span className="inline-flex h-5 items-center gap-1.5 rounded-full bg-gold/15 px-2 text-gold-foreground">
                    <span aria-hidden className="size-1.5 rounded-full bg-gold" />
                    {t('page.recommended')}
                  </span>
                ) : (
                  t('page.alternative')
                )}
              </p>
              <h3
                id={`playbook-option-${option.key}`}
                className="text-lg font-semibold leading-snug tracking-tight"
              >
                {t(`options.${option.key}.name`)}
              </h3>
              <p className="text-sm leading-relaxed text-foreground/75">
                {t(`options.${option.key}.about`)}
              </p>
              {recommended && (
                <p className="text-sm leading-relaxed text-muted-foreground" data-reason>
                  <RecommendationReason recommendation={recommendation} />
                </p>
              )}
              <p className="rounded-lg bg-muted/60 px-3 py-2 text-sm font-medium">
                {t(`goals.${option.goal}`)}
              </p>
              <div className="space-y-2">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {t('phases.win.name')}
                </p>
                <ul className="list-disc space-y-1.5 ps-4 text-sm leading-snug marker:text-muted-foreground">
                  {wins.map((step) => (
                    <li key={step.key}>{t(`steps.${step.key}.title`)}</li>
                  ))}
                </ul>
              </div>
              <div>
                <button
                  type="button"
                  aria-expanded={showSteps}
                  aria-controls={`playbook-option-${option.key}-steps`}
                  onClick={() => setOpen(showSteps ? null : option.key)}
                  data-see-steps={option.key}
                  className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                  {showSteps ? t('page.hideSteps') : t('page.seeSteps')}
                  <ChevronDown
                    className={cn('h-3.5 w-3.5 transition-transform', showSteps && 'rotate-180')}
                    aria-hidden
                  />
                </button>
                {showSteps && (
                  <ol
                    id={`playbook-option-${option.key}-steps`}
                    className="mt-3 space-y-3"
                    data-option-steps={option.key}
                  >
                    {PLAYBOOK_PHASES.map((phase, index) => {
                      const steps = option.steps.filter((s) => s.phase === phase);
                      if (steps.length === 0) return null;
                      return (
                        <li key={phase} className="space-y-1">
                          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            {t('page.phase', {
                              n: index + 1,
                              name: t(phaseMessages(type, phase).name),
                            })}
                          </p>
                          <ul className="list-disc space-y-1 ps-4 text-sm leading-snug marker:text-muted-foreground">
                            {steps.map((step) => (
                              <li key={step.key}>{t(`steps.${step.key}.title`)}</li>
                            ))}
                          </ul>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
              {inProgress && onBack ? (
                <Button
                  className="mt-auto self-start"
                  variant="outline"
                  onClick={onBack}
                  data-back={option.key}
                >
                  {t('page.continueGoal')}
                </Button>
              ) : (
                canStart && (
                  <Button
                    className="mt-auto self-start"
                    // The recommended goal's button is the screen's one shining button.
                    variant={recommended && !current ? 'hero' : 'outline'}
                    disabled={busy}
                    onClick={() => onStart(option.key)}
                    data-start={option.key}
                  >
                    {current ? t('page.switchToGoal') : t('page.startWith')}
                  </Button>
                )
              )}
            </section>
          );
        })}
      </div>
      <p className="text-sm text-muted-foreground">
        {current
          ? canStart
            ? t('page.keptHint')
            : t('page.managersChange')
          : canStart
            ? t('page.previewBelow')
            : t('page.managersStart')}
      </p>
    </div>
  );
}
