import net from 'node:net';
import { checkPageUrl, PageFetchError } from '../safe-fetch.js';

/**
 * The site a visitor of the free agent readiness page names (#3833), as one
 * host: what they typed may be a bare domain or a page's address, and "www."
 * is the same site. Names that can't be a public site are refused here,
 * before anything is looked up; safe-fetch then refuses a name that leads to
 * a private address.
 */

const MAX_INPUT = 300;

/** Endings that are never a public site's (RFC 6761, 6762, 8375 and common intranet ones). */
const PRIVATE_ENDINGS =
  /\.(?:localhost|local|internal|intranet|private|lan|corp|home|test|invalid|onion|home\.arpa)$/;

const HOST =
  /^(?=.{3,253}$)(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;

/**
 * @param {unknown} input
 * @returns {string} the host, lower case, without "www."
 * @throws {PageFetchError} 'invalid_url' or 'blocked'
 */
export function siteOf(input) {
  const typed = typeof input === 'string' ? input.trim() : '';
  if (!typed || typed.length > MAX_INPUT) throw new PageFetchError('invalid_url', 'Not a domain');
  const url = checkPageUrl(/^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`);
  const host = url.hostname
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(/^www\./, '');
  if (net.isIP(host.replace(/^\[|\]$/g, '')) || !HOST.test(host) || PRIVATE_ENDINGS.test(host)) {
    throw new PageFetchError('blocked', 'Not a public domain');
  }
  return host;
}

/** Whether an address is on the site: its host, or one of them a subdomain of the other. */
export function onSite(site, host) {
  const other = host.toLowerCase().replace(/^www\./, '');
  return other === site || other.endsWith(`.${site}`) || site.endsWith(`.${other}`);
}
