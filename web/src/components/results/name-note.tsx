'use client';

import { useTranslations } from 'next-intl';
import { InfoTip } from '@/components/settings/info-tip';
import { withoutBracketNote } from '@/lib/brand-aliases';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';
import type { NameNote as Note } from '@/types';

/** The brand's name as answers write it: "Acme (EU)" reads "Acme". */
export function useNotedBrandName(brandId: string): string | null {
  const name = useBrandStore((s) => s.brands.find((b) => b.id === brandId)?.name);
  return withoutBracketNote(name) || null;
}

/**
 * The quiet note on an answer whose brand name likely means another company,
 * a person or a place (#3533): why, and behind the (i) that it still counts
 * and what helps AI tell the brand apart. Nothing for the other answers.
 */
export function NameNote({
  brandId,
  note,
  className,
}: {
  brandId: string;
  note: Note | null | undefined;
  className?: string;
}) {
  const t = useTranslations('nameNote');
  const brand = useNotedBrandName(brandId);
  if (!note || !brand) return null;
  return (
    <p
      data-slot="name-note"
      className={cn(
        'rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground',
        className,
      )}
    >
      <span className="font-medium text-foreground">{t('title', { brand })}</span>{' '}
      <span className="break-words">
        {note.reason === 'site' ? t('site', { host: note.host ?? '' }) : t(note.reason)}
      </span>{' '}
      <InfoTip label={t('infoLabel')} text={t('info')} />
    </p>
  );
}
