/**
 * The role a cited site plays, as Action Center's source signals already
 * read it (source_site_roles, 00579; server/src/lib/signals/source-roles.js):
 * commerce, publication, community, social, review, reference or unknown.
 * Read only: nothing is asked of a model here, and a site no signal asked
 * about has no role.
 *
 * The table is the service role's. What a public website is isn't any
 * workspace's data, and the sites asked about come from the member's own
 * read (citation_outreach checks the brand is theirs), never from a model.
 *
 * A plain module: 'use server' files export async functions only.
 */

/** How long a role is kept (the server's ROLE_DAYS): an older one is read as none. */
export const SITE_ROLE_DAYS = 90;

/** Sites per read, so an address stays short. */
const SITES_PER_READ = 100;

/**
 * The kept roles of these sites, by site. A site without one is missing.
 * A failed read answers what it found so far: the roles only refine a list,
 * which still shows without them.
 */
export async function readSiteRoles(sites: readonly string[]): Promise<Map<string, string>> {
  const roles = new Map<string, string>();
  const asked = [...new Set(sites.map((site) => site.trim().toLowerCase()).filter(Boolean))];
  if (!asked.length) return roles;
  try {
    // Imported when needed: the admin client needs the service key, which
    // the pages' other reads, and their tests, do without.
    const { supabaseAdmin } = await import('@/lib/supabase/admin');
    const since = new Date(Date.now() - SITE_ROLE_DAYS * 86_400_000).toISOString();
    const reads = [];
    for (let at = 0; at < asked.length; at += SITES_PER_READ) {
      reads.push(
        supabaseAdmin
          .from('source_site_roles')
          .select('host, role')
          .in('host', asked.slice(at, at + SITES_PER_READ))
          .gte('classified_at', since),
      );
    }
    for (const { data, error } of await Promise.all(reads)) {
      if (error) throw new Error(error.message);
      for (const row of (data ?? []) as { host: string; role: string }[]) {
        roles.set(row.host, row.role);
      }
    }
  } catch (err) {
    console.warn('[site-roles] roles not read:', err instanceof Error ? err.message : String(err));
  }
  return roles;
}
