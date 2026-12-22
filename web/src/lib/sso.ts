/**
 * Sign in with a company account (SAML SSO, 00639): the rules the staff
 * card, the sign-in page and the auth callback share. Plain helpers, no
 * database or network.
 */

/** A connection takes at most this many e-mail domains. */
export const MAX_SSO_DOMAINS = 20;

/** The roles a person may get on their first SSO sign-in (never Admin). */
export const SSO_DEFAULT_ROLES = ['analyst', 'manager'] as const;
export type SsoDefaultRole = (typeof SSO_DEFAULT_ROLES)[number];

export const isSsoDefaultRole = (value: unknown): value is SsoDefaultRole =>
  typeof value === 'string' && (SSO_DEFAULT_ROLES as readonly string[]).includes(value);

/**
 * Domains anyone can get an address on. A company connection never takes
 * one: everyone with such an address would land in that workspace.
 */
const PUBLIC_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'yahoo.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'gmx.com',
  'gmx.de',
  'web.de',
  'yandex.com',
  'yandex.ru',
  'mail.ru',
  'hotmail.co.uk',
  'yahoo.co.uk',
  'outlook.com.tr',
  'hotmail.com.tr',
  'yaani.com',
]);

const DOMAIN_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

/** `@Sirket.com ` → `sirket.com`; null when it isn't a domain. */
export function normalizeDomain(input: string): string | null {
  const domain = input.trim().toLowerCase().replace(/^@/, '').replace(/\.$/, '');
  if (domain.length > 253 || !DOMAIN_RE.test(domain)) return null;
  return domain;
}

export const isPublicDomain = (domain: string): boolean => PUBLIC_DOMAINS.has(domain);

export type DomainsParse =
  | { ok: true; domains: string[] }
  | { ok: false; reason: 'empty' | 'invalid' | 'too_many' | 'public'; domain?: string };

/** The domains typed in one box, split by commas, spaces or lines, each once. */
export function parseDomains(text: string): DomainsParse {
  const parts = text.split(/[\s,;]+/).filter(Boolean);
  if (parts.length === 0) return { ok: false, reason: 'empty' };
  const domains: string[] = [];
  for (const part of parts) {
    const domain = normalizeDomain(part);
    if (!domain) return { ok: false, reason: 'invalid', domain: part };
    if (isPublicDomain(domain)) return { ok: false, reason: 'public', domain };
    if (!domains.includes(domain)) domains.push(domain);
  }
  if (domains.length > MAX_SSO_DOMAINS) return { ok: false, reason: 'too_many' };
  return { ok: true, domains };
}

/** The domain of an e-mail address, or null. */
export function emailDomain(email: string): string | null {
  const at = email.trim().lastIndexOf('@');
  if (at < 1) return null;
  return normalizeDomain(email.trim().slice(at + 1));
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The Supabase SSO provider a person signed in through, or null for any
 * other sign-in. Supabase Auth names it in app_metadata.provider as
 * `sso:<provider id>`.
 */
export function ssoProviderIdOf(user: { app_metadata?: Record<string, unknown> } | null) {
  const provider = user?.app_metadata?.provider;
  if (typeof provider !== 'string' || !provider.startsWith('sso:')) return null;
  const id = provider.slice(4);
  return UUID_RE.test(id) ? id.toLowerCase() : null;
}

/**
 * What the company's IT team enters in their identity provider: where it
 * sends people back (ACS URL) and who we are (Entity ID). Supabase Auth
 * serves both under the project's auth URL.
 */
export function samlEndpoints(supabaseUrl: string): { acsUrl: string; entityId: string } {
  const base = `${supabaseUrl.replace(/\/+$/, '')}/auth/v1/sso/saml`;
  return { acsUrl: `${base}/acs`, entityId: `${base}/metadata` };
}

export type MetadataParse =
  | { ok: true; metadataUrl: string }
  | { ok: true; metadataXml: string }
  | { ok: false };

/** The identity provider's metadata as staff pasted it: an https URL or the XML. */
export function parseMetadata(input: string): MetadataParse {
  const text = input.trim();
  if (text === '') return { ok: false };
  if (/^https:\/\//i.test(text)) {
    try {
      const url = new URL(text);
      return url.protocol === 'https:' ? { ok: true, metadataUrl: url.toString() } : { ok: false };
    } catch {
      return { ok: false };
    }
  }
  if (text.startsWith('<') && /EntityDescriptor/.test(text) && text.length <= 200_000) {
    return { ok: true, metadataXml: text };
  }
  return { ok: false };
}
