'use client';

import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { ArrowRight, Check, Loader2, X } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { sectionFor } from '@/lib/prompts-routes';

const hiddenKey = (brandId: string) => `ansvisor.firstPrompts.hidden.${brandId}`;

function readHidden(brandId: string): boolean {
  try {
    return window.localStorage.getItem(hiddenKey(brandId)) === '1';
  } catch {
    return false;
  }
}

/**
 * "8 of 25 picked" under a new brand's list (owner, 2026-12-27): how far
 * along its first prompts are, the platforms they're asked on once chosen,
 * and one button that picks the rest. Once they are all picked in this
 * visit, the way to their answers. Closed, it stays closed for the brand.
 */
export function FirstPromptsBar({
  brandId,
  picked,
  goal,
  platforms,
  busy,
  onPlatforms,
  onPickRest,
}: {
  brandId: string;
  picked: number;
  goal: number;
  /** Where they are asked, by name; empty until the first is picked here. */
  platforms: string[];
  busy: boolean;
  onPlatforms: () => void;
  /** Null when nothing is left to pick from. */
  onPickRest: (() => void) | null;
}) {
  const t = useTranslations('prompts.suggestions.firstPrompts');
  const format = useFormatter();
  const [hidden, setHidden] = useState(() => readHidden(brandId));
  // A brand that had them all before this visit isn't told again.
  const [startedBelow, setStartedBelow] = useState(picked < goal);
  if (!startedBelow && picked < goal) setStartedBelow(true);
  if (hidden || !startedBelow) return null;

  const done = picked >= goal;
  const shown = Math.min(picked, goal);
  return (
    <div data-slot="first-prompts" className="sticky bottom-3 z-20 pt-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border bg-card px-4 py-3 shadow-lg">
        <div className="min-w-48 flex-1">
          <p className="flex items-center gap-1.5 text-sm font-semibold tabular-nums" role="status">
            {done && (
              <Check className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden />
            )}
            {done ? t('done', { goal }) : t('picked', { picked: shown, goal })}
          </p>
          <div aria-hidden className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-emerald-600 transition-[width] duration-300 motion-reduce:transition-none dark:bg-emerald-500"
              style={{ width: `${goal > 0 ? (shown / goal) * 100 : 0}%` }}
            />
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">
            {done ? (
              t('doneHint')
            ) : platforms.length > 0 ? (
              <>
                {t('platforms', { platforms: format.list(platforms, { type: 'conjunction' }) })}{' '}
                <button
                  type="button"
                  onClick={onPlatforms}
                  className="rounded-sm text-foreground underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {t('change')}
                </button>
              </>
            ) : (
              t('hint')
            )}
          </p>
        </div>
        {done ? (
          <Button
            size="sm"
            nativeButton={false}
            render={<Link href={sectionFor('all', 'tracked').href} />}
          >
            {t('see')}
            <ArrowRight className="rtl:rotate-180" data-icon="inline-end" />
          </Button>
        ) : (
          onPickRest && (
            <Button size="sm" onClick={onPickRest} disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              {t('pickRest')}
            </Button>
          )
        )}
        <Button
          size="icon"
          variant="ghost"
          className="size-7 text-muted-foreground"
          aria-label={t('close')}
          onClick={() => {
            setHidden(true);
            try {
              window.localStorage.setItem(hiddenKey(brandId), '1');
            } catch {
              // Private mode: closed for this visit only.
            }
          }}
        >
          <X className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}
