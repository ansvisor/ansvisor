import { BROWSER_API_BASE_URL } from '@/config/api';
import { apiFailure } from '@/lib/api-failure';
import { createClient } from '@/lib/supabase/client';
import { INTEGRATION_READ_TIMEOUT_MS } from '@/lib/integrations-client';

/**
 * A brand's Sanity project for Send to CMS (#2160; 00738), from the browser
 * through the API's same-origin proxy. The API token goes from here to the
 * API once, which checks it with Sanity and keeps it encrypted: never
 * through a server action, a log or a response.
 */

/** The parts of a page a document type's field can take. */
export const SANITY_ROLES = [
  'title',
  'body',
  'slug',
  'excerpt',
  'metaTitle',
  'metaDescription',
  'jsonLd',
] as const;
export type SanityRole = (typeof SANITY_ROLES)[number];

/** The kinds of field a page can go to; 'other' is one it can't (an image, a date…). */
export type SanityFieldType = 'text' | 'slug' | 'blocks' | 'other';
/** What a body field no document fills takes: Portable Text, or text (Markdown). */
export type SanityBodyFormat = 'blocks' | 'text';

export interface SanityConnection {
  status: 'connected' | 'auth_failed';
  projectId: string;
  dataset: string;
  /** The document type pages go to, once picked. */
  typeId: string | null;
  /** The field each part of a page goes to ('' when none). */
  fields: Record<SanityRole, string>;
  bodyFormat: SanityBodyFormat;
  /** The page's address once published, `{slug}` filled in. */
  liveUrl: string | null;
  connectedAt: string;
  updatedAt: string;
}

/** A document type, with the fields its documents fill (none when it has no document yet). */
export interface SanityType {
  id: string;
  fields: { id: string; type: SanityFieldType }[];
}

export type SanityError =
  | 'not_configured'
  | 'invalid'
  | 'invalid_field'
  | 'invalid_live_url'
  | 'forbidden'
  | 'not_found'
  | 'auth_failed'
  | 'no_access'
  | 'refused'
  | 'unreachable'
  | 'session'
  | 'workspace'
  | 'busy'
  /** A read-only workspace (plan not active): the upgrade dialog, not a message. */
  | 'subscription'
  | 'failed';

const KNOWN: readonly SanityError[] = [
  'not_configured',
  'invalid',
  'invalid_field',
  'invalid_live_url',
  'forbidden',
  'not_found',
  'auth_failed',
  'no_access',
  'refused',
  'unreachable',
];

export type SanityResult<T> = ({ ok: true } & T) | { ok: false; code: SanityError };

/** The dataset as shown: the project's id and the dataset's name. */
export const sanitySite = (connection: SanityConnection) =>
  `${connection.projectId}/${connection.dataset}`;

/** Whether pages can go: connected, with a document type and its title and body fields picked. */
export function sanityReady(connection: SanityConnection | null): boolean {
  return Boolean(
    connection &&
    connection.status === 'connected' &&
    connection.typeId &&
    connection.fields.title &&
    connection.fields.body,
  );
}

async function call<T>(
  brandId: string,
  init: RequestInit = {},
  path = '',
): Promise<SanityResult<T>> {
  try {
    const {
      data: { session },
    } = await createClient().auth.getSession();
    if (!session) return { ok: false, code: 'session' };
    const res = await fetch(
      `${BROWSER_API_BASE_URL}/api/cms/brands/${encodeURIComponent(brandId)}/sanity${path}`,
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
    console.error('Sanity call failed:', err);
    return { ok: false, code: 'failed' };
  }
}

/** The brand's connection, and whether this server can keep a Sanity token. */
export function readSanity(brandId: string) {
  return call<{ configured: boolean; connection: SanityConnection | null }>(brandId, {
    signal: AbortSignal.timeout(INTEGRATION_READ_TIMEOUT_MS),
  });
}

/** Connects the brand's project, or replaces its token: the API checks it with Sanity first. */
export function connectSanity(
  brandId: string,
  input: { projectId: string; dataset: string; token: string },
) {
  return call<{ connection: SanityConnection }>(brandId, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** The document types the dataset holds, by name. */
export function listSanityTypes(brandId: string) {
  return call<{ types: string[] }>(brandId, {}, '/types');
}

/** One document type by its name, with the fields its documents fill. */
export function readSanityType(brandId: string, type: string) {
  return call<{ type: SanityType }>(brandId, {}, `/types/${encodeURIComponent(type)}`);
}

/** Saves where pages go: the document type, its fields and the live address. */
export function saveSanitySettings(
  brandId: string,
  input: {
    typeId: string;
    fields: Record<SanityRole, string>;
    bodyFormat: SanityBodyFormat;
    liveUrl: string;
  },
) {
  return call<{ connection: SanityConnection }>(brandId, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

/** Disconnects the brand's project; Ansvisor's copy of the token goes with it. */
export function disconnectSanity(brandId: string) {
  return call<{ success: boolean }>(brandId, { method: 'DELETE' });
}
