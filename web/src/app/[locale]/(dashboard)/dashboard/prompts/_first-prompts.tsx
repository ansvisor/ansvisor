'use client';

import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { ArrowRight, Check, ListPlus, Loader2, X } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { useFirstAnswers } from '@/hooks/use-first-answers';
import { sectionFor } from '@/lib/prompts-routes';

const hiddenKey = (brandId: string) => `ansvisor.firstPrompts.hidden.${brandId}`;

function readHidden(brandId: string): boolean {
  try {
    return window.localStorage.getItem(hiddenKey(brandId)) === '1';
  } catch {
    return false;
  }
}

/** Over a new brand's list: someone who already has their prompts can add those instead. */
export function OwnListStrip({ goal, onAdd }: { goal: number; onAdd: () => void }) {
  const t = useTranslations('prompts.suggestions.firstPrompts.list');
  return (
    <div
      data-slot="own-list"
      className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-dashed border-gold bg-gold/10 px-4 py-3"
    >
      <div className="min-w-48 flex-1 text-sm">
        <p className="font-medium">{t('title')}</p>
        <p className="text-muted-foreground">{t('hint', { goal })}</p>
      </div>
      <Button size="sm" variant="outline" onClick={onAdd}>
        <ListPlus aria-hidden />
        {t('add')}
      </Button>
    </div>
  );
}

/**
 * "8 of 25 picked" under a new brand's list (owner, 2026-12-27): how far
 * along its first prompts are, the platforms they're asked on once chosen,
 * and one button that picks the rest. Once they are all picked, how many AI
 * has answered, and the way to Tracked only when their results are in: before
 * that there is nothing to see there. Closed, it stays closed for the brand.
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
  const done = picked >= goal;
  const answers = useFirstAnswers(brandId, done && !hidden);
  const ready = done && (answers?.ready ?? false);
  // A brand whose results were in before this visit isn't told again.
  const [news, setNews] = useState(!done);
  if (!news && (!done || (answers && !answers.ready))) setNews(true);
  if (hidden || !news) return null;

  const shown = done ? (answers?.answered ?? 0) : Math.min(picked, goal);
  const total = done ? (answers?.prompts ?? goal) : goal;
  return (
    <div data-slot="first-prompts" className="sticky bottom-3 z-20 pt-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border bg-card px-4 py-3 shadow-lg">
        <div className="min-w-48 flex-1">
          <p className="flex items-center gap-1.5 text-sm font-semibold tabular-nums" role="status">
            {ready && (
              <Check className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden />
            )}
            {ready ? t('ready') : done ? t('done', { goal }) : t('picked', { picked: shown, goal })}
          </p>
          <div aria-hidden className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-emerald-600 transition-[width] duration-300 motion-reduce:transition-none dark:bg-emerald-500"
              style={{ width: `${ready ? 100 : total > 0 ? (shown / total) * 100 : 0}%` }}
            />
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">
            {ready ? (
              t('readyHint')
            ) : done ? (
              t('doneHint', { answered: shown, total })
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
        {ready ? (
          <Button
            size="sm"
            nativeButton={false}
            render={<Link href={sectionFor('all', 'tracked').href} />}
          >
            {t('see')}
            <ArrowRight className="rtl:rotate-180" data-icon="inline-end" />
          </Button>
        ) : (
          !done &&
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
