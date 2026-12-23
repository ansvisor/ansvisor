import { supabaseAdmin } from '@/lib/supabase/admin';
import { permissionsOf, type BuiltInRole, type Permission } from '@/lib/permissions';

/**
 * A person's custom role's permissions (00670, #3649), for a caller that
 * writes with the service role and so has no row-level security behind it
 * (the MCP tools, an API key's REST routes). Null when the person holds no
 * custom role: their built-in role's rule is the whole answer, and nothing
 * more is read. An Admin holds every permission.
 *
 * The role is read in the person's own workspace only, and on their role (as
 * the database's has_permission()): a role of another workspace or base
 * means nothing. A read that fails throws, so a caller never goes on with
 * more than the person may do.
 *
 * Plain module (no 'use server').
 */
export async function customRolePermissionsOf(
  userId: string,
  organizationId: string | null,
  role: BuiltInRole | null,
): Promise<readonly Permission[] | null> {
  if (!role || role === 'admin' || !organizationId) return null;
  const { data: profile, error } = await supabaseAdmin
    .from('profiles')
    .select('custom_role_id')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw new Error(`Could not read the custom role: ${error.message}`);
  const customRoleId = (profile as { custom_role_id?: string | null } | null)?.custom_role_id;
  if (!customRoleId) return null;

  const { data: customRole, error: roleError } = await supabaseAdmin
    .from('custom_roles')
    .select('base_role, permissions')
    .eq('id', customRoleId)
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (roleError) throw new Error(`Could not read the custom role: ${roleError.message}`);
  // Gone, or not the person's workspace's: their built-in role's (as has_permission).
  return permissionsOf(role, customRole);
}

/**
 * Whether the person may do an Admin's `members` or `billing` work: an
 * Admin, or a Manager whose custom role (00670) holds it. These two widen the
 * built-in Manager, so nobody without a custom role but an Admin has them.
 * Throws when the custom role can't be read.
 */
export async function mayDoAdminWork(
  userId: string,
  organizationId: string | null | undefined,
  role: string | null | undefined,
  permission: 'members' | 'billing',
): Promise<boolean> {
  if (role === 'admin') return true;
  if (role !== 'manager' || !organizationId) return false;
  const permissions = await customRolePermissionsOf(userId, organizationId, role);
  return !!permissions?.includes(permission);
}
