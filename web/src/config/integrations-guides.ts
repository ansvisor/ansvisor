import type { IntegrationCategory } from './integrations-soon';

/**
 * Settings › Integrations' More tools: what Ansvisor already works with, set
 * up somewhere other than the page's own panels: a guide in the docs (a
 * dashboard template, a ready-made prompt) or another page of the app (AI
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
  'builderPrompt',
] as const;
export type GuideLine = (typeof GUIDE_LINES)[number];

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
    line: 'builderPrompt',
    guide: '/guides/ai-search-kit/lovable',
  },
  {
    key: 'bolt',
    name: 'Bolt',
    category: 'builders',
    line: 'builderPrompt',
    guide: '/guides/ai-search-kit/bolt',
  },
  {
    key: 'v0',
    name: 'v0',
    category: 'builders',
    line: 'builderPrompt',
    guide: '/guides/ai-search-kit/v0',
  },
  {
    key: 'replit',
    name: 'Replit',
    category: 'builders',
    line: 'builderPrompt',
    guide: '/guides/ai-search-kit/replit',
  },
  {
    key: 'base44',
    name: 'Base44',
    category: 'builders',
    line: 'builderPrompt',
    guide: '/guides/ai-search-kit/base44',
  },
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
};
