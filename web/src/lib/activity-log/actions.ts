/**
 * The workspace's activity log (00602): the changes it records, by area.
 * A plain module the page, the CSV and the writers share; the writer itself
 * is record.ts (server only).
 */

export const ACTIVITY_AREAS = {
  team: [
    'team.member_invited',
    'team.invite_revoked',
    'team.member_removed',
    'team.role_changed',
    'team.brand_access_changed',
    // Custom roles (00670): made, changed, deleted.
    'team.custom_role_created',
    'team.custom_role_updated',
    'team.custom_role_deleted',
    // Teams (00670, 00672): made, changed, deleted, and who is in which.
    'team.team_created',
    'team.team_updated',
    'team.team_deleted',
    'team.member_team_changed',
    // SCIM (00674): the workspace's token made, replaced, stopped.
    'team.scim_token_created',
    'team.scim_token_replaced',
    'team.scim_token_revoked',
    // SCIM groups (00676): mapped to a team and role, or no longer used.
    'team.scim_group_mapped',
    'team.scim_group_unmapped',
    // Sign-out after inactivity (00678): the limit set, changed or turned off.
    'team.idle_sign_out_changed',
    // Google Workspace provisioning (00687): connected, disconnected, a big removal confirmed.
    'team.google_workspace_connected',
    'team.google_workspace_disconnected',
    'team.google_workspace_removals_confirmed',
  ],
  brand: [
    'brand.created',
    'brand.deleted',
    'brand.paused',
    'brand.resumed',
    'brand.settings_saved',
  ],
  prompt: ['prompt.added', 'prompt.deleted', 'prompt.bulk_added', 'prompt.bulk_deleted'],
  cms: ['cms.draft_sent', 'cms.connected', 'cms.disconnected'],
  // Settings › Organization › Export your data (00642): a package started, and taken.
  data: ['data.export_started', 'data.export_downloaded'],
  // Settings › Team & access › Sign-in & security: the IP allowlist (00684)
  // turned on or off, an address added or removed, and a request refused.
  security: [
    'security.ip_allowlist_enabled',
    'security.ip_allowlist_disabled',
    'security.ip_rule_added',
    'security.ip_rule_removed',
    'security.ip_refused',
  ],
  // Settings › Activity log › Stream to your SIEM (00681): set up, changed, paused, resumed, removed.
  stream: ['stream.created', 'stream.updated', 'stream.paused', 'stream.resumed', 'stream.removed'],
} as const;

export type ActivityArea = keyof typeof ACTIVITY_AREAS;
export type ActivityAction = (typeof ACTIVITY_AREAS)[ActivityArea][number];

export const ACTIVITY_ACTIONS: readonly ActivityAction[] = Object.values(ACTIVITY_AREAS).flat();

/** What a change was made to. */
export type ActivityTargetType =
  | 'member'
  | 'invitation'
  | 'custom_role'
  | 'team'
  | 'scim_token'
  | 'scim_group'
  | 'directory_connection'
  | 'brand'
  | 'prompt'
  | 'draft'
  | 'cms'
  | 'export'
  | 'ip_rule'
  | 'log_stream';

export const isActivityAction = (value: string): value is ActivityAction =>
  (ACTIVITY_ACTIONS as readonly string[]).includes(value);

/** The area of an action: its key's first part. */
export const activityArea = (action: ActivityAction): ActivityArea =>
  action.slice(0, action.indexOf('.')) as ActivityArea;

/** The page's filter by type: an area, or one action. */
export const isActivityArea = (value: string): value is ActivityArea =>
  Object.hasOwn(ACTIVITY_AREAS, value);

/** How many rows a page shows, and the most one CSV holds. */
export const ACTIVITY_PAGE_SIZE = 50;
export const ACTIVITY_CSV_MAX_ROWS = 5000;
