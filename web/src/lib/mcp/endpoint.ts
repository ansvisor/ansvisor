/**
 * The MCP server's address as people paste it into an AI app: this app's
 * own address (NEXT_PUBLIC_APP_URL, else the page's origin) plus /api/mcp.
 * Settings › MCP & API Keys and the Connect AI apps window show the same one.
 */
const configuredAppUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '') ?? '';

export function getMcpEndpoint(): string {
  const appUrl = configuredAppUrl || (typeof window !== 'undefined' ? window.location.origin : '');
  return `${appUrl}/api/mcp`;
}
