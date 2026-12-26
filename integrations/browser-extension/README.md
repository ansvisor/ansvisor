# Ansvisor browser extension

A Chrome extension (Manifest V3) that checks the open page's AI readiness with
Site Audit's own rules, and, with an Ansvisor API key, shows the brand's
visibility in AI answers.

| This page                                 | My brand (sample data)                | Settings                              |
| ----------------------------------------- | ------------------------------------- | ------------------------------------- |
| ![Page check](screenshots/page-check.png) | ![My brand](screenshots/my-brand.png) | ![Settings](screenshots/settings.png) |

## What it does

- **This page** (no account needed): a score from 0 to 100 and one bar for
  each Site Audit category (Structure, Content, Authority, E-E-A-T, Trust).
  Under them come the checks to fix, worst first, each with a one-line fix.
  It runs the 52 Site Audit checks that need no model. The 14 that need a
  model or Wikidata are listed for a full audit in Ansvisor. Among the checks:
  AI crawler rules in `robots.txt`, JSON-LD presence and validity, canonical,
  meta description, `noindex`, Open Graph, title, headings, alt text, and
  whether the main text is in the HTML before JavaScript runs. The icon's
  badge shows the page's score; you can turn it off in Settings.
- **My brand** (with an API key): visibility, mentions and citations for the
  last 30 days, each against the 30 days before, plus share of voice. Below
  them: the rivals AI picks most, and how often AI answers cited the open page.
  The brand is the one whose name matches the open site, or the one you last
  picked there.

## Privacy and permissions

- `activeTab` and `scripting`: the page is read only when you click the icon,
  and only in that tab. There are no content scripts and no background worker.
- The checks run in the popup. No model is called, and the page's content
  never leaves the browser. The extension makes three more requests, all to the
  page's own site and without cookies, as an AI crawler would: the page as
  served (to compare with the rendered page), `/robots.txt` and `/llms.txt`.
- `storage`: the API key, server and choices stay in `chrome.storage.local` on
  this computer and are not synced. The brand's figures are cached for an hour
  in `chrome.storage.session`.
- The API key is sent only to the server you set (`https://app.ansvisor.com`
  by default), in the `Authorization` header. The host permission for that
  server is asked for when you save a key (`optional_host_permissions`), and
  removed when you remove the key. The calls are `brands`,
  `visibility-summary` (twice), `competitor-comparison` and `citations` from the
  [Public Metrics API](../../docs/api-reference/metrics.mdx). The open page's
  address is never sent; it is matched against the brand's cited pages inside
  the extension.

## Install from source

The rules are bundled from the server's source (`server/src/lib/audit/`,
through `packages/audit`), so there is no copy to keep in sync. Building needs
Node.js 20 or newer and the server's dependencies.

```sh
cd server && npm ci && cd ..
node integrations/browser-extension/build.mjs
```

This writes `dist/chrome` and `dist/firefox` under
`integrations/browser-extension/`.

- **Chrome, Edge, Brave:** open `chrome://extensions`, turn on **Developer
  mode**, choose **Load unpacked** and pick `dist/chrome`. Pin the Ansvisor
  icon from the puzzle menu.
- **Firefox 128 or newer:** open `about:debugging#/runtime/this-firefox`,
  choose **Load Temporary Add-on** and pick `dist/firefox/manifest.json`. The
  Firefox build is the same code with an add-on id. It hasn't been tested in
  Firefox yet.

To show your brand, create an API key in Ansvisor under **Settings › MCP & API
Keys**. Paste it in the extension's Settings (the gear icon) and allow access
when the browser asks. A self-hosted Ansvisor works too: choose **Your own
server** and enter its address (`https://`, or `http://localhost`).

Publishing to the Chrome Web Store and Firefox Add-ons is left to maintainers.

## Files

- `manifest.json`: the Chrome manifest. `build.mjs` adds Firefox's add-on id
  for `dist/firefox`.
- `popup.html`, `popup.css`, `popup.js`: the popup. It uses no framework and
  never writes HTML from data.
- `src/read-page.js`: what runs in the tab when you click the icon.
- `src/report.js`: turns the audit into the popup's groups and fixes.
- `src/visibility.js`: the date windows, API calls and the **My brand** figures.
- `src/audit-entry.mjs`: the entry `build.mjs` bundles into `audit.js`:
  `auditHtml` from `packages/audit` and the rubric.
- `_locales/en/messages.json`: every string the popup shows.

## Tests

```sh
cd server && npx vitest run src/lib/browser-extension.test.js
```

The tests check several things:

- The extension's results match the server's audit, including the
  no-JavaScript comparison.
- The bundle runs with no Node.js globals and matches the Node.js run.
- The page reader makes only cookie-less requests to the page's own site.
- The manifest asks only for the permissions listed above.
- Every string the popup shows is in `_locales`.

If a Site Audit rule changes, the extension picks it up at the next build.
