import { BROWSER_API_BASE_URL } from '@/config/api';
import { apiFailure } from '@/lib/api-failure';
import { createClient } from '@/lib/supabase/client';
import { INTEGRATION_READ_TIMEOUT_MS } from '@/lib/integrations-client';

/**
 * A brand's Bing Webmaster Tools (#2381, 00694), from the browser through
 * the API: the site there, when its API key was saved (the key itself never
 * comes back), whether Bing refused it since, and today's quota as Bing
 * shares it.
 */

export interface BingWebmasterState {
  /** The site in Bing Webmaster Tools, https://<host>/; null: not set up. */
  siteUrl: string | null;
  setAt: string | null;
  keyRefusedAt: string | null;
  /** Pages Bing still takes today and this month; null when Bing didn't say. */
  quota: { daily: number | null; monthly: number | null } | null;
  /** The host it would use: the brand's primary domain. */
  domainHost: string | null;
  /** Whether this server can keep a key (CONNECTOR_CREDENTIALS_KEY). */
  configured: boolean;
}

export type BingWebmasterError =
  | 'invalid_key'
  | 'key'
  | 'site'
  | 'unreachable'
  | 'no_domain'
  | 'not_configured'
  | 'forbidden'
  | 'session'
  | 'workspace'
  | 'busy'
  /** A read-only workspace (plan not active): the upgrade dialog, not a message. */
  | 'subscription'
  | 'failed';

const KNOWN: readonly BingWebmasterError[] = [
  'invalid_key',
  'key',
  'site',
  'unreachable',
  'no_domain',
  'not_configured',
  'forbidden',
];

export type BingWebmasterResult<T> = ({ ok: true } & T) | { ok: false; code: BingWebmasterError };

async function call<T>(brandId: string, init: RequestInit = {}): Promise<BingWebmasterResult<T>> {
  try {
    const {
      data: { session },
    } = await createClient().auth.getSession();
    if (!session) return { ok: false, code: 'session' };
    const res = await fetch(
      `${BROWSER_API_BASE_URL}/api/cms/brands/${encodeURIComponent(brandId)}/bing-webmaster`,
      { ...init, headers: { ...init.headers, Authorization: `Bearer ${session.access_token}` } },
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
  } catch {
    // Never the key: the request's body isn't logged.
    console.error('Bing Webmaster Tools call failed');
    return { ok: false, code: 'failed' };
  }
}

/** The brand's Bing Webmaster Tools, for every member. */
export function readBingWebmaster(brandId: string) {
  return call<{ bing: BingWebmasterState }>(brandId, {
    signal: AbortSignal.timeout(INTEGRATION_READ_TIMEOUT_MS),
  });
}

/** Saves or replaces the key, once Bing accepted it on the brand's site: admins and managers. */
export function saveBingWebmasterKey(brandId: string, apiKey: string) {
  return call<{ bing: BingWebmasterState }>(brandId, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiKey }),
  });
}

/** Turns it off: the key goes, and nothing more is submitted. */
export function turnOffBingWebmaster(brandId: string) {
  return call<{ success: boolean }>(brandId, { method: 'DELETE' });
}
