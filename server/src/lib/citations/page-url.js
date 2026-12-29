/**
 * One cited page under the addresses AI platforms give it, the same way the
 * database counts them (citation_page_url and citation_page_key, 00780):
 * platforms add utm parameters and a text fragment (#:~:text=) to a link.
 */

/** The address without the tags a platform added. */
export function citedPageUrl(url) {
  const address = String(url).split('#:~:')[0];
  if (!address.includes('utm_')) return address;
  return address.replace(/(?<=[?&])utm_[a-z_]+=[^&#]*(&|(?=#|$))/g, '').replace(/[?&]+(?=#|$)/, '');
}

/** The page an address names, for comparing addresses only. */
export function citedPageKey(url) {
  return citedPageUrl(url)
    .replace(/^[a-z]+:\/\/(www\.)?/i, '')
    .replace(/\/(?=[?#]|$)/, '');
}
