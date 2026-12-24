import { BROWSER_API_BASE_URL } from '@/config/api';
import { apiFailure } from '@/lib/api-failure';
import { createClient } from '@/lib/supabase/client';
import { INTEGRATION_READ_TIMEOUT_MS } from '@/lib/integrations-client';

/**
 * A brand's Contentful space for Send to CMS (#2158; 00699), from the
 * browser through the API's same-origin proxy. The personal access token
 * goes from here to the API once, which checks it with Contentful and keeps
 * it encrypted: never through a server action, a log or a response.
 */

/** The parts of a page a content type's field can take. */
export const CONTENTFUL_ROLES = [
  'title',
  'body',
  'slug',
  'excerpt',
  'metaTitle',
  'metaDescription',
] as const;
export type ContentfulRole = (typeof CONTENTFUL_ROLES)[number];

export interface ContentfulConnection {
  status: 'connected' | 'auth_failed';
  spaceId: string;
  spaceName: string | null;
  environment: string;
  region: 'us' | 'eu';
  /** The content type pages go to, once picked. */
  contentTypeId: string | null;
  contentTypeName: string | null;
  /** The field each part of a page goes to ('' when none). */
  fields: Record<ContentfulRole, string>;
  bodyType: 'RichText' | 'Text' | null;
  /** The page's address once published, `{slug}` filled in. */
  liveUrl: string | null;
  connectedAt: string;
  updatedAt: string;
}

export interface ContentfulContentType {
  id: string;
  name: string;
  fields: { id: string; name: string; type: 'Symbol' | 'Text' | 'RichText' }[];
}

export type ContentfulError =
  | 'not_configured'
  | 'invalid'
  | 'invalid_field'
  | 'invalid_live_url'
  | 'forbidden'
  | 'not_found'
  | 'auth_failed'
  | 'no_access'
  | 'unreachable'
  | 'session'
  | 'workspace'
  | 'busy'
  /** A read-only workspace (plan not active): the upgrade dialog, not a message. */
  | 'subscription'
  | 'failed';

const KNOWN: readonly ContentfulError[] = [
  'not_configured',
  'invalid',
  'invalid_field',
  'invalid_live_url',
  'forbidden',
  'not_found',
  'auth_failed',
  'no_access',
  'unreachable',
];

export type ContentfulResult<T> = ({ ok: true } & T) | { ok: false; code: ContentfulError };

/** Whether pages can go: connected, with a content type and its title and body fields picked. */
export function contentfulReady(connection: ContentfulConnection | null): boolean {
  return Boolean(
    connection &&
    connection.status === 'connected' &&
    connection.contentTypeId &&
    connection.fields.title &&
    connection.fields.body,
  );
}

async function call<T>(
  brandId: string,
  init: RequestInit = {},
  path = '',
): Promise<ContentfulResult<T>> {
  try {
    const {
      data: { session },
    } = await createClient().auth.getSession();
    if (!session) return { ok: false, code: 'session' };
    const res = await fetch(
      `${BROWSER_API_BASE_URL}/api/cms/brands/${encodeURIComponent(brandId)}/contentful${path}`,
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
    console.error('Contentful call failed:', err);
    return { ok: false, code: 'failed' };
  }
}

/** The brand's connection, and whether this server can keep a Contentful token. */
export function readContentful(brandId: string) {
  return call<{ configured: boolean; connection: ContentfulConnection | null }>(brandId, {
    signal: AbortSignal.timeout(INTEGRATION_READ_TIMEOUT_MS),
  });
}

/** Connects the brand's space, or replaces its token: the API checks it with Contentful first. */
export function connectContentful(
  brandId: string,
  input: { spaceId: string; environment: string; region: 'us' | 'eu'; token: string },
) {
  return call<{ connection: ContentfulConnection }>(brandId, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** The environment's content types, with the fields a page can go to. */
export function listContentfulTypes(brandId: string) {
  return call<{ contentTypes: ContentfulContentType[] }>(brandId, {}, '/content-types');
}

/** Saves where pages go: the content type, its fields and the live address. */
export function saveContentfulSettings(
  brandId: string,
  input: { contentTypeId: string; fields: Record<ContentfulRole, string>; liveUrl: string },
) {
  return call<{ connection: ContentfulConnection }>(brandId, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

/** Disconnects the brand's space; Ansvisor's copy of the token goes with it. */
export function disconnectContentful(brandId: string) {
  return call<{ success: boolean }>(brandId, { method: 'DELETE' });
}
