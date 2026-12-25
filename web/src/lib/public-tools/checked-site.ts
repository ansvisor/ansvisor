/**
 * The site a visitor checked on /tools/agent-readiness (#3833), kept in their
 * own browser when they press Track my brand, so setup can fill in their
 * website after sign-up. It goes in no address and to no server. It stays
 * while they pay or confirm their e-mail, on pages of their own; setup drops
 * it once their brand is made, and it is ignored after a week. The one thing a public
 * tool keeps (public-tools-safety.test.ts).
 */
const KEY = 'ansvisor:checked-site';
const KEPT_MS = 7 * 24 * 60 * 60 * 1000;
const HOST = /^(?=.{3,253}$)[a-z0-9_-]+(\.[a-z0-9_-]+)+$/;

export function keepCheckedSite(site: string): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ site, at: Date.now() }));
  } catch {
    // Storage is off or full: setup asks for the website as usual.
  }
}

/** The site kept: null when there is none, or it is old or not a host. */
export function checkedSite(): string | null {
  try {
    const kept = window.localStorage.getItem(KEY);
    if (!kept) return null;
    const { site, at } = JSON.parse(kept) as { site?: unknown; at?: unknown };
    if (typeof site !== 'string' || !HOST.test(site)) return null;
    return typeof at === 'number' && Date.now() - at < KEPT_MS ? site : null;
  } catch {
    return null;
  }
}

export function forgetCheckedSite(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Storage is off: nothing was kept.
  }
}
