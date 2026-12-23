import { NextResponse } from 'next/server';

/**
 * SCIM 2.0 (RFC 7643/7644) on the wire, #3483: the media type, the schema
 * URNs, and the error body every SCIM client reads. The identity provider
 * reads `detail` and shows it to the company's admin, so it says what to do.
 */
export const SCIM_CONTENT_TYPE = 'application/scim+json';

export const SCIM_SCHEMAS = {
  user: 'urn:ietf:params:scim:schemas:core:2.0:User',
  group: 'urn:ietf:params:scim:schemas:core:2.0:Group',
  list: 'urn:ietf:params:scim:api:messages:2.0:ListResponse',
  patch: 'urn:ietf:params:scim:api:messages:2.0:PatchOp',
  error: 'urn:ietf:params:scim:api:messages:2.0:Error',
  serviceProviderConfig: 'urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig',
  resourceType: 'urn:ietf:params:scim:schemas:core:2.0:ResourceType',
  schema: 'urn:ietf:params:scim:schemas:core:2.0:Schema',
} as const;

/** RFC 7644 §3.12's scimType values this server sends. */
export type ScimErrorType =
  | 'invalidFilter'
  | 'invalidSyntax'
  | 'invalidValue'
  | 'invalidPath'
  | 'uniqueness'
  | 'mutability'
  | 'noTarget';

/** The most a request body may be: a User is a few hundred bytes; a Group's members list more. */
export const SCIM_MAX_BODY_BYTES = 512 * 1024;

export function scimJson(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new NextResponse(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': SCIM_CONTENT_TYPE, 'Cache-Control': 'no-store', ...headers },
  });
}

export function scimError(
  status: number,
  detail: string,
  scimType?: ScimErrorType,
  headers: Record<string, string> = {},
) {
  return scimJson(
    {
      schemas: [SCIM_SCHEMAS.error],
      status: String(status),
      ...(scimType && { scimType }),
      detail,
    },
    status,
    headers,
  );
}

/** The request's JSON object, or the error to answer with. */
export async function readScimBody(req: Request): Promise<Record<string, unknown> | NextResponse> {
  const length = Number(req.headers.get('content-length') ?? 0);
  if (length > SCIM_MAX_BODY_BYTES) return scimError(413, 'The request is too large.');
  let text: string;
  try {
    text = await req.text();
  } catch {
    return scimError(400, 'The request body could not be read.', 'invalidSyntax');
  }
  if (text.length > SCIM_MAX_BODY_BYTES) return scimError(413, 'The request is too large.');
  try {
    const body: unknown = JSON.parse(text);
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      return body as Record<string, unknown>;
    }
  } catch {
    // Answered below.
  }
  return scimError(400, 'The request body must be a JSON object.', 'invalidSyntax');
}

/** The SCIM base URL resources are found at: the app's own address, as the Admin pasted it. */
export function scimBaseUrl(req: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '');
  return `${configured || new URL(req.url).origin}/api/scim/v2`;
}

/** `excludedAttributes=members`, as Microsoft Entra ID asks when it only checks a group. */
export function withoutMembers(params: URLSearchParams): boolean {
  return (params.get('excludedAttributes') ?? '')
    .split(',')
    .some((name) => name.trim().toLowerCase() === 'members');
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A resource id from the path: ours are UUIDs; anything else is not found. */
export function isScimId(id: string): boolean {
  return UUID_RE.test(id);
}
