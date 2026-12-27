import { BROWSER_API_BASE_URL } from '@/config/api';
import { apiFailure } from '@/lib/api-failure';
import { createClient } from '@/lib/supabase/client';
import { INTEGRATION_READ_TIMEOUT_MS } from '@/lib/integrations-client';

/**
 * A brand's Directus project for Send to CMS (#2163; 00736), from the browser
 * through the API's same-origin proxy. The static token goes from here to the
 * API once, which checks it with Directus and keeps it encrypted: never
 * through a server action, a log or a response.
 */

/** The parts of a page a collection's field can take. */
export const DIRECTUS_ROLES = [
  'title',
  'body',
  'slug',
  'excerpt',
  'metaTitle',
  'metaDescription',
  'jsonLd',
] as const;
export type DirectusRole = (typeof DIRECTUS_ROLES)[number];

/** 'html': a WYSIWYG field; 'markdown': a Markdown one; 'text': any other long text. */
export type DirectusFieldType = 'string' | 'text' | 'html' | 'markdown' | 'json';

/** What makes an item a draft, and what puts it live: a dropdown field and two of its values. */
export interface DirectusStatus {
  field: string;
  draft: string;
  published: string;
}

export interface DirectusConnection {
  status: 'connected' | 'auth_failed';
  siteUrl: string;
  siteName: string | null;
  /** The collection pages go to, once picked. */
  collectionId: string | null;
  /** The field each part of a page goes to ('' when none). */
  fields: Record<DirectusRole, string>;
  draftStatus: DirectusStatus | null;
  /** The page's address once published, `{slug}` filled in. */
  liveUrl: string | null;
  connectedAt: string;
  updatedAt: string;
}

export interface DirectusCollection {
  id: string;
  fields: { id: string; type: DirectusFieldType }[];
  /** The dropdown fields that can tell a draft; none, and no page can go there. */
  statuses: { id: string; values: string[] }[];
}

export type DirectusError =
  | 'not_configured'
  | 'invalid'
  | 'not_directus'
  | 'invalid_field'
  | 'invalid_live_url'
  | 'forbidden'
  | 'not_found'
  | 'auth_failed'
  | 'no_access'
  | 'redirect'
  | 'no_status'
  | 'invalid_status'
  | 'unreachable'
  | 'session'
  | 'workspace'
  | 'busy'
  /** A read-only workspace (plan not active): the upgrade dialog, not a message. */
  | 'subscription'
  | 'failed';

const KNOWN: readonly DirectusError[] = [
  'not_configured',
  'invalid',
  'not_directus',
  'invalid_field',
  'invalid_live_url',
  'forbidden',
  'not_found',
  'auth_failed',
  'no_access',
  'redirect',
  'no_status',
  'invalid_status',
  'unreachable',
];

export type DirectusResult<T> = ({ ok: true } & T) | { ok: false; code: DirectusError };

/** Whether pages can go: connected, with a collection, its title and body fields and its draft status picked. */
export function directusReady(connection: DirectusConnection | null): boolean {
  return Boolean(
    connection &&
    connection.status === 'connected' &&
    connection.collectionId &&
    connection.fields.title &&
    connection.fields.body &&
    connection.draftStatus,
  );
}

async function call<T>(
  brandId: string,
  init: RequestInit = {},
  path = '',
): Promise<DirectusResult<T>> {
  try {
    const {
      data: { session },
    } = await createClient().auth.getSession();
    if (!session) return { ok: false, code: 'session' };
    const res = await fetch(
      `${BROWSER_API_BASE_URL}/api/cms/brands/${encodeURIComponent(brandId)}/directus${path}`,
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
    console.error('Directus call failed:', err);
    return { ok: false, code: 'failed' };
  }
}

/** The brand's connection, and whether this server can keep a Directus token. */
export function readDirectus(brandId: string) {
  return call<{ configured: boolean; connection: DirectusConnection | null }>(brandId, {
    signal: AbortSignal.timeout(INTEGRATION_READ_TIMEOUT_MS),
  });
}

/** Connects the brand's project, or replaces its token: the API checks it with Directus first. */
export function connectDirectus(brandId: string, input: { siteUrl: string; token: string }) {
  return call<{ connection: DirectusConnection }>(brandId, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** The project's collections the token can read, with their fields. */
export function listDirectusCollections(brandId: string) {
  return call<{ collections: DirectusCollection[] }>(brandId, {}, '/collections');
}

/** Saves where pages go: the collection, its fields, its draft status and the live address. */
export function saveDirectusSettings(
  brandId: string,
  input: {
    collectionId: string;
    fields: Record<DirectusRole, string>;
    status: DirectusStatus;
    liveUrl: string;
  },
) {
  return call<{ connection: DirectusConnection }>(brandId, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

/** Disconnects the brand's project; Ansvisor's copy of the token goes with it. */
export function disconnectDirectus(brandId: string) {
  return call<{ success: boolean }>(brandId, { method: 'DELETE' });
}
