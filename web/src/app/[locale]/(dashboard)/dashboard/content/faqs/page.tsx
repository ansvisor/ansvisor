'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check } from 'lucide-react';
import { ContentHeader } from '@/components/content/content-header';
import { useUserRole } from '@/hooks/use-user-role';
import { getContentUsage } from '@/lib/actions/content';
import { readFaqCounts, type FaqSetStatus } from '@/lib/content/faqs-client';
import { readUrlChoice, readUrlParam, writeUrlParams } from '@/lib/url-state';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';
import { AnswersStep } from './_answers-step';
import type { FaqAllowance } from './_parts';
import { PagesStep } from './_pages-step';
import { QuestionsStep } from './_questions-step';
import { ResultView } from './_result-view';
import { STEPS, STEP_STATUSES, VIEWS, type View } from './_steps';

/**
 * Content › FAQs (#3867): the questions buyers ask, answered on many of the
 * brand's pages at once. Four steps: pick pages, approve the questions, check
 * the answers, send them to the site as a draft. A page published opens its
 * results. Step and page live in the address (?step=answers&set=…).
 */
export default function ContentFaqsPage() {
  const t = useTranslations('content.faqs');
  const tNav = useTranslations('nav');
  const tContent = useTranslations('content');
  const activeBrandId = useBrandStore((s) => s.activeBrandId);
  const { canManage } = useUserRole();
  const [at, setAt] = useState<{ view: View; setId: string }>({ view: 'pages', setId: '' });
  const [counts, setCounts] = useState<Partial<Record<FaqSetStatus, number>>>({});
  const [allowance, setAllowance] = useState<FaqAllowance>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one read of the URL after mount
    setAt({ view: readUrlChoice('step', VIEWS, 'pages'), setId: readUrlParam('set') });
  }, []);

  const go = useCallback((view: View, setId = '') => {
    setAt({ view, setId });
    writeUrlParams({ step: view, set: setId }, { step: 'pages' });
    window.scrollTo({ top: 0 });
  }, []);

  /** The stepper's numbers and what is left of the month, after anything moved. */
  const refresh = useCallback(() => {
    if (!activeBrandId) return;
    void readFaqCounts(activeBrandId).then((r) => r.ok && setCounts(r.value.counts));
    getContentUsage()
      .then((usage) => setAllowance({ ...usage.opportunities, renews: usage.periodEnd }))
      .catch((err) => console.error('Failed to load the content allowance:', err));
  }, [activeBrandId]);
  useEffect(refresh, [refresh, at.view]);

  const shown = (STEPS as readonly View[]).indexOf(at.view);
  const header = <ContentHeader page={tNav('contentFaqs')} subtitle={t('description')} />;
  if (!activeBrandId) {
    return (
      <div className="space-y-6">
        {header}
        <p className="py-24 text-center text-muted-foreground">{tContent('selectBrand')}</p>
      </div>
    );
  }
  const shared = { brandId: activeBrandId, canManage, go, onChange: refresh };
  return (
    <div className="@container space-y-5">
      {header}
      {shown >= 0 && (
        <ol aria-label={t('steps.label')} className="flex flex-wrap items-center gap-2 text-sm">
          {STEPS.map((step, i) => {
            const waiting =
              step === 'pages'
                ? 0
                : STEP_STATUSES[step].reduce((sum, status) => sum + (counts[status] ?? 0), 0);
            return (
              <li key={step} className="flex items-center gap-2">
                <button
                  type="button"
                  aria-current={i === shown ? 'step' : undefined}
                  onClick={() => go(step)}
                  className={cn(
                    'inline-flex cursor-pointer items-center gap-1.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    i === shown
                      ? 'font-medium text-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      'flex size-5 items-center justify-center rounded-full text-[11px] tabular-nums',
                      i < shown
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                        : i === shown
                          ? 'bg-foreground text-background'
                          : 'bg-muted',
                    )}
                  >
                    {i < shown ? <Check className="size-3" /> : i + 1}
                  </span>
                  {t(`steps.${step}`)}
                  {waiting > 0 && (
                    <span className="rounded-full bg-muted px-1.5 text-xs text-muted-foreground tabular-nums">
                      {waiting}
                    </span>
                  )}
                </button>
                {i < STEPS.length - 1 && <span aria-hidden className="h-px w-2 bg-border sm:w-5" />}
              </li>
            );
          })}
        </ol>
      )}
      {at.view === 'pages' && <PagesStep key={activeBrandId} {...shared} />}
      {at.view === 'questions' && (
        <QuestionsStep key={activeBrandId} {...shared} setId={at.setId} allowance={allowance} />
      )}
      {(at.view === 'answers' || at.view === 'sent') && (
        <AnswersStep
          key={`${activeBrandId}:${at.view}`}
          {...shared}
          setId={at.setId}
          sent={at.view === 'sent'}
        />
      )}
      {at.view === 'result' && (
        <ResultView
          key={`${activeBrandId}:${at.setId}`}
          {...shared}
          setId={at.setId}
          allowance={allowance}
        />
      )}
    </div>
  );
}
