import { BROWSER_API_BASE_URL } from '@/config/api';
import { apiFailure } from '@/lib/api-failure';
import { createClient } from '@/lib/supabase/client';
import { INTEGRATION_READ_TIMEOUT_MS } from '@/lib/integrations-client';

/**
 * A brand's Ghost connection for Send to CMS (#2157; 00698), from the
 * browser through the API's same-origin proxy. The Admin API key goes from
 * here to the API once, which checks it with the site and keeps it
 * encrypted: never through a server action, a log or a response.
 */

export interface GhostConnection {
  status: 'connected' | 'auth_failed';
  /** The site's Admin API address (Ghost's "API URL"). */
  siteUrl: string;
  siteName: string | null;
  connectedAt: string;
  updatedAt: string;
}

export type GhostError =
  | 'not_configured'
  | 'invalid'
  | 'forbidden'
  | 'not_ghost'
  | 'auth_failed'
  | 'redirect'
  | 'no_access'
  | 'unreachable'
  | 'session'
  | 'workspace'
  | 'busy'
  /** A read-only workspace (plan not active): the upgrade dialog, not a message. */
  | 'subscription'
  | 'failed';

const KNOWN: readonly GhostError[] = [
  'not_configured',
  'invalid',
  'forbidden',
  'not_ghost',
  'auth_failed',
  'redirect',
  'no_access',
  'unreachable',
];

export type GhostResult<T> = ({ ok: true } & T) | { ok: false; code: GhostError };

async function call<T>(brandId: string, init: RequestInit = {}): Promise<GhostResult<T>> {
  try {
    const {
      data: { session },
    } = await createClient().auth.getSession();
    if (!session) return { ok: false, code: 'session' };
    const res = await fetch(
      `${BROWSER_API_BASE_URL}/api/cms/brands/${encodeURIComponent(brandId)}/ghost`,
      {
        ...init,
        headers: {
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
          ...init.headers,
          Authorization: `Bearer ${session.access_token}`,
        },
      },
    );
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const known = KNOWN.find((c) => c === body.code);
      if (known) return { ok: false, code: known };
      const general = apiFailure(res.status, body);
      return {
        ok: false,
        code:
          general === 'session' ||
          general === 'workspace' ||
          general === 'busy' ||
          general === 'subscription'
            ? general
            : 'failed',
      };
    }
    return { ok: true, ...(body as T) };
  } catch (err) {
    console.error('Ghost call failed:', err);
    return { ok: false, code: 'failed' };
  }
}

/** The brand's connection, and whether this server can keep a Ghost key. */
export function readGhost(brandId: string) {
  return call<{ configured: boolean; connection: GhostConnection | null }>(brandId, {
    signal: AbortSignal.timeout(INTEGRATION_READ_TIMEOUT_MS),
  });
}

/** Connects the brand's site, or replaces its key: the API checks it with the site first. */
export function connectGhost(brandId: string, input: { siteUrl: string; adminKey: string }) {
  return call<{ connection: GhostConnection }>(brandId, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** Disconnects the brand's site; Ansvisor's copy of the key goes with it. */
export function disconnectGhost(brandId: string) {
  return call<{ success: boolean }>(brandId, { method: 'DELETE' });
}
