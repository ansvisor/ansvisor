/**
 * Custom roles' permissions (00670, #3649): the web's copy of the database's
 * permission_catalogue(), role_default_permissions() and
 * custom_role_allowed_permissions(). The database's has_permission() is the
 * rule; this copy lets the screens show it and the server actions check a
 * custom role's permissions before they write one (permissions.test.ts
 * compares the two).
 *
 * A custom role is built on a base role, Manager or Analyst, and holds a
 * subset of what its base may do, plus, on a Manager base only, members and
 * billing: settings the server checks itself, which give no data access. The
 * base stays the person's role, so row-level security never sees more than
 * the base. Admin-only settings (roles and teams, company sign-in and SCIM,
 * Chat policy, connections and keys, deleting a brand) are not permissions.
 *
 * Plain module (no 'use server'): the screens and the server actions import it.
 */

/** The permissions of v1, in display order. */
export const PERMISSIONS = [
  // See dashboards, prompts, citations and reports. Always on.
  'view',
  // Action Center work, writing in the Content Editor, running a Site Audit.
  'daily',
  // Add and edit prompts, topics and competitors.
  'prompts',
  // Run tracking now, or stop a run.
  'tracking',
  // Generate suggestions, opportunities, briefs, Improve and tasks.
  'ai',
  // Briefs, schedules and CMS drafts.
  'drafts',
  // Create triggered agents.
  'agents',
  // Publish and send external e-mail (always after a click).
  'publish',
  // Invite people and change their role or team.
  'members',
  // Billing, plan, AI credit and storage packs.
  'billing',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/** The built-in roles (profiles.role). */
export type BuiltInRole = 'admin' | 'manager' | 'analyst' | 'agency_partner';

/** The roles a custom role may be built on. */
export const CUSTOM_ROLE_BASES = ['manager', 'analyst'] as const;

export type CustomRoleBase = (typeof CUSTOM_ROLE_BASES)[number];

/** At most this many custom roles a workspace (the database holds it too). */
export const MAX_CUSTOM_ROLES = 20;

/** At most this many teams a workspace (the database holds it too). */
export const MAX_TEAMS = 50;

/** What each built-in role may do. */
export const ROLE_DEFAULT_PERMISSIONS: Readonly<Record<BuiltInRole, readonly Permission[]>> = {
  admin: PERMISSIONS,
  manager: ['view', 'daily', 'prompts', 'tracking', 'ai', 'drafts', 'agents', 'publish'],
  analyst: ['view', 'daily'],
  agency_partner: ['view', 'daily'],
};

/** Whether a value is a permission of v1. */
export function isPermission(value: unknown): value is Permission {
  return typeof value === 'string' && (PERMISSIONS as readonly string[]).includes(value);
}

/** Whether a value is a role a custom role may be built on. */
export function isCustomRoleBase(value: unknown): value is CustomRoleBase {
  return typeof value === 'string' && (CUSTOM_ROLE_BASES as readonly string[]).includes(value);
}

/** What a custom role on this base may hold: the base's own, and on Manager also members and billing. */
export function allowedPermissionsFor(base: CustomRoleBase): readonly Permission[] {
  return base === 'manager'
    ? [...ROLE_DEFAULT_PERMISSIONS.manager, 'members', 'billing']
    : ROLE_DEFAULT_PERMISSIONS[base];
}

/**
 * A custom role's permissions as the database stores them: known ones only,
 * once each, in display order, view always included. Null when one is not
 * allowed on the base (the database would refuse it).
 */
export function customRolePermissions(
  base: CustomRoleBase,
  permissions: readonly string[],
): Permission[] | null {
  const allowed = allowedPermissionsFor(base);
  if (permissions.some((p) => !(allowed as readonly string[]).includes(p))) return null;
  return PERMISSIONS.filter((p) => p === 'view' || permissions.includes(p));
}

/**
 * The permissions a person has: every one for an Admin, their custom role's
 * (when it is on their role), else their built-in role's. As the database's
 * has_permission(), for a profile already read.
 */
export function permissionsOf(
  role: BuiltInRole,
  customRole?: { base_role: string; permissions: readonly string[] } | null,
): readonly Permission[] {
  if (role === 'admin') return PERMISSIONS;
  if (customRole && customRole.base_role === role) {
    return PERMISSIONS.filter((p) => customRole.permissions.includes(p));
  }
  return ROLE_DEFAULT_PERMISSIONS[role] ?? [];
}
