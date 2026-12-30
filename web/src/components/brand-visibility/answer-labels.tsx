'use client';

import { useTranslations } from 'next-intl';
import type { AnswerPlace } from '@/lib/answer-place';
import { cn } from '@/lib/utils';

const LABEL =
  'inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] leading-tight text-muted-foreground';

/**
 * How an answer names you, as small labels under its text: where your name
 * first appears. Nothing for a short answer or one saved before it was read.
 */
export function AnswerLabels({
  place,
  className,
}: {
  place: AnswerPlace | null;
  className?: string;
}) {
  const t = useTranslations('mentions.inAnswer');
  if (!place) return null;
  return (
    <span data-slot="answer-labels" className={cn('flex flex-wrap gap-1', className)}>
      <span className={LABEL}>{t(`place.${place}`)}</span>
    </span>
  );
}
