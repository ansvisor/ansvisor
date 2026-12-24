/**
 * The Visibility result cache (lib/visibility-cache) behind
 * VISIBILITY_CACHE_ENABLED, so one setting switches it off.
 *
 * Off unless "true": off, every Visibility read runs exactly as before (the
 * Overview's 24h view keeps its own cache). With it on,
 * VISIBILITY_CACHE_ORGS (organization ids, comma-separated) narrows it to
 * those workspaces; unset or empty, it is on for every one.
 *
 * Read from the process's environment each time it is asked, as
 * CHAT_AGENTIC is (lib/chat/flag.ts): not a NEXT_PUBLIC_ variable, so
 * nothing is written into the browser's code. The process sees a change
 * only when it starts again: a restart self-hosted, a new deployment on
 * Vercel. Web only: the API server never reads it.
 */
export function visibilityCacheOn(): boolean {
  return process.env.VISIBILITY_CACHE_ENABLED === 'true';
}

/** visibilityCacheOn, and VISIBILITY_CACHE_ORGS for the brand's workspace. */
export function visibilityCacheEnabled(organizationId?: string | null): boolean {
  if (!visibilityCacheOn()) return false;
  const orgs = (process.env.VISIBILITY_CACHE_ORGS ?? '')
    .split(',')
    .map((id) => id.trim().toLowerCase())
    .filter(Boolean);
  if (orgs.length === 0) return true;
  return !!organizationId && orgs.includes(organizationId.trim().toLowerCase());
}
