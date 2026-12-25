/**
 * The AI builders that connect to Ansvisor's MCP server by signing in, as
 * Settings › Integrations' panel shows them: where each adds a server of
 * one's own, and which of its plans can. Menu names and buttons are the
 * builder's own words, so they are never translated. From each builder's
 * docs and pricing pages, read on 2026-12-26 (`source`).
 */
export interface AiBuilder {
  /** Its card's key, its logo's and its prompt file's. */
  key: string;
  name: string;
  /** Where its connections are, or its start page. */
  opens: string;
  /** The way to the form that takes the server's address. */
  path: string;
  /** What to pick in the form, when it doesn't come picked. */
  settings?: string;
  /** The form's last button, when the docs name it. */
  button?: string;
  plan: AiBuilderPlan;
  source: string;
  /** The sites it sends a person back to once they allow it. */
  hosts: readonly string[];
}

/** `unstated`: neither its docs nor its pricing page names a plan. */
export type AiBuilderPlan = { kind: 'all' } | { kind: 'from'; plan: string } | { kind: 'unstated' };

export const AI_BUILDERS: readonly AiBuilder[] = [
  {
    key: 'lovable',
    name: 'Lovable',
    opens: 'https://lovable.dev/dashboard?connectors',
    path: 'Connectors › Add custom › MCP server',
    settings: 'OAuth',
    button: 'Add & authorize',
    plan: { kind: 'all' },
    source: 'https://docs.lovable.dev/integrations/custom-mcp',
    hosts: ['lovable.dev'],
  },
  {
    key: 'bolt',
    name: 'Bolt',
    opens: 'https://bolt.new',
    path: '+ › Connectors › Manage connectors › Custom MCP server',
    settings: 'HTTP, MCP OAuth',
    button: 'Connect',
    plan: { kind: 'from', plan: 'Pro' },
    source: 'https://bolt.new/pricing',
    hosts: ['bolt.new'],
  },
  {
    key: 'v0',
    name: 'v0',
    opens: 'https://v0.app',
    path: '+ › MCPs',
    settings: 'OAuth',
    plan: { kind: 'unstated' },
    source: 'https://v0.app/docs/MCP',
    hosts: ['v0.app', 'v0.dev'],
  },
  {
    key: 'replit',
    name: 'Replit',
    opens: 'https://replit.com/integrations',
    path: 'Settings › Integrations › Add custom › Add personal MCP server',
    button: 'Test & save',
    plan: { kind: 'unstated' },
    source: 'https://docs.replit.com/build/connect-via-mcp',
    hosts: ['replit.com'],
  },
  {
    key: 'base44',
    name: 'Base44',
    opens: 'https://app.base44.com',
    path: 'Connectors › Add custom MCP',
    settings: 'OAuth',
    button: 'Sign in and add',
    plan: { kind: 'from', plan: 'Builder' },
    source: 'https://docs.base44.com/documentation/account-and-billing/setting-up-a-custom-mcp',
    hosts: ['base44.com'],
  },
];

/** What to ask the builder once it's connected: `builder.asks.<ask>` in en.json. */
export const AI_BUILDER_ASKS = ['audit', 'questions', 'draft'] as const;

export function aiBuilder(key: string | null): AiBuilder | undefined {
  return AI_BUILDERS.find((builder) => builder.key === key);
}

/** Its free prompt, written by builder-kit/generate.mjs. */
export const promptFileOf = (key: string) => `/ai-search-kit/${key}.txt`;

/** Whether a connected app sends people back to this builder's site. */
export function isFromBuilder(builder: AiBuilder, app: { host: string }): boolean {
  return builder.hosts.some((host) => app.host === host || app.host.endsWith(`.${host}`));
}
