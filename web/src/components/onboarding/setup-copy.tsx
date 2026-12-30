'use client';

import { useId } from 'react';
import { Loader2 } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { SearchSelect } from '@/components/dashboard/search-select';
import { InfoTip } from '@/components/settings/info-tip';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { regionLabel } from '@/lib/region';
import {
  SETUP_COPY_PROMPTS_MAX,
  SETUP_PARTS,
  type BrandSetup,
  type SetupPart,
  type SetupParts,
} from '@/lib/setup-copy';
import { cn } from '@/lib/utils';

/** The picker's "start from nothing" choice. */
const NONE = 'none';

/** Whether the old brand has anything of a part to copy. */
export function hasPart(setup: BrandSetup, part: SetupPart): boolean {
  switch (part) {
    case 'topics':
      return setup.topics.length > 0;
    case 'competitors':
      return setup.competitors.length > 0;
    case 'markets':
      return setup.platforms.length > 0 || setup.models.length > 0;
    case 'prompts':
      return setup.prompts.length > 0;
    case 'rules':
      return setup.rules > 0;
    case 'alerts':
      return setup.alerts;
    case 'columns':
      return setup.columns;
  }
}

/**
 * Add Brand's "Copy the setup of" (#4239): one of the brands the person can
 * see, then what to take from it, each part with how much there is. The
 * steps that follow open filled in, to look over before they are saved.
 */
export function SetupCopyBox({
  brands,
  sourceId,
  setup,
  loading,
  failed,
  parts,
  onPick,
  onPartsChange,
}: {
  brands: { id: string; name: string }[];
  sourceId: string | null;
  /** The picked brand's setup; null until read. */
  setup: BrandSetup | null;
  loading: boolean;
  failed: boolean;
  parts: SetupParts;
  onPick: (brandId: string | null) => void;
  onPartsChange: (parts: SetupParts) => void;
}) {
  const t = useTranslations('brands.new.copy');
  const id = useId();
  const amount = (part: SetupPart) => {
    if (!setup) return '';
    switch (part) {
      case 'topics':
        return t('amount.topics', { count: setup.topics.length });
      case 'competitors':
        return t('amount.competitors', { count: setup.competitors.length });
      case 'markets':
        return t('amount.markets', {
          platforms: setup.platforms.length + setup.models.length,
          countries: Math.max(1, setup.regions.length),
        });
      case 'rules':
        return t('amount.rules', { count: setup.rules });
      case 'prompts':
        return t('amount.prompts', { count: setup.promptTotal });
      default:
        return hasPart(setup, part) ? '' : t('amount.none');
    }
  };
  const tip = (part: SetupPart) =>
    part === 'markets'
      ? t('marketsTip')
      : part === 'rules'
        ? t('rulesTip')
        : part === 'prompts'
          ? setup && setup.promptTotal > SETUP_COPY_PROMPTS_MAX
            ? t('promptsMaxTip', { count: SETUP_COPY_PROMPTS_MAX })
            : t('promptsTip')
          : null;
  return (
    <div data-slot="setup-copy" className="space-y-3 rounded-xl border bg-card p-4">
      <div className="space-y-2">
        <div className="flex items-center gap-1.5">
          <Label htmlFor={`${id}-brand`}>
            {t.rich('label', {
              optional: (chunks) => (
                <span className="font-normal text-muted-foreground">{chunks}</span>
              ),
            })}
          </Label>
          <InfoTip label={t('about')} text={t('tip')} />
        </div>
        <SearchSelect
          id={`${id}-brand`}
          options={[
            { value: NONE, label: t('none'), search: t('none') },
            ...brands.map((brand) => ({ value: brand.id, label: brand.name, search: brand.name })),
          ]}
          value={sourceId ?? NONE}
          onChange={(value) => onPick(value === NONE ? null : value)}
          searchPlaceholder={t('search')}
          emptyText={t('noBrand')}
          aria-label={t('about')}
        />
      </div>
      {loading && (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          {t('loading')}
        </p>
      )}
      {failed && (
        <p role="alert" className="text-sm text-amber-700 dark:text-amber-400">
          {t('failed')}
        </p>
      )}
      {setup && (
        <ul aria-label={t('what')} className="space-y-0.5">
          {SETUP_PARTS.map((part) => {
            const has = hasPart(setup, part);
            const about = tip(part);
            return (
              <li
                key={part}
                className={cn(
                  'flex items-center gap-2.5 px-1 py-1.5 text-sm',
                  part === 'prompts' && 'mt-1 border-t pt-3',
                  !has && 'text-muted-foreground',
                )}
              >
                <Checkbox
                  id={`${id}-${part}`}
                  checked={has && parts[part]}
                  disabled={!has}
                  onCheckedChange={(on) => onPartsChange({ ...parts, [part]: on === true })}
                />
                <label htmlFor={`${id}-${part}`} className="min-w-0">
                  {t(`part.${part}`)}
                </label>
                {about && <InfoTip label={t(`part.${part}`)} text={about} />}
                <span className="ms-auto shrink-0 text-xs text-muted-foreground">
                  {amount(part)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** A copied text whose brand name was replaced: what it said before. */
export function CopiedFrom({ was }: { was: string }) {
  const t = useTranslations('brands.new.copy');
  return (
    <span data-slot="copied-from" className="block text-xs text-muted-foreground">
      {t('was', { text: was })}
    </span>
  );
}

/** Where the new prompts are tracked, as copied: said before they are saved. */
export function CopiedMarkets({ setup, regions }: { setup: BrandSetup; regions: string[] }) {
  const t = useTranslations('brands.new.copy');
  const format = useFormatter();
  const locale = useLocale();
  return (
    <p data-slot="copied-markets" className="text-sm text-muted-foreground">
      {t('alsoMarkets', {
        platforms: setup.platforms.length + setup.models.length,
        countries: format.list(regions.map((region) => regionLabel(region, locale))),
      })}
    </p>
  );
}

/**
 * On the last step, what is copied with no step of its own: the rules, alerts
 * and columns written when the setup is finished, each of which can still be
 * left out.
 */
export function SetupCopySummary({
  setup,
  parts,
  onPartsChange,
}: {
  setup: BrandSetup;
  parts: SetupParts;
  onPartsChange: (parts: SetupParts) => void;
}) {
  const t = useTranslations('brands.new.copy');
  const id = useId();
  const later = (['rules', 'alerts', 'columns'] as const).filter((part) => hasPart(setup, part));
  if (later.length === 0) return null;
  return (
    <section data-slot="setup-copy-summary" className="space-y-2 rounded-lg border bg-card p-4">
      <h2 className="text-sm font-medium">{t('alsoTitle', { brand: setup.name })}</h2>
      <ul className="space-y-1.5">
        {later.map((part) => (
          <li key={part} className="flex items-center gap-2.5 text-sm">
            <Checkbox
              id={`${id}-${part}`}
              checked={parts[part]}
              onCheckedChange={(on) => onPartsChange({ ...parts, [part]: on === true })}
            />
            <label htmlFor={`${id}-${part}`}>{t(`part.${part}`)}</label>
            {part === 'rules' && (
              <span className="ms-auto text-xs text-muted-foreground">
                {t('amount.rules', { count: setup.rules })}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
