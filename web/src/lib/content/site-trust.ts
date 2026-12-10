/**
 * A brand's site trust (Content Editor Quality spec §8, CE-043), as the API
 * reads it (site-trust.js, site_trust 00259): five site-level checks, shown
 * in Site Audit as "Site trust {n}/5" (4 when author pages don't apply) and
 * worth 5 Trust points on every page.
 */

export const SITE_TRUST_CHECKS = [
  'about',
  'contact',
  'editorial',
  'organizationSchema',
  'authorPages',
] as const;
export type SiteTrustCheck = (typeof SITE_TRUST_CHECKS)[number];

export interface SiteTrust {
  /**
   * Each check, and when it fails the address to add the page at, in the
   * site's language (`suggest`: "/hakkimizda" on a Turkish site; for author
   * pages, the first author's, "/yazarlar/ada-lovelace"). An older read
   * leaves `suggest` out. `walled`: one that fails because a bot wall
   * turned its read away, not because the site didn't answer.
   */
  checks: Record<
    Exclude<SiteTrustCheck, 'authorPages'>,
    { ok: boolean; url: string | null; suggest?: string; walled?: boolean }
  > & {
    authorPages: {
      ok: boolean;
      authors: { name: string; url: string | null }[];
      suggest?: string;
      walled?: boolean;
    };
  };
  /** How many of the checks that apply pass (siteTrustOutOf). */
  score: number;
  checkedAt: string;
  /**
   * False when the site didn't answer all of it (a timeout, a bot wall): a
   * check that fails may only not have been read. An older API leaves it out.
   */
  complete?: boolean;
}

/**
 * How long the API keeps a read when asked to check again, and before it
 * reads a partial one again (site-trust.js RECHECK_MS).
 */
export const SITE_TRUST_RECHECK_MS = 10 * 60 * 1000;

/** Where a brand's authors and its default author are set (Settings › Authors). */
export const SITE_TRUST_AUTHORS_PATH = '/dashboard/settings/authors';

/** Where Quality's "Fix in Site Audit" goes: the card in Site Audit. */
export const SITE_TRUST_PATH = '/dashboard/audit#site-trust';

/** The English addresses, for a read from before the API suggested one. */
export const SITE_TRUST_DEFAULT_PATHS: Record<
  Exclude<SiteTrustCheck, 'organizationSchema'>,
  string
> = {
  about: '/about',
  contact: '/contact',
  editorial: '/editorial-policy',
  authorPages: '/authors/their-name',
};

/** What a read needs to tell which checks apply: its authors, when it has them. */
export type SiteTrustScope = { checks?: { authorPages?: { authors?: unknown[] } } };

/**
 * Whether a check counts toward the score. Author pages don't for a brand
 * with no authors (none of its pages by one, no default): the site isn't
 * asked for someone else's page, and the check neither passes nor fails.
 */
export function siteTrustApplies(trust: SiteTrustScope, check: SiteTrustCheck): boolean {
  return check !== 'authorPages' || trust.checks?.authorPages?.authors?.length !== 0;
}

/** How many checks the score is out of: 5, or 4 when author pages don't apply. */
export function siteTrustOutOf(trust: SiteTrustScope): number {
  return SITE_TRUST_CHECKS.filter((check) => siteTrustApplies(trust, check)).length;
}

/** The checks that apply and don't pass, in order. */
export function siteTrustMissing(trust: SiteTrust): SiteTrustCheck[] {
  return SITE_TRUST_CHECKS.filter(
    (check) => siteTrustApplies(trust, check) && !trust.checks[check]?.ok,
  );
}
