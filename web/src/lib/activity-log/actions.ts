/**
 * The workspace's activity log (00602): the changes it records, by area.
 * A plain module the page, the CSV and the writers share; the writer itself
 * is record.ts (server only).
 */

export const ACTIVITY_AREAS = {
  // The first dashboard page of a session (00714, lib/activity-log/sign-in.ts).
  sign_in: ['sign_in.signed_in'],
  team: [
    'team.member_invited',
    'team.invite_revoked',
    'team.member_removed',
    // Joined at their first company sign-in (SSO, 00639).
    'team.member_joined',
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
  // Added or deleted, paused or resumed, and how often they run: daily or weekly.
  prompt: [
    'prompt.added',
    'prompt.deleted',
    'prompt.bulk_added',
    'prompt.bulk_deleted',
    'prompt.paused',
    'prompt.resumed',
    'prompt.bulk_paused',
    'prompt.bulk_resumed',
    'prompt.frequency_changed',
    'prompt.bulk_frequency_changed',
  ],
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
    // Company sign-in (SSO, 00639): what an Admin set, and what Ansvisor connected for them.
    'security.sso_settings_changed',
    'security.sso_connected',
    'security.sso_changed',
    'security.sso_disconnected',
  ],
  // Settings › MCP & API Keys: a person's key made or revoked.
  api_key: ['api_key.created', 'api_key.revoked'],
  // An app connected through MCP or its connection ended, and the brand's
  // webhook set up, changed, or one of its deliveries sent again (the API).
  connection: [
    'connection.mcp_connected',
    'connection.mcp_disconnected',
    'connection.webhook_added',
    'connection.webhook_changed',
    'connection.webhook_resent',
  ],
  // Settings › Integrations and the like: a Google product, Slack, a store, a
  // log source, the daily bucket export. A CMS is `cms`, a webhook `connection`.
  integration: [
    'integration.connected',
    'integration.changed',
    'integration.paused',
    'integration.resumed',
    'integration.disconnected',
  ],
  // A public link to a report, a dashboard or a draft, made or turned off.
  share: ['share.link_created', 'share.link_revoked'],
  // Settings › Notifications: which e-mails a person gets, never one opened.
  notification: ['notification.choices_changed'],
  // An agent's run when it ends, with its skills, and a skill used in Chat (usage.ts).
  agent: ['agent.run_ended', 'agent.skill_used'],
  // Content a person had written, and what they decided on suggestions: kinds and
  // counts, never a title or a text (the API's activity-usage.js, usage.ts).
  content: ['content.written'],
  suggestion: ['suggestion.accepted', 'suggestion.dismissed'],
  // A Site Audit a person started; never the ones Ansvisor runs by itself (the API, usage.ts for MCP).
  site_audit: ['site_audit.started'],
  // Data taken out as a file or to a person's own app, and brought in: its
  // kind, format and rows (usage.ts, transfers.ts). The whole workspace's export is `data`.
  export: ['export.downloaded', 'export.sent'],
  import: ['import.added'],
  // Settings › Activity log › Stream to your SIEM (00681): set up, changed, paused, resumed, removed.
  stream: ['stream.created', 'stream.updated', 'stream.paused', 'stream.resumed', 'stream.removed'],
} as const;

export type ActivityArea = keyof typeof ACTIVITY_AREAS;
export type ActivityAction = (typeof ACTIVITY_AREAS)[ActivityArea][number];

/** The page's filter by type: the areas in groups, in the order it lists them. */
export const ACTIVITY_AREA_GROUPS = {
  access: ['sign_in', 'team', 'api_key', 'security', 'stream'],
  data: ['data', 'share', 'cms', 'integration', 'connection'],
  brands: ['brand', 'prompt', 'notification'],
  usage: ['agent', 'content', 'suggestion', 'site_audit', 'export', 'import'],
} as const satisfies Record<string, readonly ActivityArea[]>;
export type ActivityAreaGroup = keyof typeof ACTIVITY_AREA_GROUPS;

/**
 * The areas that say how the workspace is used, not what was changed: only
 * on the plans with the log, and left out of the SIEM stream (00747).
 */
export const USAGE_AREAS = ACTIVITY_AREA_GROUPS.usage;

export const ACTIVITY_ACTIONS: readonly ActivityAction[] = Object.values(ACTIVITY_AREAS).flat();

/** What was written, as the page names it (settings.activityLog.contentKinds). */
export const CONTENT_WRITTEN_KINDS = [
  'page',
  'optimization',
  'edits',
  'brief',
  'faqs',
  'ads',
] as const;
export type ContentWrittenKind = (typeof CONTENT_WRITTEN_KINDS)[number];

/** The suggestions a person accepts or dismisses. */
export const SUGGESTION_KINDS = ['prompt', 'topic', 'opportunity'] as const;
export type SuggestionKind = (typeof SUGGESTION_KINDS)[number];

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
  | 'log_stream'
  | 'session'
  | 'api_key'
  | 'mcp_connection'
  | 'webhook'
  | 'integration'
  | 'share_link'
  | 'sso_connection'
  | 'notification_choices'
  | 'agent'
  | 'skill'
  | 'site_audit';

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
