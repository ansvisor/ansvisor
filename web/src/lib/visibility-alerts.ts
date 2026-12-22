/**
 * Visibility score alerts (00607, Settings › Notifications): a brand's alert
 * line, a Visibility score out of 100 set by an Admin or a Manager. Once a
 * day the server works out the brand's score over the last seven days, as
 * Portfolio and Visibility show it, and e-mails the brand's people once when
 * it falls below the line (server lib/notifications/visibility-threshold.js).
 * The rules the card and its server actions share.
 */

export const THRESHOLD_MIN = 1;
export const THRESHOLD_MAX = 100;

export interface VisibilityAlert {
  brandId: string;
  brandName: string;
  /** The line; null: no alert for the brand. */
  threshold: number | null;
  /** When the e-mail for the current fall went; null: armed. */
  alertedAt: string | null;
  /** The daily check's latest score; null with no answers in the week, or before the first check. */
  lastScore: number | null;
  /** When the daily check last ran for the brand; null before the first. */
  checkedAt: string | null;
}

/**
 * A line as typed: a whole number from 1 to 100. Empty (or null) clears it
 * and gives null; anything else is invalid and gives undefined.
 */
export function parseThreshold(value: unknown): number | null | undefined {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (text === '') return null;
  if (!/^\d{1,3}$/.test(text)) return undefined;
  const line = Number(text);
  return line >= THRESHOLD_MIN && line <= THRESHOLD_MAX ? line : undefined;
}

export type VisibilityAlertStatus =
  | 'none'
  | 'pending'
  | 'noAnswers'
  | 'above'
  | 'below'
  | 'alerted';

/**
 * What the card says under a brand's line: none set; the first check still
 * to come; no answers in the week; the score at the line or above; below it
 * with the e-mail still to go at the next check (a line just set or
 * changed); or the e-mail sent, waiting for the score to come back.
 */
export function alertStatus(
  alert: Pick<VisibilityAlert, 'threshold' | 'alertedAt' | 'lastScore' | 'checkedAt'>,
): VisibilityAlertStatus {
  if (alert.threshold === null) return 'none';
  if (alert.alertedAt) return 'alerted';
  if (!alert.checkedAt) return 'pending';
  if (alert.lastScore === null) return 'noAnswers';
  return alert.lastScore < alert.threshold ? 'below' : 'above';
}
