/**
 * Extensions (src/extensions) behind EXTENSIONS_ENABLED.
 *
 * Off unless "true", so a self-hosted install, or a build with extensions
 * but the variable unset, shows none. With it on, EXTENSIONS_ORGS
 * (organization ids, comma-separated) narrows it to those workspaces;
 * unset or empty, it is on for every one. EXTENSIONS_IDS (extension ids,
 * comma-separated) narrows which listed extensions are on; unset or empty,
 * every listed one.
 *
 * Read from the process's environment each time it is asked, as
 * CHAT_AGENTIC is (lib/chat/flag.ts): not a NEXT_PUBLIC_ variable, so
 * nothing is written into the browser's code, where it is always off. The
 * dashboard's layout reads it on the server and hands the answer down
 * (ExtensionsProvider).
 */
export function extensionsEnabled(organizationId?: string | null): boolean {
  if (!extensionsOn()) return false;
  const orgs = listOf(process.env.EXTENSIONS_ORGS);
  if (orgs.length === 0) return true;
  return !!organizationId && orgs.includes(organizationId.trim().toLowerCase());
}

/** Whether EXTENSIONS_ENABLED is on at all, for any workspace. */
export function extensionsOn(): boolean {
  return process.env.EXTENSIONS_ENABLED === 'true';
}

/** Whether one extension, by id, is on for a workspace (the flag and EXTENSIONS_IDS). */
export function extensionEnabled(id: string, organizationId?: string | null): boolean {
  if (!extensionsEnabled(organizationId)) return false;
  const ids = listOf(process.env.EXTENSIONS_IDS);
  return ids.length === 0 || ids.includes(id.trim().toLowerCase());
}

/** A comma-separated variable as a list: trimmed, lower-cased, blanks dropped. */
function listOf(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((id) => id.trim().toLowerCase())
    .filter(Boolean);
}
