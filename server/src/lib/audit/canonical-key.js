/** An address as compared: its host without www, its path without a trailing slash, its query. */
export function canonicalKey(address) {
  try {
    const u = new URL(address);
    if (!/^https?:$/.test(u.protocol)) return null;
    const path = u.pathname.replace(/\/+$/, '') || '/';
    return `${u.hostname.replace(/^www\./, '').toLowerCase()}${path}${u.search}`;
  } catch {
    return null;
  }
}
