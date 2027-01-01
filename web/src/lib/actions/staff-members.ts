'use server';

import { revalidatePath } from 'next/cache';
import { recordActivity } from '@/lib/activity-log/record';
import { isChatStaff } from '@/lib/chat/staff';
import { readMemberEmails } from '@/lib/member-emails';
import { isUuid } from '@/lib/staff-accounts';
import { namesMember, type MemberRemovalResult } from '@/lib/staff-members';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/** The staff member; anyone else is told nothing is there. */
async function staffUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) throw new Error('Not found');
  return user;
}

/**
 * Takes a person out of an account from its staff page, whichever account it
 * is: they left the company, or someone else got into their login. At once
 * they see nothing of it; their API keys, connected apps and open invitations
 * end with it, and they can't come back unless invited (remove_account_member,
 * 00837). Their own login stays. Asks for their e-mail. Staff only
 * (STAFF_EMAILS, lib/chat/staff.ts): anyone else is told nothing is there.
 */
export async function removeAccountMember(
  organizationId: string,
  userId: string,
  confirm: string,
): Promise<MemberRemovalResult> {
  const user = await staffUser();
  if (!isUuid(organizationId) || !isUuid(userId)) return { ok: false, reason: 'invalid' };
  if (userId === user.id) return { ok: false, reason: 'self' };

  const { data: member, error } = await supabaseAdmin
    .from('profiles')
    .select('id, full_name')
    .eq('id', userId)
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!member) return { ok: false, reason: 'not_found' };
  const email = (await readMemberEmails([member.id])).get(member.id) ?? null;
  if (!namesMember(confirm, { id: member.id, name: member.full_name, email })) {
    return { ok: false, reason: 'mismatch' };
  }

  const { data: removed, error: removeError } = await supabaseAdmin.rpc('remove_account_member', {
    p_organization_id: organizationId,
    p_user_id: userId,
    p_staff_email: (user.email ?? '').trim().toLowerCase(),
  });
  if (removeError) throw new Error(removeError.message);
  if (!removed) return { ok: false, reason: 'not_found' };

  // The workspace's own log says it too: that Ansvisor did it, not which person.
  await recordActivity({
    organizationId,
    actorId: null,
    action: 'team.member_removed',
    target: { type: 'member', id: userId },
    details: { byAnsvisor: true },
  });
  revalidatePath(`/dashboard/admin/accounts/${organizationId}`);
  revalidatePath('/dashboard/admin/accounts');
  return { ok: true };
}

/**
 * Cancels an invitation nobody has accepted yet, from the account's staff
 * page: one sent to a wrong address, say. Its link stops working at once.
 * Answers false when it isn't waiting in that account any more. Staff only.
 */
export async function cancelAccountInvitation(
  organizationId: string,
  invitationId: string,
): Promise<boolean> {
  await staffUser();
  if (!isUuid(organizationId) || !isUuid(invitationId)) return false;
  const { data, error } = await supabaseAdmin
    .from('invitations')
    .update({ status: 'revoked' })
    .eq('id', invitationId)
    .eq('organization_id', organizationId)
    .eq('status', 'pending')
    .select('id')
    .maybeSingle();
  if (error) throw new Error(error.message);
  revalidatePath(`/dashboard/admin/accounts/${organizationId}`);
  if (!data) return false;
  await recordActivity({
    organizationId,
    actorId: null,
    action: 'team.invite_revoked',
    target: { type: 'invitation', id: invitationId },
    details: { byAnsvisor: true },
  });
  return true;
}
