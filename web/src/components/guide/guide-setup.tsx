'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { GuideListState, GuideListStep } from '@/lib/guide-setup';
import { cn } from '@/lib/utils';

/**
 * A list of the Guide to set up ("Recommended setup", "For your team"): each
 * step with what it gains and one button. The steps show at once; which are
 * done is read after, in the tick's own place, so nothing moves.
 */
export function GuideSetup<Key extends string>({
  brandId,
  steps,
  progress,
  read: readState,
  lockedLabel,
}: {
  brandId: string;
  steps: GuideListStep<Key>[];
  /** How many are done: a full key of the messages. */
  progress: string;
  /** Which are done: a server action, the same one each time. */
  read: (brandId: string) => Promise<GuideListState<Key> | null>;
  lockedLabel: string;
}) {
  const tAll = useTranslations();
  const t = useTranslations('guide.setup');
  const [read, setRead] = useState<{ brandId: string; state: GuideListState<Key> } | null>(null);
  useEffect(() => {
    let left = false;
    readState(brandId)
      .then((state) => {
        if (!left && state) setRead({ brandId, state });
      })
      .catch((error) => console.error('[guide] could not read the setup:', error));
    return () => {
      left = true;
    };
  }, [brandId, readState]);

  const state = read?.brandId === brandId ? read.state : null;
  const isDone = (step: GuideListStep<Key>) => state?.done.includes(step.key) ?? false;
  const isLocked = (step: GuideListStep<Key>) =>
    !isDone(step) && (state?.locked.includes(step.key) ?? false);
  const counted = steps.filter((step) => !isLocked(step));

  return (
    <div className="mt-5">
      <p
        className="min-h-5 text-sm font-medium"
        aria-live="polite"
        data-slot="guide-setup-progress"
      >
        {state && tAll(progress, { done: counted.filter(isDone).length, total: counted.length })}
      </p>
      <ul className="mt-2 divide-y border-t" data-slot="guide-setup">
        {steps.map((step) => {
          const done = isDone(step);
          return (
            <li key={step.key} data-guide-setup={step.key} className="flex items-start gap-3 py-3">
              <span
                aria-hidden
                className={cn(
                  'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border',
                  done &&
                    'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-emerald-950',
                )}
              >
                {done && <Check className="h-3 w-3" strokeWidth={3} />}
              </span>
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-medium">{tAll(step.label)}</p>
                <p className="text-muted-foreground">{tAll(step.gain)}</p>
              </div>
              {done ? (
                <Link
                  href={step.href}
                  className="shrink-0 rounded-sm py-1 text-sm text-muted-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {t('done')}
                  <span className="sr-only">: {tAll(step.label)}</span>
                </Link>
              ) : isLocked(step) ? (
                <Badge variant="outline" className="mt-0.5 shrink-0">
                  {lockedLabel}
                </Badge>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  className="shrink-0"
                  nativeButton={false}
                  render={<Link href={step.href} />}
                >
                  {t(`actions.${step.action}`)}
                  <span className="sr-only">: {tAll(step.label)}</span>
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
