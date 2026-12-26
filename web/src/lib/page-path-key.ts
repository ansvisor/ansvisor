/**
 * A page's key as the database keys pages: lower(normalize_page_path(url)).
 * Host, query, fragment and trailing slash removed, escapes decoded where
 * possible, "/" for the home page. Search Console's pages (gsc_page_stats.
 * page_key), the AI bot logs and the AI Traffic pages all use it. Pure.
 */
export function pagePathKey(url: string): string {
  let path = url.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/]*/, '');
  path = path.split('?')[0].split('#')[0];
  try {
    path = decodeURIComponent(path);
  } catch {
    // Kept as written, as url_decode_safe does.
  }
  path = path.replace(/\/+$/, '');
  return (path || '/').toLowerCase();
}
