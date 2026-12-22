'use client';

import { useTranslations } from 'next-intl';
import { DatePicker } from '@/components/ui/date-picker';
import { cn } from '@/lib/utils';
import { rangePresetShortLabel } from '@/lib/date-range-labels';
import type { DateRangePreset } from '@/config/date-presets';

/**
 * The one date range control (#713).
 *
 * Visibility and Citations carried byte-identical copies of this markup and
 * Prompts a third, divergent one — same concept, three shapes, three places.
 * Extracting it is what stops the next page from adding a fourth.
 *
 * Which presets a page offers stays the page's decision. Prompts deliberately
 * omits 24h and All: its table scores each prompt over the window, and a
 * single day yields one or two runs per prompt, so the column would read zero
 * for most rows (#686). Parity here means the same shape, label and position —
 * not pretending every page answers the same question.
 */

export { ALL_DATE_PRESETS, type DateRangePreset } from '@/config/date-presets';

export interface DateRangeFilterProps<P extends string = DateRangePreset> {
  value: P;
  onChange: (preset: P) => void;
  /** Presets this page offers, in display order. */
  presets: readonly P[];
  label?: string;
  /** Custom-range inputs render only when both the value and handlers are present. */
  from?: string;
  to?: string;
  onFromChange?: (value: string) => void;
  onToChange?: (value: string) => void;
  /** Every preset off, as on a page with no data to show yet (Ads). */
  disabled?: boolean;
  /**
   * No label above the buttons, the group still named by it: in a tab row,
   * whose height it would double (Ads).
   */
  labelHidden?: boolean;
  /** Each preset button's `data-action` id, for a page that names its controls (Ads). */
  action?: string;
  /**
   * The 24h preset's label in place of "24h", where it is the latest run's
   * figures and they are old (lib/brand-freshness): "Last data: Oct 8".
   */
  latestRunLabel?: string;
  className?: string;
}

/**
 * Renders as sibling blocks rather than one wrapper, so it drops into the
 * `flex flex-wrap items-end gap-3` filter bars the pages already use and the
 * custom-range inputs sit alongside the other filters instead of under them.
 */
export function DateRangeFilter<P extends string = DateRangePreset>({
  value,
  onChange,
  presets,
  label,
  from,
  to,
  onFromChange,
  onToChange,
  disabled = false,
  labelHidden = false,
  action,
  latestRunLabel,
  className,
}: DateRangeFilterProps<P>) {
  const t = useTranslations('common');
  const resolvedLabel = label ?? t('dateRange');
  const showCustom = value === 'custom' && onFromChange && onToChange;

  return (
    <>
      <div className={className}>
        {!labelHidden && (
          <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
            {resolvedLabel}
          </label>
        )}
        {/* h-8: as tall as the selects and buttons beside it, and the date inputs. */}
        <div
          className="flex h-8 rounded-md border overflow-hidden"
          role="group"
          aria-label={resolvedLabel}
        >
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => onChange(preset)}
              disabled={disabled}
              aria-pressed={value === preset}
              data-action={action}
              data-preset={preset}
              className={cn(
                'px-3 py-1.5 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-50',
                value === preset
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-card hover:bg-muted text-foreground',
              )}
            >
              {preset === '24h' && latestRunLabel
                ? latestRunLabel
                : rangePresetShortLabel(preset, t)}
            </button>
          ))}
        </div>
      </div>

      {showCustom && (
        <CustomRangeInputs
          from={from}
          to={to}
          onFromChange={onFromChange}
          onToChange={onToChange}
        />
      )}
    </>
  );
}

/**
 * A custom range's From and To, as sibling blocks: under DateRangeFilter's
 * buttons, or by themselves where the buttons sit elsewhere (Visibility's
 * tabs row, whose tab keeps the dates in its filter row).
 */
export function CustomRangeInputs({
  from,
  to,
  onFromChange,
  onToChange,
}: {
  from?: string;
  to?: string;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
}) {
  const t = useTranslations('common');
  return (
    <>
      <div>
        <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
          {t('from')}
        </label>
        <DatePicker
          aria-label={t('from')}
          value={from || null}
          onChange={(day) => onFromChange(day ?? '')}
          className="w-36"
        />
      </div>
      <div>
        <label className="mb-1.5 block text-xs font-medium text-muted-foreground">{t('to')}</label>
        <DatePicker
          aria-label={t('to')}
          value={to || null}
          onChange={(day) => onToChange(day ?? '')}
          className="w-36"
        />
      </div>
    </>
  );
}
