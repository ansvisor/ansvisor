/**
 * The signed-in person's apps connected by signing in (MCP over OAuth,
 * #2141), as /api/oauth/connections lists them for Settings › MCP & API Keys
 * and the Connect AI apps window. null: app sign-in is off here (404).
 */

export interface ConnectedAppRow {
  id: string;
  name: string | null;
  host: string;
  recognised: boolean;
  loopback: boolean;
  scopes: string[];
  created_at: string;
  last_used_at: string | null;
}

export type ConnectionsAccess = 'ok' | 'trial' | 'ended' | 'no_workspace';

export interface ConnectionsList {
  connections: ConnectedAppRow[];
  access: ConnectionsAccess;
  isAdmin: boolean;
}

/**
 * Reads the list: null while app sign-in is off (404); throws when it can't
 * be read (offline, 500), so a caller keeps what it last showed.
 */
export async function fetchConnections(): Promise<ConnectionsList | null> {
  const res = await fetch('/api/oauth/connections');
  if (res.status === 404) return null;
  const body = (await res.json().catch(() => null)) as Partial<ConnectionsList> | null;
  if (!res.ok || !body || !Array.isArray(body.connections)) {
    throw new Error('Could not load connected apps');
  }
  return {
    connections: body.connections,
    access: body.access ?? 'ok',
    isAdmin: !!body.isAdmin,
  };
}

/** Whether the app may also make the changes the person asks for (mcp:write). */
export function canWrite(app: ConnectedAppRow): boolean {
  return app.scopes.includes('mcp:write');
}
