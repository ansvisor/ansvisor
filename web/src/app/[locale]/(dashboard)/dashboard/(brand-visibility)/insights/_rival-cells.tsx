import { useTranslations } from 'next-intl';
import { AIProviderAvatar, resolveAIProvider } from '@/components/ai-provider-avatar';
import { BrandAvatar } from '@/components/brand-avatar';
import type { VisibilityRateTrendEntity } from '@/lib/actions/tracking';
import { cn } from '@/lib/utils';

/** The cells You vs. rivals' tables share: Visibility, Share of voice, Position and Chosen first. */

/** The trend's brand behind a row, for its logo or domain. */
export function rivalEntity(
  entities: readonly VisibilityRateTrendEntity[],
  row: { isOwnBrand: boolean; competitorId?: string },
): VisibilityRateTrendEntity | undefined {
  return entities.find((e) => (row.isOwnBrand ? e.isOwnBrand : e.key === row.competitorId));
}

/** A brand with its logo, yours marked. */
export function RivalName({
  row,
  entities,
}: {
  row: { name: string; isOwnBrand: boolean; competitorId?: string };
  entities: readonly VisibilityRateTrendEntity[];
}) {
  const t = useTranslations('insights.rivals');
  const entity = rivalEntity(entities, row);
  return (
    <span className="flex min-w-0 items-center gap-2">
      <BrandAvatar
        name={row.name}
        logoUrl={entity?.logoUrl ?? undefined}
        primaryDomain={entity?.domain ?? undefined}
        className="h-6 w-6 shrink-0 rounded-md border"
      />
      <span className={cn('truncate', row.isOwnBrand && 'font-semibold')}>{row.name}</span>
      {row.isOwnBrand && (
        <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-px text-[10px] font-semibold text-amber-800 dark:bg-amber-900/60 dark:text-amber-200">
          {t('you')}
        </span>
      )}
    </span>
  );
}

/** A platform column's head: its mark, its name, and a note such as Low sample. */
export function PlatformHead({ name, note }: { name: string; note?: string }) {
  return (
    <span className="flex flex-col items-center gap-1 text-center leading-tight">
      <AIProviderAvatar provider={resolveAIProvider(name)} plain className="h-4 w-4" />
      <span className="max-w-[5rem] whitespace-normal">{name}</span>
      {note && (
        <span className="rounded-full bg-muted px-1.5 py-px text-[10px] font-normal whitespace-nowrap">
          {note}
        </span>
      )}
    </span>
  );
}
