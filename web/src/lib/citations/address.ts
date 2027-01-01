/** A page's address as a row shows it: without its protocol, www. or trailing slash. */
export function shownAddress(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
}
