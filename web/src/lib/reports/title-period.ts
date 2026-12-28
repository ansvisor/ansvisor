import { formatMonthDay, getFormatLocale } from '@/lib/format';

/**
 * A report's title and period as the Reports list shows them (the owner's
 * mockup, 2026-11-30). Titles made before UX audit RP-12 end in their
 * period, "Acme — Weekly Visibility Summary (2026-08-14 → 2026-08-21)": the
 * list leaves it out, since its Period column says it. Only what is shown
 * changes; the stored title stays as it is. A title that is nothing but a
 * period keeps it.
 */
const TRAILING_PERIOD =
  /\s*\(\s*\d{4}-\d{2}-\d{2}\s*(?:→|->|–|—|-|to)\s*\d{4}-\d{2}-\d{2}\s*\)\s*$/u;

export function titleWithoutPeriod(title: string): string {
  return title.replace(TRAILING_PERIOD, '').trim() || title;
}

/**
 * A bound of a report's period as its day: "Dec 28, 2026". Periods are whole
 * UTC days, so it is the UTC day wherever it is read: the last day's end is
 * already the next day east of London.
 */
export function reportDay(iso: string, locale: string = getFormatLocale()): string {
  return new Date(iso).toLocaleDateString(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * The Period column: "Aug 14 — Aug 21, 2026", the year once when both days
 * share it, else on each ("Dec 28, 2025 — Jan 4, 2026"). In the interface
 * language, as lib/format's dates are.
 */
export function reportPeriod(dateFrom: string, dateTo: string, locale?: string): string {
  const sameYear = new Date(dateFrom).getUTCFullYear() === new Date(dateTo).getUTCFullYear();
  const from = sameYear ? formatMonthDay(dateFrom, 'UTC', locale) : reportDay(dateFrom, locale);
  return `${from} — ${reportDay(dateTo, locale)}`;
}
