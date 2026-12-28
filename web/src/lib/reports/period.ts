import { getDateRange } from '@/lib/date-range';
import { coveringDayWindow, type DayWindow } from '@/lib/insights-windows';

/**
 * A report's period in whole UTC days, as Overview counts them. Whole days
 * are answered from the daily rollups; a period that starts or ends inside a
 * day reads every answer in it, which a brand with thousands of prompts can't
 * finish within the database's time budget.
 */

/** The last 7, 30 or 90 days, today included: the same days Overview's presets cover. */
export function presetPeriod(
  preset: '7d' | '30d' | '90d',
  now: Date = new Date(),
): { dateFrom: string; dateTo: string } {
  const { days } = getDateRange(preset, { from: '', to: '' }, now);
  return {
    dateFrom: `${days?.dayFrom}T00:00:00.000Z`,
    dateTo: `${days?.dayTo}T23:59:59.999Z`,
  };
}

/**
 * The whole days a period touches, and its bounds at their edges, so every
 * section covers the same days. A bound that isn't a date or a time is
 * refused.
 */
export function wholeDayPeriod(
  dateFrom: string,
  dateTo: string,
): { dateFrom: string; dateTo: string; days: DayWindow } {
  const days = coveringDayWindow(dateFrom, dateTo);
  if (!days?.dayFrom || !days.dayTo) throw new Error('The report needs a period');
  return {
    dateFrom: `${days.dayFrom}T00:00:00.000Z`,
    dateTo: `${days.dayTo}T23:59:59.999Z`,
    days,
  };
}
