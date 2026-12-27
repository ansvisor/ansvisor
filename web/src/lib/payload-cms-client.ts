import { BROWSER_API_BASE_URL } from '@/config/api';
import { apiFailure } from '@/lib/api-failure';
import { createClient } from '@/lib/supabase/client';
import { INTEGRATION_READ_TIMEOUT_MS } from '@/lib/integrations-client';

/**
 * A brand's Payload site for Send to CMS (#2162; 00737), from the browser
 * through the API's same-origin proxy. The API key goes from here to the API
 * once, which checks it with Payload and keeps it encrypted: never through a
 * server action, a log or a response.
 */

/** The parts of a page a collection's field can take. */
export const PAYLOAD_CMS_ROLES = [
  'title',
  'body',
  'slug',
  'excerpt',
  'metaTitle',
  'metaDescription',
  'jsonLd',
] as const;
export type PayloadCmsRole = (typeof PAYLOAD_CMS_ROLES)[number];

/** 'unknown': rich text or JSON, when no document tells which. */
export type PayloadCmsFieldType = 'text' | 'richtext' | 'json' | 'unknown';

export interface PayloadCmsConnection {
  status: 'connected' | 'auth_failed';
  siteUrl: string;
  siteName: string | null;
  /** The slug of the collection the key's user is in. */
  usersSlug: string;
  /** The collection pages go to (its slug), once picked. */
  collectionId: string | null;
  /** The field each part of a page goes to ('' when none). */
  fields: Record<PayloadCmsRole, string>;
  /** The page's address once published, `{slug}` filled in. */
  liveUrl: string | null;
  connectedAt: string;
  updatedAt: string;
}

/** A collection, with the fields found in it: Payload has no list of them. */
export interface PayloadCmsCollection {
  id: string;
  fields: { id: string; type: PayloadCmsFieldType }[];
}

export type PayloadCmsError =
  | 'not_configured'
  | 'invalid'
  | 'not_payload'
  | 'no_users'
  | 'invalid_field'
  | 'invalid_live_url'
  | 'forbidden'
  | 'not_found'
  | 'auth_failed'
  | 'no_access'
  | 'redirect'
  | 'no_drafts'
  | 'unverified'
  | 'no_field'
  | 'old_editor'
  | 'unreachable'
  | 'session'
  | 'workspace'
  | 'busy'
  /** A read-only workspace (plan not active): the upgrade dialog, not a message. */
  | 'subscription'
  | 'failed';

const KNOWN: readonly PayloadCmsError[] = [
  'not_configured',
  'invalid',
  'not_payload',
  'no_users',
  'invalid_field',
  'invalid_live_url',
  'forbidden',
  'not_found',
  'auth_failed',
  'no_access',
  'redirect',
  'no_drafts',
  'unverified',
  'no_field',
  'old_editor',
  'unreachable',
];

export type PayloadCmsResult<T> = ({ ok: true } & T) | { ok: false; code: PayloadCmsError };

/** Whether pages can go: connected, with a collection and its title and body fields picked. */
export function payloadCmsReady(connection: PayloadCmsConnection | null): boolean {
  return Boolean(
    connection &&
    connection.status === 'connected' &&
    connection.collectionId &&
    connection.fields.title &&
    connection.fields.body,
  );
}

async function call<T>(
  brandId: string,
  init: RequestInit = {},
  path = '',
): Promise<PayloadCmsResult<T>> {
  try {
    const {
      data: { session },
    } = await createClient().auth.getSession();
    if (!session) return { ok: false, code: 'session' };
    const res = await fetch(
      `${BROWSER_API_BASE_URL}/api/cms/brands/${encodeURIComponent(brandId)}/payload-cms${path}`,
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
    console.error('Payload call failed:', err);
    return { ok: false, code: 'failed' };
  }
}

/** The brand's connection, and whether this server can keep a Payload key. */
export function readPayloadCms(brandId: string) {
  return call<{ configured: boolean; connection: PayloadCmsConnection | null }>(brandId, {
    signal: AbortSignal.timeout(INTEGRATION_READ_TIMEOUT_MS),
  });
}

/** Connects the brand's site, or replaces its key: the API checks it with Payload first. */
export function connectPayloadCms(
  brandId: string,
  input: { siteUrl: string; usersSlug: string; key: string },
) {
  return call<{ connection: PayloadCmsConnection }>(brandId, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** The collections the key's user may add to; null when Payload doesn't say. */
export function listPayloadCmsCollections(brandId: string) {
  return call<{ collections: { id: string }[] | null }>(brandId, {}, '/collections');
}

/**
 * One collection by its slug, checked to keep drafts, with the fields found in it.
 * `names`: fields to look for beside the usual ones; one it hasn't is refused ('no_field').
 */
export function readPayloadCmsCollection(brandId: string, slug: string, names: string[] = []) {
  const query = new URLSearchParams(names.map((name) => ['field', name])).toString();
  return call<{ collection: PayloadCmsCollection }>(
    brandId,
    {},
    `/collections/${encodeURIComponent(slug)}${query ? `?${query}` : ''}`,
  );
}

/** Saves where pages go: the collection, its fields and the live address. */
export function savePayloadCmsSettings(
  brandId: string,
  input: { collectionId: string; fields: Record<PayloadCmsRole, string>; liveUrl: string },
) {
  return call<{ connection: PayloadCmsConnection }>(brandId, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

/** Disconnects the brand's site; Ansvisor's copy of the key goes with it. */
export function disconnectPayloadCms(brandId: string) {
  return call<{ success: boolean }>(brandId, { method: 'DELETE' });
}
