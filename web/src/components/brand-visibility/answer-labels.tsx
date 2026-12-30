'use client';

import { useTranslations } from 'next-intl';
import type { AnswerForm } from '@/lib/answer-forms';
import type { AnswerPlace } from '@/lib/answer-place';
import { cn } from '@/lib/utils';

const LABEL =
  'inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] leading-tight text-muted-foreground';

/**
 * How an answer names you, as small labels under its text: where your name
 * first appears, and in which forms. Nothing for what isn't known: a short
 * answer's place, a form without formatting, an answer saved before both.
 */
export function AnswerLabels({
  place,
  forms = [],
  className,
}: {
  place: AnswerPlace | null;
  forms?: AnswerForm[];
  className?: string;
}) {
  const t = useTranslations('mentions.inAnswer');
  if (!place && forms.length === 0) return null;
  return (
    <span data-slot="answer-labels" className={cn('flex flex-wrap gap-1', className)}>
      {place && <span className={LABEL}>{t(`place.${place}`)}</span>}
      {forms.map((form) => (
        <span key={form} className={LABEL}>
          {t(`form.${form}`)}
        </span>
      ))}
    </span>
  );
}
