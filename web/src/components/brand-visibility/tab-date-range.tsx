'use client';

import { createPortal } from 'react-dom';
import {
  CustomRangeInputs,
  DateRangeFilter,
  type DateRangeFilterProps,
  type DateRangePreset,
} from '@/components/filters/date-range-filter';
import { useBrandVisibilityShell } from './shell-context';

/**
 * A tab's date range (the redesign: every page has it at the right of its
 * tabs). In Visibility its buttons go on the tabs' row, before the tab's
 * icon actions, with no label above them (the group keeps it as its name)
 * and a thin divider after them; a custom range's From and To stay where the
 * tab draws this, in its filter row. Outside Visibility (a cited URL's page,
 * which shares the Citations filter bar) it is the DateRangeFilter it was.
 */
export function TabDateRange<P extends string = DateRangePreset>(props: DateRangeFilterProps<P>) {
  const { dateRangeSlot } = useBrandVisibilityShell();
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
