'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { AnswerForm } from '@/lib/answer-forms';
import type { AnswerPlace } from '@/lib/answer-place';
import { languageName } from '@/lib/market-options';
import { cn } from '@/lib/utils';

const LABEL =
  'inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] leading-tight text-muted-foreground';

/**
 * How an answer names you, as small labels under its text: where your name
 * first appears, in which forms, and its
 * language when that isn't the prompt's. Nothing for what isn't known: a short
 * answer's place, a form without formatting, an answer saved before both.
 */
export function AnswerLabels({
  place,
  forms = [],
  language = null,
  className,
}: {
  place: AnswerPlace | null;
  forms?: AnswerForm[];
  /** The answer's language, when it is another than its prompt's. */
  language?: string | null;
  className?: string;
}) {
  const t = useTranslations('mentions.inAnswer');
  const locale = useLocale();
  if (!place && forms.length === 0 && !language) return null;
  return (
    <span data-slot="answer-labels" className={cn('flex flex-wrap gap-1', className)}>
      {place && <span className={LABEL}>{t(`place.${place}`)}</span>}
      {forms.map((form) => (
        <span key={form} className={LABEL}>
          {t(`form.${form}`)}
        </span>
      ))}
      {language && (
        <span
          className={cn(
            LABEL,
            'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-400/30 dark:bg-amber-950/40 dark:text-amber-300',
          )}
        >
          {t('answeredIn', { language: languageName(language, locale) })}
        </span>
      )}
    </span>
  );
}
