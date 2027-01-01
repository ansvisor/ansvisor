import { readMemberEmails } from '@/lib/member-emails';
import { isUuid } from '@/lib/staff-accounts';
import type { AccountMember, MemberRole, WaitingInvitation } from '@/lib/staff-members';
import { supabaseAdmin } from '@/lib/supabase/admin';

/** The people in an account, admins first. Service role: only after the page checked for staff. */
export async function loadAccountMembers(organizationId: string): Promise<AccountMember[]> {
  if (!isUuid(organizationId)) return [];
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id, full_name, role')
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  const emails = await readMemberEmails(rows.map((row) => row.id));
  return rows
    .map((row) => ({
      id: row.id,
      name: row.full_name ?? null,
      email: emails.get(row.id) ?? null,
      role: row.role as MemberRole,
    }))
    .sort((a, b) => Number(b.role === 'admin') - Number(a.role === 'admin'));
}

/** The account's invitations that can still be accepted, newest first. Service role, as above. */
export async function loadWaitingInvitations(
  organizationId: string,
  now: Date = new Date(),
): Promise<WaitingInvitation[]> {
  if (!isUuid(organizationId)) return [];
  const { data, error } = await supabaseAdmin
    .from('invitations')
    .select('id, email, role')
    .eq('organization_id', organizationId)
    .eq('status', 'pending')
    .gt('expires_at', now.toISOString())
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    id: row.id,
    email: row.email,
    role: row.role as MemberRole,
  }));
}
