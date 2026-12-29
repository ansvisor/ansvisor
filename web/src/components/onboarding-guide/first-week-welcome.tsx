'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowRight } from 'lucide-react';
import { usePlanContext } from '@/components/providers/plan-provider';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useUserRole } from '@/hooks/use-user-role';
import { track } from '@/lib/analytics';
import { OPEN_KEYWORDS_EVENT, firstWeekSteps } from '@/lib/onboarding/first-week';
import { openWeekStep, setWeek, useWeekPlace } from '@/lib/onboarding/first-week-place';
import { WELCOME_PARAM } from '@/lib/onboarding/two-step-setup';
import { readUrlParam, writeUrlParams } from '@/lib/url-state';
import { markFirstWeekStep } from '@/lib/actions/first-week';

const PARTS = ['pick', 'read', 'act'] as const;

/**
 * Right after setup, over the brand's first list (owner, 2026-12-29): what
 * its first week holds, and one button that starts it. Closed, the bar over
 * the page still has the first step.
 */
export function FirstWeekWelcome({ brandId }: { brandId: string }) {
  const t = useTranslations('firstWeek.welcome');
  const { isCloud } = usePlanContext();
  const { canAdmin } = useUserRole();
  const [open, setOpen] = useState(() => readUrlParam(WELCOME_PARAM) === '1');
  const close = () => {
    setOpen(false);
    // Off the address too: opening the page again doesn't welcome twice.
    writeUrlParams({ [WELCOME_PARAM]: '' }, { [WELCOME_PARAM]: '' });
  };
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent data-slot="first-week-welcome" className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="pe-8 leading-snug">{t('title')}</DialogTitle>
          <DialogDescription>
            {t('body', { count: firstWeekSteps({ canAdmin, isCloud }).length })}
          </DialogDescription>
        </DialogHeader>
        <ol className="grid gap-2 text-sm sm:grid-cols-3">
          {PARTS.map((part) => (
            <li key={part} className="rounded-xl border p-3">
              <p className="text-xs text-muted-foreground">{t(`${part}.when`)}</p>
              <p className="mt-1 font-semibold">{t(`${part}.title`)}</p>
              <p className="mt-1 text-muted-foreground">{t(`${part}.body`)}</p>
            </li>
          ))}
        </ol>
        <DialogFooter className="items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">{t('after')}</p>
          <Button
            onClick={() => {
              close();
              track('first_week', { step: 'keywords', how: 'start' });
              openWeekStep(brandId, 'keywords');
              window.dispatchEvent(new Event(OPEN_KEYWORDS_EVENT));
            }}
          >
            {t('start')}
            <ArrowRight className="rtl:rotate-180" data-icon="inline-end" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * In the keywords' window, while it is the first week's step: the way on for
 * someone with no list, to the suggestions already written.
 */
export function NoKeywordList({ brandId, onLeave }: { brandId: string; onLeave: () => void }) {
  const t = useTranslations('firstWeek');
  const place = useWeekPlace(brandId);
  if (place.off || place.step !== 'keywords') return null;
  return (
    <button
      type="button"
      data-slot="no-keyword-list"
      className="w-fit rounded-sm text-start text-sm underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => {
        track('first_week', { step: 'keywords', how: 'skip' });
        void markFirstWeekStep(brandId, 'keywords', 'skipped').catch(() => undefined);
        setWeek(brandId, {
          step: 'suggestions',
          stop: 0,
          quiet: false,
          marked: [...place.marked, 'keywords'],
        });
        onLeave();
      }}
    >
      {t('noKeywordList')}
    </button>
  );
}
