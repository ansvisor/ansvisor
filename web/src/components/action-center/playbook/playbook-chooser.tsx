'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { playbookFor, PLAYBOOK_PHASES } from '@/lib/playbooks/definitions';
import type { PlaybookRecommendation } from '@/lib/playbooks/recommend';
import type { SiteType } from '@/lib/content/page-types';
import { cn } from '@/lib/utils';

/** The reason a recommendation shows: the measured share, or that the data didn't pick it yet. */
export function RecommendationReason({
  recommendation,
}: {
  recommendation: PlaybookRecommendation;
}) {
  const t = useTranslations('playbooks.reasons');
  return (
    <>
      {recommendation.share === null
        ? t('default')
        : t(recommendation.option, { share: Math.round(recommendation.share * 100) })}
    </>
  );
}

/**
 * Before a playbook starts (mockup Seçim): what the 14 days hold, then the
 * site type's three goals, the recommended one first with the measured
 * reason, each with its first wins and a button to start with it (admins
 * and managers). The steps under it are the recommended goal's, as the
 * brand's data has them.
 */
export function PlaybookChooser({
  type,
  brandName,
  recommendation,
  canStart,
  busy,
  onStart,
}: {
  type: SiteType;
  brandName: string | null;
  recommendation: PlaybookRecommendation;
  canStart: boolean;
  busy: boolean;
  onStart: (option: string) => void;
}) {
  const t = useTranslations('playbooks');
  const typeName = t(`types.${type}`);
  const options = [...playbookFor(type).options].sort(
    (a, b) => Number(b.key === recommendation.option) - Number(a.key === recommendation.option),
  );
  return (
    <div className="space-y-4" data-playbook-chooser>
      <section
        aria-labelledby="playbook-choose-title"
        className="space-y-2 rounded-xl border bg-card p-5"
      >
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {brandName
            ? t('page.eyebrowBrand', { type: typeName, brand: brandName })
            : t('page.eyebrow', { type: typeName })}
        </p>
        <h2 id="playbook-choose-title" className="text-xl font-bold tracking-tight">
          {brandName ? t('page.chooseTitle', { brand: brandName }) : t('page.chooseTitleNoBrand')}
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">{t('page.chooseAbout')}</p>
        <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1 text-xs text-muted-foreground">
          {PLAYBOOK_PHASES.map((phase, index) => (
            <li key={phase} className="inline-flex items-center gap-2">
              {index > 0 && <span aria-hidden="true">→</span>}
              <span className="rounded-full border px-2 py-0.5">
                {t('page.phase', { n: index + 1, name: t(`phases.${phase}.name`) })}
              </span>
            </li>
          ))}
        </ol>
      </section>
      <div className="grid gap-4 md:grid-cols-3">
        {options.map((option) => {
          const recommended = option.key === recommendation.option;
          const wins = option.steps.filter((s) => s.phase === 'win');
          return (
            <section
              key={option.key}
              data-option={option.key}
              aria-labelledby={`playbook-option-${option.key}`}
              className={cn(
                'flex flex-col gap-3 rounded-xl border bg-card p-5',
                recommended && 'border-primary',
              )}
            >
              <p className="text-xs font-semibold text-muted-foreground">
                {recommended ? (
                  <span className="inline-flex h-5 items-center rounded-full bg-primary px-2 text-primary-foreground">
                    {t('page.recommended')}
                  </span>
                ) : (
                  t('page.alternative')
                )}
              </p>
              <h3 id={`playbook-option-${option.key}`} className="text-base font-semibold">
                {t(`options.${option.key}.name`)}
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {t(`options.${option.key}.about`)}
              </p>
              {recommended && (
                <p className="text-sm" data-reason>
                  <RecommendationReason recommendation={recommendation} />
                </p>
              )}
              <p className="text-sm font-medium">{t(`goals.${option.goal}`)}</p>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">{t('phases.win.name')}</p>
                <ul className="list-disc space-y-0.5 ps-4 text-sm">
                  {wins.map((step) => (
                    <li key={step.key}>{t(`steps.${step.key}.title`)}</li>
                  ))}
                </ul>
              </div>
              {canStart && (
                <Button
                  className="mt-auto self-start"
                  variant={recommended ? 'default' : 'outline'}
                  disabled={busy}
                  onClick={() => onStart(option.key)}
                  data-start={option.key}
                >
                  {t('page.startWith')}
                </Button>
              )}
            </section>
          );
        })}
      </div>
      <p className="text-sm text-muted-foreground">
        {canStart ? t('page.previewBelow') : t('page.managersStart')}
      </p>
    </div>
  );
}
