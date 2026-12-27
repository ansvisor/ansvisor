'use client';

import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { ArrowRight, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { setGuide } from '@/lib/onboarding/guide';
import { WELCOME_PARAM } from '@/lib/onboarding/two-step-setup';
import { readUrlParam, writeUrlParams } from '@/lib/url-state';

/**
 * A brand's first list of suggestions (owner, 2026-12-27): what is being
 * written while it is, over grey rows shaped like the list, and, right after
 * setup, one window saying what the list is and what picking from it does.
 */

/** Widths of the grey rows, so they read as questions of different lengths. */
const ROWS = ['w-2/3', 'w-3/5', 'w-1/2', 'w-3/5', 'w-2/5'];

export function FirstListWriting() {
  const t = useTranslations('prompts.suggestions');
  return (
    <div data-slot="first-list-writing" role="status">
      <div className="flex flex-col items-center px-4 py-8 text-center">
        <Loader2 className="mb-3 size-6 animate-spin text-amber-600 dark:text-amber-500" />
        <p className="text-base font-semibold">{t('firstListTitle')}</p>
        <p className="mt-1 max-w-md text-sm text-balance text-muted-foreground">
          {t('firstListBody')}
        </p>
      </div>
      <div aria-hidden className="space-y-2">
        {ROWS.map((width, i) => (
          <div key={i} className="flex items-center gap-3 rounded-lg border p-3">
            <span className="size-6 shrink-0 rounded-md bg-muted" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className={`h-2.5 animate-pulse rounded-full bg-muted ${width}`} />
              <div className="h-2.5 w-1/4 animate-pulse rounded-full bg-muted" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The welcome after setup, once the list is there. `count`: the questions
 * listed; `room`: how many the plan can still track, null for no limit;
 * `platforms`: where they are asked, by name. "Show me" starts the guide.
 */
export function FirstListWelcome({
  brandId,
  count,
  room,
  platforms,
}: {
  brandId: string;
  count: number;
  room: number | null;
  platforms: string[];
}) {
  const t = useTranslations('prompts.suggestions.welcome');
  const format = useFormatter();
  const [open, setOpen] = useState(() => readUrlParam(WELCOME_PARAM) === '1');
  const close = () => {
    setOpen(false);
    // Off the address too: opening the page again doesn't welcome twice.
    writeUrlParams({ [WELCOME_PARAM]: '' }, { [WELCOME_PARAM]: '' });
  };
  const steps = [
    t('step1'),
    platforms.length > 0
      ? t('step2', { platforms: format.list(platforms, { type: 'conjunction' }) })
      : t('step2Any'),
    t('step3'),
  ];
  return (
    <Dialog open={open && count > 0} onOpenChange={(next) => !next && close()}>
      <DialogContent data-slot="first-list-welcome">
        <DialogHeader>
          <DialogTitle className="pe-8 leading-snug">{t('title', { count })}</DialogTitle>
          <DialogDescription>
            {room === null ? t('bodyNoLimit') : t('body', { max: room })}
          </DialogDescription>
        </DialogHeader>
        <ol className="space-y-3 text-sm">
          {steps.map((step, i) => (
            <li key={i} className="flex items-start gap-2.5">
              <span
                aria-hidden
                className="flex size-5 shrink-0 items-center justify-center rounded-full bg-amber-100 text-[11px] font-semibold text-amber-900 dark:bg-amber-950/60 dark:text-amber-200"
              >
                {i + 1}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            {t('lookAround')}
          </Button>
          <Button
            onClick={() => {
              close();
              setGuide(brandId, { step: 'find', off: false });
            }}
          >
            {t('showMe')}
            <ArrowRight data-icon="inline-end" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
