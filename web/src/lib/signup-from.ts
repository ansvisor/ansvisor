import { IMPORT_TOOLS, type ImportTool } from '@/lib/import-tools';

/**
 * The tool a person comes from (#3842): our compare pages link to
 * /sign-up?from=<tool>, and brand setup then opens on that tool's import.
 *
 * Only a tool on the compare page's list counts (IMPORT_TOOLS): any other
 * value is no tool, wherever it is read from, so it is never shown, kept or
 * sent. Kept as the ad click is (lib/ga4/config.ts): a first-party cookie,
 * which outlives Google's sign-in and an e-mail confirmation, and with an
 * e-mail sign-up's account, for a link opened in another browser. The first
 * signed-in page stores it with the account (lib/signup-event.ts). It only
 * picks a setup screen: it is never part of an address people are sent to.
 *
 * Plain module: the sign-up form, setup and the server all read it.
 */

/** The parameter on the sign-up link. */
export const FROM_PARAM = 'from';
export const FROM_TOOL_COOKIE = 'ans_from_tool';
/** Thirty days, as the ad click's. */
const FROM_TOOL_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;
/** The account's own copy (app_metadata, written by the server only). */
export const FROM_TOOL_KEY = 'from_tool';
/** What an e-mail sign-up sends with the account (user_metadata): the person can edit it. */
export const SIGNUP_FROM_TOOL_KEY = 'signup_from_tool';

/** The tool with this id, or null: anything not on the list is no tool. */
export function importToolById(id: unknown): ImportTool | null {
  return IMPORT_TOOLS.find((tool) => tool.id === id) ?? null;
}

/** The tool in a `document.cookie` string. */
export function fromToolInCookies(cookies: string): ImportTool | null {
  for (const part of cookies.split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === FROM_TOOL_COOKIE) return importToolById(value);
  }
  return null;
}

/** Keeps the tool in this browser, or forgets the one kept (null). */
export function keepFromTool(tool: ImportTool | null): void {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  const [value, age] = tool ? [tool.id, FROM_TOOL_COOKIE_MAX_AGE] : ['', 0];
  document.cookie = `${FROM_TOOL_COOKIE}=${value}; Path=/; Max-Age=${age}; SameSite=Lax${secure}`;
}

/** The tool a signed-in person came from: the account's, else this browser's. None for an invited one. */
export function fromToolOf(
  user: {
    invited_at?: string;
    app_metadata?: Record<string, unknown>;
    user_metadata?: Record<string, unknown>;
  },
  cookies: string,
): ImportTool | null {
  if (user.invited_at) return null;
  return (
    importToolById(user.app_metadata?.[FROM_TOOL_KEY]) ??
    importToolById(user.user_metadata?.[SIGNUP_FROM_TOOL_KEY]) ??
    fromToolInCookies(cookies)
  );
}

/** A sign-up address without a `from` that is no tool; null when there is nothing to take out. */
export function stripUnknownFrom(href: string): string | null {
  const url = new URL(href, 'https://placeholder.invalid');
  const from = url.searchParams.getAll(FROM_PARAM);
  if (from.every((id) => importToolById(id))) return null;
  url.searchParams.delete(FROM_PARAM);
  return `${url.pathname}${url.search}${url.hash}`;
}

const skippedKey = (brandId: string) => `setup-import-skipped:${brandId}`;

/** The person skipped the import for this brand: setup opened again goes on without it. */
export function importSkipped(brandId: string): boolean {
  try {
    return window.localStorage.getItem(skippedKey(brandId)) === '1';
  } catch {
    return false;
  }
}

export function rememberImportSkipped(brandId: string): void {
  try {
    window.localStorage.setItem(skippedKey(brandId), '1');
  } catch {
    // Asked once more after a reload.
  }
}
