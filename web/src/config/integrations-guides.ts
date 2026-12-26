import type { IntegrationCategory } from './integrations-soon';

/**
 * Settings › Integrations' More tools: what Ansvisor already works with, set
 * up somewhere other than the page's own panels: a guide in the docs (a
 * dashboard template, a ready-made prompt), a tool in the repository or another page of the app (AI
 * Traffic's bot logs, company sign-in, the activity log's stream).
 */
export interface GuideIntegration {
  /** Its logo's key too (config/integration-logos.ts). */
  key: string;
  /** The product's own name, never translated. */
  name: string;
  category: IntegrationCategory;
  /** Its line: `settings.integrationCards.guides.items.<line>` in en.json. */
  line: GuideLine;
  /** A path on the docs site, or else a page of the app. */
  guide?: string;
  href?: string;
  /** Its folder under integrations/ in the repository: the code, with its setup steps. */
  repo?: string;
  /** Set up in the open brand's Conversions from AI visits card, on its Tracking tab. */
  conversions?: true;
  /** Opens a panel on the page: how to connect an AI builder (config/ai-builders.ts). */
  panel?: true;
  /** Part of the Enterprise plan on Ansvisor Cloud. */
  enterprise?: true;
}

export const GUIDE_LINES = [
  'dashboards',
  'weeklyReport',
  'auditAction',
  'crawl',
  'botLogs',
  'anyServer',
  'wordpressPlugin',
  'directory',
  'workspaceGroups',
  'activityStream',
  'builder',
  'channelRelay',
  'workflowNodes',
  'editorCheck',
  'browserCheck',
  'sheetFunctions',
  'terminal',
  'shopifyOrders',
] as const;
export type GuideLine = (typeof GUIDE_LINES)[number];

/** The repository's folder of tools people run themselves. */
export const REPO_TOOLS_URL = 'https://github.com/ansvisor/ansvisor/tree/main/integrations';

const BOT_LOGS = '/dashboard/traffic?tab=bots';
const TEAM = '/dashboard/settings/team';
const ACTIVITY = '/dashboard/settings/activity-log';

/** In the order the page lists them. */
export const GUIDE_INTEGRATIONS: readonly GuideIntegration[] = [
  {
    key: 'looker-studio',
    name: 'Looker Studio',
    category: 'reporting',
    line: 'dashboards',
    guide: '/guides/looker-studio',
  },
  {
    key: 'tableau',
    name: 'Tableau',
    category: 'reporting',
    line: 'dashboards',
    guide: '/guides/tableau',
  },
  {
    key: 'power-bi',
    name: 'Power BI',
    category: 'reporting',
    line: 'dashboards',
    guide: '/guides/power-bi',
  },
  {
    key: 'grafana',
    name: 'Grafana',
    category: 'reporting',
    line: 'dashboards',
    guide: '/guides/grafana',
  },
  {
    key: 'github-actions',
    name: 'GitHub Actions',
    category: 'reporting',
    line: 'weeklyReport',
    guide: '/guides/github-actions',
  },
  {
    key: 'ai-readiness-github-action',
    name: 'AI readiness GitHub Action',
    category: 'data',
    line: 'auditAction',
    guide: '/guides/ai-readiness-github-action',
  },
  {
    key: 'screaming-frog',
    name: 'Screaming Frog',
    category: 'data',
    line: 'crawl',
    guide: '/guides/screaming-frog',
  },
  { key: 'cloudflare', name: 'Cloudflare', category: 'data', line: 'botLogs', href: BOT_LOGS },
  { key: 'vercel', name: 'Vercel', category: 'data', line: 'botLogs', href: BOT_LOGS },
  { key: 'fastly', name: 'Fastly', category: 'data', line: 'botLogs', href: BOT_LOGS },
  { key: 'netlify', name: 'Netlify', category: 'data', line: 'botLogs', href: BOT_LOGS },
  { key: 'akamai', name: 'Akamai', category: 'data', line: 'botLogs', href: BOT_LOGS },
  {
    key: 'aws-cloudfront',
    name: 'AWS CloudFront',
    category: 'data',
    line: 'botLogs',
    href: BOT_LOGS,
  },
  {
    key: 'wordpress-plugin',
    name: 'WordPress plugin',
    category: 'data',
    line: 'wordpressPlugin',
    guide: '/guides/ai-traffic-analytics#wordpress-plugin',
  },
  { key: 'webhook-logs', name: 'Webhook', category: 'data', line: 'anyServer', href: BOT_LOGS },
  {
    key: 'okta',
    name: 'Okta',
    category: 'security',
    line: 'directory',
    href: TEAM,
    enterprise: true,
  },
  {
    key: 'microsoft-entra-id',
    name: 'Microsoft Entra ID',
    category: 'security',
    line: 'directory',
    href: TEAM,
    enterprise: true,
  },
  {
    key: 'google-workspace',
    name: 'Google Workspace',
    category: 'security',
    line: 'workspaceGroups',
    href: TEAM,
    enterprise: true,
  },
  {
    key: 'splunk',
    name: 'Splunk',
    category: 'security',
    line: 'activityStream',
    href: ACTIVITY,
    enterprise: true,
  },
  {
    key: 'datadog',
    name: 'Datadog',
    category: 'security',
    line: 'activityStream',
    href: ACTIVITY,
    enterprise: true,
  },
  {
    key: 'elastic',
    name: 'Elastic',
    category: 'security',
    line: 'activityStream',
    href: ACTIVITY,
    enterprise: true,
  },
  {
    key: 'lovable',
    name: 'Lovable',
    category: 'builders',
    line: 'builder',
    panel: true,
  },
  {
    key: 'bolt',
    name: 'Bolt',
    category: 'builders',
    line: 'builder',
    panel: true,
  },
  {
    key: 'v0',
    name: 'v0',
    category: 'builders',
    line: 'builder',
    panel: true,
  },
  {
    key: 'replit',
    name: 'Replit',
    category: 'builders',
    line: 'builder',
    panel: true,
  },
  {
    key: 'base44',
    name: 'Base44',
    category: 'builders',
    line: 'builder',
    panel: true,
  },
  // Its orders are counted with the pixel. Where the server has the Shopify app set up
  // (#1266), the store's own card takes this one's place.
  {
    key: 'shopify',
    name: 'Shopify',
    category: 'stores',
    line: 'shopifyOrders',
    conversions: true,
  },
  {
    key: 'microsoft-teams',
    name: 'Microsoft Teams',
    category: 'alerts',
    line: 'channelRelay',
    repo: 'teams-relay',
  },
  {
    key: 'discord',
    name: 'Discord',
    category: 'alerts',
    line: 'channelRelay',
    repo: 'discord-relay',
  },
  { key: 'n8n', name: 'n8n', category: 'workflow', line: 'workflowNodes', guide: '/guides/n8n' },
  {
    key: 'google-sheets-functions',
    name: 'Google Sheets functions',
    category: 'reporting',
    line: 'sheetFunctions',
    guide: '/guides/google-sheets',
  },
  {
    key: 'ansvisor-cli',
    name: 'Ansvisor CLI',
    category: 'reporting',
    line: 'terminal',
    repo: 'cli',
  },
  {
    key: 'chrome-extension',
    name: 'Chrome extension',
    category: 'data',
    line: 'browserCheck',
    repo: 'browser-extension',
  },
  { key: 'vs-code', name: 'VS Code', category: 'data', line: 'editorCheck', repo: 'vscode' },
];

/**
 * Other names a card is searched by: what it covers without a card of its
 * own (Claude is set up on the MCP server's page, S3 in the warehouse export).
 */
export const SEARCH_WORDS: Readonly<Record<string, string>> = {
  mcp: 'Claude ChatGPT Cursor VS Code Claude Code',
  'warehouse-export': 'Amazon S3 AWS Google Cloud Storage GCS BigQuery',
  'google-search-console': 'GSC',
  'google-analytics': 'GA4',
  'webhook-logs': 'Nginx Apache',
  'ansvisor-cli': 'terminal command line',
  'chrome-extension': 'browser Edge Brave',
};
