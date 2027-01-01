'use server';

import { randomBytes } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { HAND_OVER_DAYS, handOverOf } from '@/lib/hand-over';
import { isChatStaff } from '@/lib/chat/staff';
import { emailInvitation, inviteEmailRedirect } from '@/lib/invite-send';
import { insertOrganization } from '@/lib/organization-insert';
import { readMemberEmails } from '@/lib/member-emails';
import { isUuid, searchAccounts } from '@/lib/staff-accounts';
import {
  accountNameOf,
  inviteEmailOf,
  refusalOf,
  type BrandMoveRefusal,
  type BrandMoveResult,
  type BrandMoveTarget,
  type MoveAnswer,
} from '@/lib/staff-brand-move';
import { mayInviteAdmin, type MemberRole } from '@/lib/staff-members';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * Handing a brand over from its account's page (/dashboard/admin/accounts/[id],
 * 00830): the brand and its data move to the customer's own account, new or
 * existing, and its people never enter ours. The account's first person is
 * then invited as its admin.
 *
 * The brand arrives paused, every prompt off. A new account starts stopped by
 * staff (as stopAccount leaves one), so nothing costs until staff open it.
 *
 * Staff only (STAFF_EMAILS, lib/chat/staff.ts): anyone else is told nothing
 * is there. A refusal comes back as a reason the page words; an error from
 * the database is thrown.
 */

/** The staff member; anyone else is told nothing is there. */
async function staffPerson(): Promise<{ id: string; email: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) throw new Error('Not found');
  return { id: user.id, email: (user.email ?? '').trim().toLowerCase() };
}

const refuse = (reason: BrandMoveRefusal): { ok: false; reason: BrandMoveRefusal } => ({
  ok: false,
  reason,
});

/** The one account a name, e-mail, id or Stripe id finds; null for none or several. */
export async function findAccountToMoveTo(
  query: string,
): Promise<{ id: string; name: string; ownerEmail: string | null } | null> {
  await staffPerson();
  const found = await searchAccounts(typeof query === 'string' ? query : '');
  if (found.length !== 1) return null;
  const [account] = found;
  return { id: account.id, name: account.name, ownerEmail: account.ownerEmail };
}

/**
 * Moves the account's brand to another account. Asks for the brand's name.
 * Moving it back to the account it came from puts that account's own notes
 * and access back.
 */
export async function moveBrand(
  organizationId: string,
  brandId: string,
  target: BrandMoveTarget,
  confirmName: string,
): Promise<BrandMoveResult> {
  const staff = await staffPerson();
  if (!isUuid(organizationId) || !isUuid(brandId)) return refuse('invalid');
  const isNew = target?.kind === 'new';
  const newName = isNew ? accountNameOf(target.name) : null;
  if (isNew ? !newName : target?.kind !== 'existing' || !isUuid(target.organizationId)) {
    return refuse('invalid');
  }

  // The account's own brand, never another account's.
  const { data: brand, error } = await supabaseAdmin
    .from('brands')
    .select('id, name')
    .eq('id', brandId)
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!brand) return refuse('not_found');
  if (typeof confirmName !== 'string' || confirmName.trim() !== brand.name.trim()) {
    return refuse('name_mismatch');
  }

  let toId: string;
  if (target.kind === 'new') {
    toId = await insertOrganization(supabaseAdmin, newName as string);
    const { error: openError } = await supabaseAdmin
      .from('organizations')
      .update({
        plan: 'enterprise',
        subscription_status: 'canceled',
        staff_stopped_at: new Date().toISOString(),
        staff_stopped_status: 'active',
        // Its people read everything until staff open more (lib/staff-account-access.ts).
        plan_overrides: {
          handOver: { access: 'read_only', days: HAND_OVER_DAYS, opened: null, until: null },
        },
      })
      .eq('id', toId);
    if (openError) {
      await dropNewAccount(toId);
      throw new Error(openError.message);
    }
  } else {
    toId = target.organizationId;
  }

  const { data, error: moveError } = await supabaseAdmin.rpc('move_brand_to_organization', {
    p_brand_id: brand.id,
    p_from_organization_id: organizationId,
    p_to_organization_id: toId,
    p_staff_email: staff.email,
    p_pause: true,
  });
  const answer = data as unknown as MoveAnswer | null;
  if (moveError || !answer?.ok) {
    // Nothing moved: the account made for it goes too.
    if (target.kind === 'new') await dropNewAccount(toId);
    if (moveError) throw new Error(moveError.message);
    return refuse(refusalOf(answer ?? { ok: false }));
  }

  for (const id of [organizationId, toId]) revalidatePath(`/dashboard/admin/accounts/${id}`);
  revalidatePath('/dashboard/admin/accounts');
  revalidatePath('/dashboard');
  return { ok: true, organizationId: toId, returned: answer.returned === true };
}

/** Removes the account made for a move that didn't happen: it is empty. */
async function dropNewAccount(id: string) {
  const { error } = await supabaseAdmin.from('organizations').delete().eq('id', id);
  if (error) console.error('[staff-brand-move] An unused new account was left', id, error);
}

/**
 * Invites an admin: the first person of an account that has nobody yet, a new
 * one where no admin is left, or one more in an account a brand was handed
 * over to (mayInviteAdmin). Any other customer invites their own people. Sent
 * again to the same address, a waiting invitation is replaced. `inviteLink`
 * is for staff to pass on when no e-mail went out.
 */
export async function inviteAccountAdmin(
  organizationId: string,
  rawEmail: string,
): Promise<
  { ok: true; emailSent: boolean; inviteLink: string } | { ok: false; reason: BrandMoveRefusal }
> {
  const staff = await staffPerson();
  if (!isUuid(organizationId)) return refuse('invalid');
  const email = inviteEmailOf(rawEmail);
  if (!email) return refuse('invalid_email');

  const { data: org, error: orgError } = await supabaseAdmin
    .from('organizations')
    .select('id, plan_overrides')
    .eq('id', organizationId)
    .maybeSingle();
  if (orgError) throw new Error(orgError.message);
  if (!org) return refuse('account_not_found');

  const { data: people, error: peopleError } = await supabaseAdmin
    .from('profiles')
    .select('id, role')
    .eq('organization_id', organizationId);
  if (peopleError) throw new Error(peopleError.message);
  const members = (people ?? []).map(({ id, role }) => ({ id, role: role as MemberRole }));
  if (!mayInviteAdmin(members, handOverOf(org.plan_overrides) !== null)) {
    return refuse('has_members');
  }
  const emails = await readMemberEmails(members.map(({ id }) => id));
  if ([...emails.values()].some((known) => known.trim().toLowerCase() === email)) {
    return refuse('already_member');
  }

  // Only the newest invitation opens an account with nobody in it. With
  // people in it, theirs stay: just the one to this address is replaced.
  const waiting = supabaseAdmin
    .from('invitations')
    .update({ status: 'revoked' })
    .eq('organization_id', organizationId)
    .eq('status', 'pending');
  const { error: revokeError } = await (members.length > 0 ? waiting.eq('email', email) : waiting);
  if (revokeError) throw new Error(revokeError.message);

  const token = randomBytes(32).toString('hex');
  const { data: invitation, error } = await supabaseAdmin
    .from('invitations')
    .insert({
      organization_id: organizationId,
      email,
      role: 'admin',
      token,
      invited_by: staff.id,
      brand_scope: 'all',
      brand_ids: [],
    })
    .select('id')
    .single();
  if (error) {
    if (error.code === '23505') return refuse('already_invited');
    throw new Error(error.message);
  }

  const { error: logError } = await supabaseAdmin.from('staff_account_changes').insert({
    organization_id: organizationId,
    staff_email: staff.email,
    action: 'member_invited',
    details: { before: {}, after: { role: 'admin' } },
  });
  // The invitation stays; a failed log line is said in the server's log.
  if (logError) console.error('[staff-brand-move] Could not log the invitation', logError);

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
  const emailSent = await emailInvitation(
    invitation.id as string,
    email,
    inviteEmailRedirect(appUrl, token),
    token,
    organizationId,
  );
  revalidatePath(`/dashboard/admin/accounts/${organizationId}`);
  return { ok: true, emailSent, inviteLink: `${appUrl}/invite/${token}` };
}
