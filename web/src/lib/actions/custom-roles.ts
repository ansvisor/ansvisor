'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { hasFeature } from '@/config/plans';
import { assertWritable } from '@/lib/subscription-guard';
import { recordActivity } from '@/lib/activity-log/record';
import {
  customRolePermissions,
  isCustomRoleBase,
  MAX_CUSTOM_ROLES,
  type CustomRoleBase,
  type Permission,
} from '@/lib/permissions';

/**
 * Custom roles (00670, #3649), as Settings › Team & access › Roles &
 * permissions shows and changes them. A custom role is built on Manager or
 * Analyst and holds some of what its base may do; people hold one through
 * Members (updateMemberRole). Only Admins make, change or delete one, on a
 * plan with custom roles (Enterprise, the agency plans, self-hosted); the
 * table is written with the service role, keyed by the Admin's workspace.
 */

export interface CustomRole {
  id: string;
  name: string;
  description: string | null;
  baseRole: CustomRoleBase;
  permissions: Permission[];
  /** How many people hold it now. */
  members: number;
}

export interface CustomRolesView {
  roles: CustomRole[];
  /** The workspace's plan has custom roles. */
  available: boolean;
  /** The caller is an Admin: they make, change and delete roles. */
  canManage: boolean;
}

/** A refusal's stable code, for the browser to say it in the person's language. */
export type CustomRoleErrorCode = 'invalid' | 'name_taken' | 'limit' | 'not_found' | 'plan';

export type SaveCustomRoleResult =
  | { role: CustomRole }
  | { error: string; code: CustomRoleErrorCode };

export type DeleteCustomRoleResult = { ok: true } | { error: string; code: CustomRoleErrorCode };

const roleInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(300).optional().nullable(),
  baseRole: z.string(),
  permissions: z.array(z.string()).max(10),
});

export type CustomRoleInput = z.input<typeof roleInputSchema>;

async function currentProfile() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Unauthorized');
  const { data: profile } = await supabase
    .from('profiles')
    .select('role, organization_id')
    .eq('id', user.id)
    .single();
  if (!profile?.organization_id) throw new Error('No organization');
  return { user, role: profile.role as string, organizationId: profile.organization_id as string };
}

// A stable code as the digest too (serverErrors.admin_required, LOC-008).
const adminRequired = () =>
  Object.assign(new Error('Only admins can manage roles'), {
    code: 'admin_required',
    digest: 'admin_required',
  });

async function requireRolesAdmin() {
  const me = await currentProfile();
  if (me.role !== 'admin') throw adminRequired();
  return me;
}

async function rolesAvailable(organizationId: string): Promise<boolean> {
  return hasFeature(await getOrgPlan(organizationId), 'custom_roles');
}

type RoleRow = {
  id: string;
  name: string;
  description: string | null;
  base_role: string;
  permissions: string[];
};

function toRole(row: RoleRow, members: number): CustomRole {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    baseRole: row.base_role as CustomRoleBase,
    permissions: (row.permissions ?? []) as Permission[],
    members,
  };
}

/** The workspace's custom roles, oldest first, with how many people hold each. Everyone may read them. */
export async function listCustomRoles(): Promise<CustomRolesView> {
  const me = await currentProfile();
  const [roles, holders, available] = await Promise.all([
    supabaseAdmin
      .from('custom_roles')
      .select('id, name, description, base_role, permissions')
      .eq('organization_id', me.organizationId)
      .order('created_at', { ascending: true }),
    supabaseAdmin
      .from('profiles')
      .select('custom_role_id')
      .eq('organization_id', me.organizationId)
      .not('custom_role_id', 'is', null),
    rolesAvailable(me.organizationId),
  ]);
  if (roles.error) throw new Error(roles.error.message);
  if (holders.error) throw new Error(holders.error.message);
  const counts = new Map<string, number>();
  for (const row of (holders.data ?? []) as { custom_role_id: string }[]) {
    counts.set(row.custom_role_id, (counts.get(row.custom_role_id) ?? 0) + 1);
  }
  return {
    roles: ((roles.data ?? []) as RoleRow[]).map((row) => toRole(row, counts.get(row.id) ?? 0)),
    available,
    canManage: me.role === 'admin',
  };
}

/** The input checked: a name, a base, and permissions the base allows (view always). */
function checkedInput(
  input: CustomRoleInput,
  base?: CustomRoleBase,
): {
  name: string;
  description: string | null;
  baseRole: CustomRoleBase;
  permissions: Permission[];
} | null {
  const parsed = roleInputSchema.safeParse(input);
  if (!parsed.success) return null;
  const baseRole = base ?? parsed.data.baseRole;
  if (!isCustomRoleBase(baseRole)) return null;
  const permissions = customRolePermissions(baseRole, parsed.data.permissions);
  if (!permissions) return null;
  return {
    name: parsed.data.name,
    description: parsed.data.description?.trim() || null,
    baseRole,
    permissions,
  };
}

const INVALID = { error: 'Check the role’s name and permissions', code: 'invalid' } as const;
const NAME_TAKEN = { error: 'A role with this name already exists', code: 'name_taken' } as const;
const NOT_FOUND = { error: 'Role not found', code: 'not_found' } as const;
const NO_PLAN = {
  error: 'Custom roles come with Enterprise and agency plans',
  code: 'plan',
} as const;

/** Makes a custom role (Admins only). */
export async function createCustomRole(input: CustomRoleInput): Promise<SaveCustomRoleResult> {
  await assertWritable();
  const me = await requireRolesAdmin();
  if (!(await rolesAvailable(me.organizationId))) return NO_PLAN;
  const role = checkedInput(input);
  if (!role) return INVALID;

  const { count, error: countError } = await supabaseAdmin
    .from('custom_roles')
    .select('id', { count: 'exact', head: true })
    .eq('organization_id', me.organizationId);
  if (countError) throw new Error(countError.message);
  if ((count ?? 0) >= MAX_CUSTOM_ROLES) {
    return { error: `A workspace has at most ${MAX_CUSTOM_ROLES} roles`, code: 'limit' };
  }

  const { data, error } = await supabaseAdmin
    .from('custom_roles')
    .insert({
      organization_id: me.organizationId,
      name: role.name,
      description: role.description,
      base_role: role.baseRole,
      permissions: role.permissions,
      created_by: me.user.id,
    })
    .select('id, name, description, base_role, permissions')
    .single();
  if (error) {
    if (error.code === '23505') return NAME_TAKEN;
    // The database's limit (check_custom_roles_limit), when two were made at once.
    if (error.code === '23514') {
      return { error: `A workspace has at most ${MAX_CUSTOM_ROLES} roles`, code: 'limit' };
    }
    throw new Error(error.message);
  }

  await recordActivity({
    organizationId: me.organizationId,
    actorId: me.user.id,
    action: 'team.custom_role_created',
    target: { type: 'custom_role', id: data.id as string },
    details: { name: role.name, baseRole: role.baseRole, permissions: role.permissions },
  });
  revalidatePath('/dashboard/settings');
  return { role: toRole(data as RoleRow, 0) };
}

/**
 * Changes a custom role's name, description or permissions (Admins only).
 * Its base stays: people hold it on that base. They see the change on their
 * next page, as every check reads the role live.
 */
export async function updateCustomRole(
  roleId: string,
  input: CustomRoleInput,
): Promise<SaveCustomRoleResult> {
  await assertWritable();
  const me = await requireRolesAdmin();
  if (!(await rolesAvailable(me.organizationId))) return NO_PLAN;
  if (!z.guid().safeParse(roleId).success) return NOT_FOUND;

  const { data: before, error: readError } = await supabaseAdmin
    .from('custom_roles')
    .select('id, base_role')
    .eq('id', roleId)
    .eq('organization_id', me.organizationId)
    .maybeSingle();
  if (readError) throw new Error(readError.message);
  if (!before) return NOT_FOUND;

  const role = checkedInput(input, before.base_role as CustomRoleBase);
  if (!role) return INVALID;

  const { data, error } = await supabaseAdmin
    .from('custom_roles')
    .update({ name: role.name, description: role.description, permissions: role.permissions })
    .eq('id', roleId)
    .eq('organization_id', me.organizationId)
    .select('id, name, description, base_role, permissions')
    .maybeSingle();
  if (error) {
    if (error.code === '23505') return NAME_TAKEN;
    throw new Error(error.message);
  }
  if (!data) return NOT_FOUND;

  const { count } = await supabaseAdmin
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('organization_id', me.organizationId)
    .eq('custom_role_id', roleId);

  await recordActivity({
    organizationId: me.organizationId,
    actorId: me.user.id,
    action: 'team.custom_role_updated',
    target: { type: 'custom_role', id: roleId },
    details: { name: role.name, permissions: role.permissions },
  });
  revalidatePath('/dashboard/settings');
  return { role: toRole(data as RoleRow, count ?? 0) };
}

/**
 * Deletes a custom role (Admins only). The people who held it keep their base
 * role, with all it may do (the database sets their custom role to none):
 * it widens their access, so it is closed while the workspace is read-only.
 */
export async function deleteCustomRole(roleId: string): Promise<DeleteCustomRoleResult> {
  await assertWritable();
  const me = await requireRolesAdmin();
  if (!z.guid().safeParse(roleId).success) return NOT_FOUND;

  const { data, error } = await supabaseAdmin
    .from('custom_roles')
    .delete()
    .eq('id', roleId)
    .eq('organization_id', me.organizationId)
    .select('id, name')
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return NOT_FOUND;

  await recordActivity({
    organizationId: me.organizationId,
    actorId: me.user.id,
    action: 'team.custom_role_deleted',
    target: { type: 'custom_role', id: roleId },
    details: { name: data.name as string },
  });
  revalidatePath('/dashboard/settings');
  return { ok: true };
}
