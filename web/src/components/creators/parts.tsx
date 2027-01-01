'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { GOLD_BUTTON } from '@/components/ui/selected';
import type { CreatorRow } from '@/lib/actions/creators';
import { numberFormat } from '@/lib/number-format';
import { cn } from '@/lib/utils';

/** What the pages' parts do to a creator; each is absent for a person who only reads. */
export interface CreatorActions {
  follow: (creator: CreatorRow, followed: boolean) => void;
  change: (creator: CreatorRow, change: Partial<NonNullable<CreatorRow['follow']>>) => void;
  join: (account: CreatorRow | CreatorRow['joined'][number], to: string | null) => void;
}

export function CreatorFace({ label }: { label: string }) {
  const words = label.replace(/^(@|[ru]\/)/, '').split(/[\s._-]+/);
  return (
    <span
      aria-hidden
      className="flex size-9 shrink-0 items-center justify-center rounded-full border bg-muted text-xs font-semibold uppercase"
    >
      {words
        .map((word) => [...word][0] ?? '')
        .join('')
        .slice(0, 2)}
    </span>
  );
}

export function CreatorTag({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex max-w-full items-center rounded-full border px-2 py-0.5 text-xs text-muted-foreground">
      <span className="truncate">{children}</span>
    </span>
  );
}

/** Community, Question or Post; nothing for a person. */
export function KindTag({ kind }: { kind: CreatorRow['kind'] }) {
  const t = useTranslations('creators.kinds');
  return kind === 'person' ? null : <CreatorTag>{t(kind)}</CreatorTag>;
}

/** The change against the 30 days before; a dash where there is nothing to compare with. */
export function CreatorTrend({ trend }: { trend: CreatorRow['trend'] }) {
  const t = useTranslations('creators.table');
  const locale = useLocale();
  if (trend === null) return <span className="text-sm text-muted-foreground">—</span>;
  if (trend === 'new') return <CreatorTag>{t('new')}</CreatorTag>;
  if (trend === 0) return <span className="text-sm text-muted-foreground">{t('flat')}</span>;
  return (
    <span
      className={cn(
        'text-sm font-medium tabular-nums',
        trend > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400',
      )}
    >
      <span aria-hidden>
        {trend > 0 ? '▲' : '▼'} {numberFormat(locale).percent(Math.abs(trend))}
      </span>
      <span className="sr-only">{t(trend > 0 ? 'up' : 'down', { percent: Math.abs(trend) })}</span>
    </span>
  );
}

export function FollowButton({
  creator,
  onFollow,
}: {
  creator: CreatorRow;
  onFollow: CreatorActions['follow'];
}) {
  const t = useTranslations('creators');
  const on = creator.follow !== null;
  return (
    <Button
      size="sm"
      variant="outline"
      aria-pressed={on}
      aria-label={t(on ? 'unfollowName' : 'followName', { name: creator.label })}
      data-creator-follow={creator.key}
      className={cn(on && GOLD_BUTTON)}
      onClick={() => onFollow(creator, !on)}
    >
      <Star className={cn(on && 'fill-gold text-gold')} aria-hidden />
      {t(on ? 'followed' : 'follow')}
    </Button>
  );
}
