'use server';

import { revalidatePath } from 'next/cache';
import { isChatStaff } from '@/lib/chat/staff';
import { isUuid } from '@/lib/staff-accounts';
import {
  parseAutomationSettings,
  sentimentOn,
  settingsFromStored,
  storedFromSettings,
} from '@/lib/staff-automation';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * Save a workspace's automatic jobs from Ansvisor staff's page for its
 * account (/dashboard/admin/accounts/[id], 00631, scale plan PR 6): each
 * job on or off, and its monthly cap. The server's nightly and periodic
 * jobs read them on their next run (server/src/lib/automation-jobs.js).
 *
 * Only the server writes the column (a trigger refuses it from an end
 * user's JWT), so this writes with the admin client, keyed by the
 * workspace's id from the page. Each change is logged with the workspace's
 * other staff changes (staff_account_changes).
 *
 * Staff only (STAFF_EMAILS, lib/chat/staff.ts): anyone else is told nothing
 * is there. A refusal comes back as a reason the card words; an error from
 * the database is thrown.
 */

export type AutomationSaveResult = { ok: true } | { ok: false; reason: 'invalid' | 'not_found' };

/** The staff member's e-mail; anyone else is told nothing is there. */
async function staffEmail(): Promise<string> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) throw new Error('Not found');
  return (user.email ?? '').trim().toLowerCase();
}

/** Saves the workspace's automatic jobs (every job, as the card sends them) and logs who did it. */
export async function saveAutomationSettings(
  organizationId: string,
  input: unknown,
): Promise<AutomationSaveResult> {
  const email = await staffEmail();
  const settings = parseAutomationSettings(input);
  if (!isUuid(organizationId) || !settings) return { ok: false, reason: 'invalid' };

  const { data: org, error } = await supabaseAdmin
    .from('organizations')
    .select('id, automation_settings')
    .eq('id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!org) return { ok: false, reason: 'not_found' };

  const { data: brands, error: brandsError } = await supabaseAdmin
    .from('brands')
    .select('sentiment_enabled')
    .eq('organization_id', org.id)
    .eq('is_demo', false);
  if (brandsError) throw new Error(brandsError.message);

  // Sentiment is each brand's (00622): turned here, it turns on every brand,
  // and a brand added later follows the setting (00777). Left as it was, a
  // brand set by itself on the Sentiment page stays so. The brands go first:
  // if the setting then fails to save, saving again finishes it.
  const stored = settingsFromStored(org.automation_settings);
  const wasOn = sentimentOn(stored, {
    total: (brands ?? []).length,
    off: (brands ?? []).filter((b) => b.sentiment_enabled === false).length,
  });
  if (settings.sentiment.enabled !== wasOn) {
    const { error: sentimentError } = await supabaseAdmin
      .from('brands')
      .update({ sentiment_enabled: settings.sentiment.enabled })
      .eq('organization_id', org.id)
      .eq('is_demo', false);
    if (sentimentError) throw new Error(sentimentError.message);
  }

  const before = storedFromSettings(stored);
  const after = storedFromSettings(settings);
  if (JSON.stringify(before) === JSON.stringify(after)) {
    revalidatePath(`/dashboard/admin/accounts/${org.id}`);
    return { ok: true };
  }

  const { error: updateError } = await supabaseAdmin
    .from('organizations')
    .update({ automation_settings: after })
    .eq('id', org.id);
  if (updateError) throw new Error(updateError.message);

  const { error: logError } = await supabaseAdmin.from('staff_account_changes').insert({
    organization_id: org.id,
    staff_email: email,
    action: 'automation_settings_changed',
    details: { before: { automation_settings: before }, after: { automation_settings: after } },
  });
  // The change stays; a failed log line is said in the server's log.
  if (logError) {
    console.error('[staff-automation] Could not log the change for account', org.id, logError);
  }

  revalidatePath(`/dashboard/admin/accounts/${org.id}`);
  return { ok: true };
}
