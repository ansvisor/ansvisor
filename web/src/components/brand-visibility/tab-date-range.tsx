'use client';

import { createPortal } from 'react-dom';
import {
  CustomRangeInputs,
  DateRangeFilter,
  type DateRangeFilterProps,
  type DateRangePreset,
} from '@/components/filters/date-range-filter';
import { useStaleRangeLabel } from '@/components/providers/brand-freshness-provider';
import { useBrandVisibilityShell } from './shell-context';

/**
 * A tab's date range (the redesign: every page has it at the right of its
 * tabs). In Visibility its buttons go on the tabs' row, before the tab's
 * icon actions, with no label above them (the group keeps it as its name)
 * and a thin divider after them; a custom range's From and To stay where the
 * tab draws this, in its filter row. Outside Visibility (a cited URL's page,
 * which shares the Citations filter bar) it is the DateRangeFilter it was.
 * Its 24h is the latest run's figures: for a brand whose figures are old
 * (lib/brand-freshness), it names their day instead ("Last data: Oct 8").
 */
export function TabDateRange<P extends string = DateRangePreset>(
  rangeProps: DateRangeFilterProps<P>,
) {
  const { dateRangeSlot } = useBrandVisibilityShell();
  const latestRunLabel = useStaleRangeLabel();
  const props = { latestRunLabel, ...rangeProps };
  if (dateRangeSlot === undefined) return <DateRangeFilter {...props} />;

  const { from, to, onFromChange, onToChange, ...buttons } = props;
  const custom = props.value === 'custom' && onFromChange && onToChange;
  return (
    <>
      {dateRangeSlot &&
        createPortal(
          <>
            <DateRangeFilter {...buttons} labelHidden />
            <span aria-hidden data-slot="date-range-divider" className="mx-1 h-5 w-px bg-border" />
          </>,
          dateRangeSlot,
        )}
      {custom && (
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
