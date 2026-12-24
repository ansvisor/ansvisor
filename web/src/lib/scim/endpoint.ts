/**
 * The SCIM endpoint's base URL as an Admin pastes it into their identity
 * provider: this app's own address (NEXT_PUBLIC_APP_URL, else the page's
 * origin) plus /api/scim/v2, as the MCP endpoint is (lib/mcp/endpoint.ts).
 */
const configuredAppUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '') ?? '';

export function getScimEndpoint(): string {
  const appUrl = configuredAppUrl || (typeof window !== 'undefined' ? window.location.origin : '');
  return `${appUrl}/api/scim/v2`;
}
