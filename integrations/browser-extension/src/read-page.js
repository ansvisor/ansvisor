/**
 * What the popup reads from the open page. readPage runs inside the tab
 * (chrome.scripting.executeScript, with the activeTab grant a click on the
 * icon gives), so it must stand alone: no closure, no import.
 *
 * It returns the page as the browser rendered it, and reads three files from
 * the page's own site the way an AI crawler gets them, with no cookies: the
 * page as served before JavaScript runs, robots.txt and llms.txt. Nothing is
 * sent anywhere else.
 */
/* global self, document, location, fetch */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AnsvisorReadPage = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  async function readPage() {
    const read = async (path, wantHtml) => {
      try {
        const res = await fetch(path, {
          credentials: 'omit',
          cache: 'no-store',
          redirect: 'follow',
        });
        const type = (res.headers.get('content-type') || '').toLowerCase();
        // A site that answers every path with its HTML page has no such file.
        if (!res.ok || (!wantHtml && type.includes('text/html')))
          return { status: res.status, text: null };
        return { status: res.status, text: await res.text() };
      } catch {
        return { status: 0, text: null };
      }
    };

    const doctype = document.doctype ? `<!DOCTYPE ${document.doctype.name}>` : '';
    const html = doctype + document.documentElement.outerHTML;
    const [raw, robots, llms] = await Promise.all([
      read(location.href, true),
      read('/robots.txt', false),
      read('/llms.txt', false),
    ]);
    return {
      url: location.href,
      contentType: document.contentType,
      html,
      rawHtml: raw.text,
      rawStatus: raw.status,
      robotsTxt: robots.text,
      // null for a missing file (known absent); undefined when it couldn't be read.
      llmsTxt: llms.status === 0 ? undefined : llms.text,
    };
  }

  /** Pages the browser keeps extensions out of, or that aren't web pages. */
  function checkable(href) {
    let url;
    try {
      url = new URL(href);
    } catch {
      return false;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
    const stores = [
      'chromewebstore.google.com',
      'addons.mozilla.org',
      'microsoftedge.microsoft.com',
    ];
    if (stores.includes(url.hostname)) return false;
    return !(url.hostname === 'chrome.google.com' && url.pathname.startsWith('/webstore'));
  }

  return { readPage, checkable };
});
