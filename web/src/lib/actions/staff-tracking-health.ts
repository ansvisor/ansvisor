'use server';

import { revalidatePath } from 'next/cache';
import { isChatStaff } from '@/lib/chat/staff';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { MAX_BALANCE, MAX_DISK_GB, MAX_WARN_DAYS, parseRecipients } from '@/lib/tracking-health';

/**
 * The staff Tracking health page's settings (/dashboard/admin/tracking-health,
 * 00632): the scraping provider's balance after a top-up (it has no balance
 * API, so the credit left is estimated from it), the days of credit left that
 * e-mail staff, the database disk's size and who the alerts e-mail (00636). One row, written with the admin
 * client: the table is the service role's only. Staff only (STAFF_EMAILS,
 * lib/chat/staff.ts): anyone else is told nothing is there.
 */

export interface TrackingSettingsInput {
  /** The balance after the top-up; null leaves the balance as it is. */
  balance: number | null;
  warnDays: number;
  diskLimitGb: number;
  /** Who the alerts e-mail, as typed; undefined leaves the list as it is. */
  recipients?: string;
}

export type TrackingSettingsResult =
  | { ok: true }
  | { ok: false; reason: 'invalid' | 'invalidRecipients' | 'failed' };

const wholeIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

export async function saveTrackingSettings(
  input: TrackingSettingsInput,
): Promise<TrackingSettingsResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) throw new Error('Not found');

  const { balance, warnDays, diskLimitGb, recipients } = input ?? ({} as TrackingSettingsInput);
  const list =
    recipients === undefined
      ? undefined
      : typeof recipients === 'string'
        ? parseRecipients(recipients)
        : null;
  if (
    (balance !== null && !wholeIn(balance, 0, MAX_BALANCE)) ||
    !wholeIn(warnDays, 1, MAX_WARN_DAYS) ||
    !wholeIn(diskLimitGb, 1, MAX_DISK_GB)
  ) {
    return { ok: false, reason: 'invalid' };
  }
  if (list === null) return { ok: false, reason: 'invalidRecipients' };

  const now = new Date().toISOString();
  const { error } = await supabaseAdmin.from('tracking_alert_settings').upsert({
    id: true,
    warn_days: warnDays,
    disk_limit_gb: diskLimitGb,
    updated_at: now,
    ...(balance === null ? {} : { balance_after_top_up: balance, topped_up_at: now }),
    ...(list === undefined ? {} : { alert_recipients: list }),
  });
  if (error) {
    console.error('[staff-tracking-health] Could not save the settings', error.message);
    return { ok: false, reason: 'failed' };
  }
  revalidatePath('/dashboard/admin/tracking-health');
  return { ok: true };
}
