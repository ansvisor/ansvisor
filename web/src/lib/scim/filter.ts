/**
 * The SCIM filters identity providers send to find a User (RFC 7644 §3.4.2.2):
 * Okta and Microsoft Entra ID ask `userName eq "…"` before creating someone,
 * and Entra also `externalId eq "…"`. One `eq` on one of these is all this
 * server takes; anything else is refused as invalidFilter rather than
 * answered wrongly.
 */
export type ScimUserFilter = { attribute: 'userName' | 'externalId' | 'email'; value: string };

const FILTER_RE =
  /^\s*(username|externalid|emails|emails\.value|emails\[type eq "work"\]\.value)\s+eq\s+"((?:[^"\\]|\\.)*)"\s*$/i;

export function parseUserFilter(raw: string | null): ScimUserFilter | null | 'invalid' {
  if (raw === null || raw.trim() === '') return null;
  const match = FILTER_RE.exec(raw);
  if (!match) return 'invalid';
  const value = match[2].replace(/\\(.)/g, '$1');
  if (value.length === 0 || value.length > 320) return 'invalid';
  const name = match[1].toLowerCase();
  if (name === 'username') return { attribute: 'userName', value };
  if (name === 'externalid') return { attribute: 'externalId', value };
  return { attribute: 'email', value: value.toLowerCase() };
}

export type ScimGroupFilter = { attribute: 'displayName' | 'externalId'; value: string };

const GROUP_FILTER_RE = /^\s*(displayname|externalid)\s+eq\s+"((?:[^"\\]|\\.)*)"\s*$/i;

/** `displayName eq "…"` or `externalId eq "…"`, as Okta and Entra ask before creating a group. */
export function parseGroupFilter(raw: string | null): ScimGroupFilter | null | 'invalid' {
  if (raw === null || raw.trim() === '') return null;
  const match = GROUP_FILTER_RE.exec(raw);
  if (!match) return 'invalid';
  const value = match[2].replace(/\\(.)/g, '$1');
  if (value.length === 0 || value.length > 256) return 'invalid';
  return {
    attribute: match[1].toLowerCase() === 'displayname' ? 'displayName' : 'externalId',
    value,
  };
}

/** A value for PostgREST's ilike that matches only itself (userName is caseExact false). */
export function ilikeExact(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}
